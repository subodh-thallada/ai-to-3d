/**
 * Verda Inference client (https://docs.verda.com/inference/): OpenAI-compatible Chat Completions at
 * https://inference.verda.com/v1, Bearer auth with a project Inference API key.
 * Always streams: non-streamed requests are cut off after 60 s, streamed ones may run up to 20 min.
 */
import { VERDA_BASE_URL } from "./config";

export function verdaConfigured(): boolean {
  return Boolean(process.env.VERDA_API_KEY);
}

export interface VerdaTool {
  type: "function";
  function: { name: string; description?: string; parameters: Record<string, unknown> };
}

export interface VerdaChatRequest {
  model: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  max_tokens: number;
  tools?: VerdaTool[];
  tool_choice?: "auto" | "none" | { type: "function"; function: { name: string } };
  reasoning_effort?: "none" | "low" | "high" | "max";
  response_format?: { type: "json_object" };
}

export interface VerdaToolCall {
  name: string;
  arguments: string;
}

export interface VerdaChatResult {
  content: string;
  toolCalls: VerdaToolCall[];
  finishReason: string | null;
  promptTokens: number;
  completionTokens: number;
}

export class VerdaApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "VerdaApiError";
  }
}

/** Run one streamed chat completion and aggregate the deltas (content, tool call arguments, usage). */
export async function verdaChat(req: VerdaChatRequest, timeoutMs: number): Promise<VerdaChatResult> {
  const key = process.env.VERDA_API_KEY;
  if (!key) throw new VerdaApiError("VERDA_API_KEY is not configured", 401, "invalid_api_key");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error(`Verda request timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
  try {
    const res = await fetch(`${VERDA_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ ...req, stream: true, stream_options: { include_usage: true } }),
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      let code = "http_error";
      let message = text.slice(0, 400) || res.statusText;
      try {
        const err = (JSON.parse(text) as { error?: { code?: string; message?: string } }).error;
        if (err?.code) code = err.code;
        if (err?.message) message = err.message;
      } catch {
        /* non-JSON error body */
      }
      const ra = Number(res.headers.get("retry-after"));
      throw new VerdaApiError(`Verda ${res.status} ${code}: ${message}`, res.status, code, Number.isFinite(ra) && ra > 0 ? ra * 1000 : undefined);
    }

    const out: VerdaChatResult = { content: "", toolCalls: [], finishReason: null, promptTokens: 0, completionTokens: 0 };
    const decoder = new TextDecoder();
    let buf = "";
    const handle = (line: string) => {
      if (!line.startsWith("data:")) return;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") return;
      let chunk: {
        error?: { message?: string; code?: string };
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        choices?: {
          finish_reason?: string | null;
          delta?: { content?: string | null; tool_calls?: { index?: number; function?: { name?: string; arguments?: string } }[] };
        }[];
      };
      try {
        chunk = JSON.parse(data);
      } catch {
        return;
      }
      if (chunk.error) throw new VerdaApiError(`Verda stream error: ${chunk.error.message || "unknown"}`, 500, chunk.error.code || "stream_error");
      if (chunk.usage) {
        out.promptTokens = chunk.usage.prompt_tokens || 0;
        out.completionTokens = chunk.usage.completion_tokens || 0;
      }
      for (const c of chunk.choices || []) {
        if (c.finish_reason) out.finishReason = c.finish_reason;
        if (c.delta?.content) out.content += c.delta.content;
        for (const tc of c.delta?.tool_calls || []) {
          const i = tc.index ?? 0;
          const slot = (out.toolCalls[i] ||= { name: "", arguments: "" });
          if (tc.function?.name) slot.name = tc.function.name;
          if (tc.function?.arguments) slot.arguments += tc.function.arguments;
        }
      }
    };

    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        handle(buf.slice(0, nl).trim());
        buf = buf.slice(nl + 1);
      }
    }
    if (buf.trim()) handle(buf.trim());
    out.toolCalls = out.toolCalls.filter(Boolean);
    return out;
  } finally {
    clearTimeout(timer);
  }
}
