/**
 * Keenable web search (https://docs.keenable.ai/api-reference/search): POST https://api.keenable.ai/v1/search with
 * X-API-Key, or the keyless /v1/search/public endpoint (rate limited per IP) when KEENABLE_API_KEY is not set.
 */
import type { WebResult } from "@protoforge/shared";

const BASE = (process.env.KEENABLE_BASE_URL || "https://api.keenable.ai").replace(/\/+$/, "");
const APP_TITLE = "Protoforge";

export function keenableMode(): "key" | "public" {
  return process.env.KEENABLE_API_KEY ? "key" : "public";
}

export interface SearchOptions {
  maxResults?: number;
  snippetMaxLength?: number;
  site?: string;
  timeoutMs?: number;
}

export async function webSearch(query: string, opts: SearchOptions = {}): Promise<WebResult[]> {
  const key = process.env.KEENABLE_API_KEY;
  const body: Record<string, unknown> = {
    query,
    max_results: Math.min(50, Math.max(1, opts.maxResults ?? 5)),
    snippet_max_length: Math.min(10000, Math.max(180, opts.snippetMaxLength ?? 400)),
  };
  if (opts.site) body.site = opts.site;
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (key) headers["X-API-Key"] = key;
  else headers["X-Keenable-Title"] = APP_TITLE;

  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${BASE}/v1/search${key ? "" : "/public"}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    });
    if (res.ok) {
      const data = (await res.json()) as { results?: { title?: string; url?: string; snippet?: string; published_at?: string }[] };
      return (data.results || [])
        .filter((r) => r && typeof r.url === "string")
        .map((r) => {
          const out: WebResult = { title: r.title || r.url!, url: r.url! };
          if (r.snippet) out.snippet = r.snippet;
          if (r.published_at) out.publishedAt = r.published_at;
          return out;
        });
    }
    const err = (await res.json().catch(() => ({}))) as { code?: string; message?: string; retryable?: boolean };
    const retryable = res.status === 429 || res.status === 422 || res.status >= 500 || err.retryable === true;
    if (!retryable || attempt >= 3) {
      throw new Error(`Keenable ${res.status}${err.code ? ` ${err.code}` : ""}: ${err.message || res.statusText}`);
    }
    const ra = Number(res.headers.get("retry-after"));
    await new Promise((r) => setTimeout(r, Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 10_000) : 800 * attempt));
  }
}
