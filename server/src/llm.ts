import Anthropic from "@anthropic-ai/sdk";
import { LLM_CONCURRENCY, LLM_PROVIDER, LLM_TIMEOUT_MS, MODEL_FAST, MODEL_HEAVY, type Effort } from "./config";
import { VerdaApiError, verdaChat, verdaConfigured, type VerdaChatRequest } from "./verda";

/** True when credentials for the Anthropic API are configured. */
export function anthropicConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/** True when the configured LLM provider has credentials. */
export function llmConfigured(): boolean {
  return LLM_PROVIDER === "verda" ? verdaConfigured() : anthropicConfigured();
}

/** Human-readable name of the missing credential, for 503 responses. */
export function llmKeyName(): string {
  return LLM_PROVIDER === "verda" ? "VERDA_API_KEY" : "ANTHROPIC_API_KEY";
}

let _client: Anthropic | null = null;
function client(): Anthropic {
  // SDK-level retries handle transient transport errors; our own loop handles the rest.
  if (!_client) _client = new Anthropic({ maxRetries: 1, timeout: LLM_TIMEOUT_MS });
  return _client;
}

/* ------------------------------------------------------------------ */
/* Concurrency limiter                                                 */
/* ------------------------------------------------------------------ */

let active = 0;
const waiters: (() => void)[] = [];

async function acquire(): Promise<void> {
  if (active < LLM_CONCURRENCY) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  active++;
}

function release(): void {
  active--;
  const next = waiters.shift();
  if (next) next();
}

/* ------------------------------------------------------------------ */
/* Structured call                                                     */
/* ------------------------------------------------------------------ */

export interface StructuredRequest {
  model: string;
  system: string;
  user: string;
  toolName: string;
  toolDescription?: string;
  schema: Record<string, unknown>;
  maxTokens: number;
  effort?: Effort;
  /** Optional semantic check of the tool input; return an error message to retry with feedback. */
  validate?: (data: unknown) => string | null;
  /** Called on each retry with a human-readable reason (for logs). */
  onRetry?: (attempt: number, reason: string) => void;
}

export interface StructuredResult<T> {
  data: T;
  model: string;
  tokensIn: number;
  tokensOut: number;
  ms: number;
  /** True when the output hit max_tokens on the final attempt and was partially parsed. */
  truncated: boolean;
  attempts: number;
}

export class LlmError extends Error {
  tokensIn: number;
  tokensOut: number;
  constructor(message: string, tokensIn = 0, tokensOut = 0) {
    super(message);
    this.name = "LlmError";
    this.tokensIn = tokensIn;
    this.tokensOut = tokensOut;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MAX_ATTEMPTS = 3; // first try + 2 retries

function isRetryableApiError(err: unknown): boolean {
  if (err instanceof Anthropic.RateLimitError) return true;
  if (err instanceof Anthropic.InternalServerError) return true;
  if (err instanceof Anthropic.APIConnectionError) return true; // includes timeouts
  if (err instanceof Anthropic.APIError) {
    const s = err.status ?? 0;
    return s === 408 || s === 409 || s === 429 || s >= 500;
  }
  // Errors thrown from inside the stream (e.g. overloaded_error event) are surfaced as APIError or plain Error.
  const msg = String((err as Error)?.message || err);
  return /overloaded|timeout|ECONNRESET|socket hang up|terminated|network/i.test(msg);
}

/** Try to pull a JSON object out of free text (fallback when the model answered in text instead of calling the tool). */
function extractJsonFromText(text: string): unknown | undefined {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidates = [fence?.[1], text];
  for (const c of candidates) {
    if (!c) continue;
    const start = c.indexOf("{");
    const end = c.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(c.slice(start, end + 1));
      } catch {
        /* try next */
      }
    }
  }
  return undefined;
}

/** Read the tool input from a streamed tool_use block: strict JSON first, partial parse as fallback. */
function readToolInput(block: Anthropic.ToolUseBlock): { value: unknown; strict: boolean } {
  const raw = (block as unknown as Record<string, unknown>)["__json_buf"];
  if (typeof raw === "string" && raw.length > 0) {
    try {
      return { value: JSON.parse(raw), strict: true };
    } catch {
      /* fall through to partial */
    }
    try {
      return { value: block.input, strict: false };
    } catch {
      return { value: undefined, strict: false };
    }
  }
  return { value: block.input, strict: true };
}

/**
 * Call Claude and get back the input of exactly one call to `toolName`.
 * Uses streaming (finalMessage) so long generations never hit HTTP timeouts.
 * Claude Opus 5.5 / Sonnet 5.5 reject forced tool_choice, so we use tool_choice auto with a single
 * tool + explicit instruction, and retry when the model does not call it.
 */
export async function callStructured<T = unknown>(req: StructuredRequest): Promise<StructuredResult<T>> {
  return LLM_PROVIDER === "verda" ? callVerda<T>(req) : callAnthropic<T>(req);
}

async function callAnthropic<T>(req: StructuredRequest): Promise<StructuredResult<T>> {
  const started = Date.now();
  let tokensIn = 0;
  let tokensOut = 0;
  let model = req.model;
  let maxTokens = req.maxTokens;
  let lastError = "unknown error";
  let nudge = "";
  let partial: unknown = undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const isLast = attempt === MAX_ATTEMPTS;
    await acquire();
    let msg: Anthropic.Message;
    try {
      const stream = client().messages.stream(
        {
          model,
          max_tokens: maxTokens,
          system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
          messages: [
            {
              role: "user",
              content:
                req.user +
                `\n\nRespond by calling the \`${req.toolName}\` tool exactly once with the complete result. Do not reply with plain text.` +
                nudge,
            },
          ],
          tools: [
            {
              name: req.toolName,
              description: req.toolDescription || `Submit the result.`,
              input_schema: req.schema as Anthropic.Tool.InputSchema,
              // Eager (unbuffered) input streaming is deliberately OFF: we only consume the final
              // message, and with it on the API stops validating tool JSON (we saw malformed arrays
              // in long CAD outputs). Buffered input arrives as well-formed JSON.
              eager_input_streaming: false,
            },
          ],
          tool_choice: { type: "auto", disable_parallel_tool_use: true },
          ...(req.effort ? { output_config: { effort: req.effort } } : {}),
        },
        { timeout: LLM_TIMEOUT_MS },
      );
      msg = await stream.finalMessage();
    } catch (err) {
      release();
      lastError = err instanceof Error ? err.message : String(err);
      if (err instanceof Anthropic.APIError && !isRetryableApiError(err)) {
        // 400/401/403/404: retrying the same request will not help.
        throw new LlmError(`API error ${err.status ?? ""}: ${lastError}`.trim(), tokensIn, tokensOut);
      }
      if (!isLast) {
        req.onRetry?.(attempt, `API error: ${lastError.slice(0, 160)}`);
        await sleep(2000 * attempt * attempt);
        continue;
      }
      break;
    }
    release();

    const u = msg.usage;
    tokensIn += (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
    tokensOut += u.output_tokens || 0;

    if (msg.stop_reason === "refusal") {
      lastError = "model declined the request (refusal)";
      // Client-side fallback: retry on the other model tier.
      model = model === MODEL_HEAVY ? MODEL_FAST : MODEL_HEAVY;
      if (!isLast) {
        req.onRetry?.(attempt, `refusal, retrying on ${model}`);
        continue;
      }
      break;
    }

    const toolBlock = msg.content.find(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === req.toolName,
    );

    if (toolBlock) {
      const { value, strict } = readToolInput(toolBlock);
      const usable = value && typeof value === "object";
      if (msg.stop_reason === "max_tokens" || !strict) {
        // Output was cut off. Keep the partial result in case every attempt truncates.
        if (usable) partial = value;
        lastError = `output truncated at max_tokens=${maxTokens}`;
        if (!isLast) {
          maxTokens = Math.min(Math.round(maxTokens * 1.6), 64000);
          nudge = "\n\nIMPORTANT: your previous answer was too long and got cut off. Be more concise (shorter descriptions, fewer words), but keep the result complete.";
          req.onRetry?.(attempt, `${lastError}; retrying with max_tokens=${maxTokens}`);
          continue;
        }
        break;
      }
      const invalid = usable ? req.validate?.(value) ?? null : "tool input was empty or not an object";
      if (!invalid) {
        return { data: value as T, model, tokensIn, tokensOut, ms: Date.now() - started, truncated: false, attempts: attempt };
      }
      lastError = invalid;
      nudge = `\n\nIMPORTANT: your previous answer was rejected: ${invalid}. Call \`${req.toolName}\` again with a complete, well-formed result (arrays as real JSON arrays, not strings).`;
    } else {
      const text = msg.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      const json = text ? extractJsonFromText(text) : undefined;
      if (json && typeof json === "object") {
        return { data: json as T, model, tokensIn, tokensOut, ms: Date.now() - started, truncated: false, attempts: attempt };
      }
      lastError = `model did not call ${req.toolName} (stop_reason=${msg.stop_reason})`;
      if (msg.stop_reason === "max_tokens") maxTokens = Math.min(Math.round(maxTokens * 1.6), 64000);
      nudge = `\n\nIMPORTANT: you MUST call the \`${req.toolName}\` tool. Plain-text answers are discarded.`;
    }

    if (!isLast) {
      req.onRetry?.(attempt, lastError);
      await sleep(1000 * attempt);
    }
  }

  if (partial && typeof partial === "object") {
    return { data: partial as T, model, tokensIn, tokensOut, ms: Date.now() - started, truncated: true, attempts: MAX_ATTEMPTS };
  }
  throw new LlmError(lastError, tokensIn, tokensOut);
}

/* ------------------------------------------------------------------ */
/* Verda Inference                                                     */
/* ------------------------------------------------------------------ */

/** Map our effort levels onto Verda's reasoning_effort (none | low | high | max). GLM only supports "high". */
function verdaReasoning(model: string, effort?: Effort): VerdaChatRequest["reasoning_effort"] {
  if (/^glm/i.test(model)) return "high";
  if (!effort) return undefined;
  if (effort === "low" || effort === "medium") return "low";
  if (effort === "max") return "max";
  return "high";
}

/**
 * Best-effort parse of JSON that was cut off mid-stream: cut back to the last complete element and close every
 * open array/object. Returns undefined when nothing usable is left.
 */
export function repairTruncatedJson(raw: string): unknown | undefined {
  const start = raw.indexOf("{");
  if (start < 0) return undefined;
  const s = raw.slice(start);
  const stack: string[] = [];
  let inStr = false;
  let esc = false;
  // Cut points: index just after a complete element, with the bracket stack at that point.
  let cut: { at: number; stack: string[] } | null = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
    else if (ch === "}" || ch === "]") {
      stack.pop();
      if (!stack.length) return tryParse(s.slice(0, i + 1));
      cut = { at: i + 1, stack: [...stack] };
    } else if (ch === ",") cut = { at: i, stack: [...stack] };
  }
  if (!cut) return undefined;
  return tryParse(s.slice(0, cut.at) + cut.stack.reverse().join(""));
}

function tryParse(s: string): unknown | undefined {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

function isRetryableVerdaError(err: unknown): boolean {
  if (err instanceof VerdaApiError) return err.status === 408 || err.status === 409 || err.status === 429 || err.status >= 500;
  const msg = String((err as Error)?.message || err);
  return /timed out|timeout|ECONNRESET|socket hang up|terminated|network|fetch failed|aborted/i.test(msg);
}

/**
 * Same contract as the Anthropic path, on Verda's OpenAI-compatible API: one function tool, forced with
 * tool_choice when the model supports it (GLM does not: we fall back to "auto" + instruction).
 */
async function callVerda<T>(req: StructuredRequest): Promise<StructuredResult<T>> {
  const started = Date.now();
  let tokensIn = 0;
  let tokensOut = 0;
  let model = req.model;
  let maxTokens = req.maxTokens;
  let lastError = "unknown error";
  let nudge = "";
  let partial: unknown = undefined;
  let forceTool = !/^glm/i.test(model);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const isLast = attempt === MAX_ATTEMPTS;
    await acquire();
    let msg;
    try {
      msg = await verdaChat(
        {
          model,
          max_tokens: maxTokens,
          messages: [
            { role: "system", content: req.system },
            {
              role: "user",
              content:
                req.user +
                `\n\nRespond by calling the \`${req.toolName}\` function exactly once with the complete result as valid JSON. Do not reply with plain text.` +
                nudge,
            },
          ],
          tools: [{ type: "function", function: { name: req.toolName, description: req.toolDescription || "Submit the result.", parameters: req.schema } }],
          tool_choice: forceTool ? { type: "function", function: { name: req.toolName } } : "auto",
          reasoning_effort: verdaReasoning(model, req.effort),
        },
        LLM_TIMEOUT_MS,
      );
    } catch (err) {
      release();
      lastError = err instanceof Error ? err.message : String(err);
      if (err instanceof VerdaApiError && err.status === 400 && forceTool && /forced tool call|tool_choice/i.test(err.message)) {
        forceTool = false; // model rejects forced tool calls: same attempt again with tool_choice auto
        attempt--;
        continue;
      }
      if (!isRetryableVerdaError(err)) {
        throw new LlmError(`Verda API error: ${lastError}`, tokensIn, tokensOut);
      }
      if (!isLast) {
        req.onRetry?.(attempt, `API error: ${lastError.slice(0, 160)}`);
        const wait = err instanceof VerdaApiError && err.retryAfterMs ? err.retryAfterMs : 2000 * attempt * attempt;
        await sleep(Math.min(wait, 30_000));
        continue;
      }
      break;
    }
    release();

    tokensIn += msg.promptTokens;
    tokensOut += msg.completionTokens;
    const truncated = msg.finishReason === "length";
    const call = msg.toolCalls.find((c) => c.name === req.toolName) || msg.toolCalls[0];

    if (call) {
      let value = tryParse(call.arguments);
      const strict = value !== undefined;
      if (!strict) value = repairTruncatedJson(call.arguments);
      const usable = Boolean(value && typeof value === "object");
      if (truncated || !strict) {
        if (usable) partial = value;
        lastError = truncated ? `output truncated at max_tokens=${maxTokens}` : "function arguments were not valid JSON";
        if (!isLast) {
          if (truncated) maxTokens = Math.min(Math.round(maxTokens * 1.6), 64000);
          nudge = truncated
            ? "\n\nIMPORTANT: your previous answer was too long and got cut off. Be more concise (shorter descriptions, fewer words), but keep the result complete."
            : "\n\nIMPORTANT: your previous function arguments were not valid JSON. Emit strictly valid JSON.";
          req.onRetry?.(attempt, `${lastError}${truncated ? `; retrying with max_tokens=${maxTokens}` : ""}`);
          continue;
        }
        break;
      }
      const invalid = usable ? req.validate?.(value) ?? null : "function arguments were empty or not an object";
      if (!invalid) {
        return { data: value as T, model, tokensIn, tokensOut, ms: Date.now() - started, truncated: false, attempts: attempt };
      }
      lastError = invalid;
      nudge = `\n\nIMPORTANT: your previous answer was rejected: ${invalid}. Call \`${req.toolName}\` again with a complete, well-formed result (arrays as real JSON arrays, not strings).`;
    } else {
      const json = msg.content ? extractJsonFromText(msg.content) : undefined;
      if (json && typeof json === "object" && !req.validate?.(json)) {
        return { data: json as T, model, tokensIn, tokensOut, ms: Date.now() - started, truncated: false, attempts: attempt };
      }
      lastError = `model did not call ${req.toolName} (finish_reason=${msg.finishReason})`;
      if (truncated) maxTokens = Math.min(Math.round(maxTokens * 1.6), 64000);
      nudge = `\n\nIMPORTANT: you MUST call the \`${req.toolName}\` function. Plain-text answers are discarded.`;
      // Second miss on the heavy model: try the other tier.
      if (attempt >= 2) model = model === MODEL_HEAVY ? MODEL_FAST : MODEL_HEAVY;
    }

    if (!isLast) {
      req.onRetry?.(attempt, lastError);
      await sleep(1000 * attempt);
    }
  }

  if (partial && typeof partial === "object") {
    return { data: partial as T, model, tokensIn, tokensOut, ms: Date.now() - started, truncated: true, attempts: MAX_ATTEMPTS };
  }
  throw new LlmError(lastError, tokensIn, tokensOut);
}
