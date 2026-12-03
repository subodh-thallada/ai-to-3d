/**
 * Boat sandboxes (https://docs.boat.dev/api/v1): Ubuntu 24.04 cloud VMs driven over HTTP.
 * Base https://boat.dev/api/v1, `Authorization: Bearer <boat_… key>`. Every JSON answer carries `ok` and `type`;
 * errors are `{ ok: false, status, code, message, error: { …, details }, requestId }`.
 * Used to compile CAD models into real B-rep solids with CadQuery (see fabricate.ts).
 */
import { randomUUID } from "node:crypto";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function boatConfigured(): boolean {
  return Boolean(process.env.BOAT_API_KEY);
}

function base(): string {
  return (process.env.BOAT_API_BASE || "https://boat.dev/api/v1").replace(/\/+$/, "");
}

export class BoatApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "BoatApiError";
  }
}

interface ReqOpts {
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Retry 429 and retryable 5xx answers (never for commands: they may already be running) */
  retry?: boolean;
}

async function boat<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, opts: ReqOpts = {}): Promise<T> {
  const key = process.env.BOAT_API_KEY;
  if (!key) throw new BoatApiError("BOAT_API_KEY is not configured", 503, "not_configured");
  const retry = opts.retry ?? true;
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(base() + path, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
          ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...opts.headers,
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
      });
    } catch (err) {
      if (retry && attempt < 3) {
        await sleep(1000 * attempt);
        continue;
      }
      throw new BoatApiError(`Boat ${method} ${path}: ${(err as Error).message}`, 0, "network");
    }
    const text = await res.text();
    let data: Record<string, unknown> | null = null;
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      /* non-JSON */
    }
    if (res.ok && data?.ok !== false) return data as T;
    const err = (data?.error || {}) as { code?: string; message?: string; retryable?: boolean };
    const code = (data?.code as string | undefined) || err.code;
    const message = (data?.message as string | undefined) || err.message || text.slice(0, 200) || res.statusText;
    const retryable = res.status === 429 || err.retryable === true || data?.retryable === true || (res.status >= 500 && res.status !== 501);
    if (retry && retryable && attempt < 4) {
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 15_000) : 1000 * attempt);
      continue;
    }
    throw new BoatApiError(`Boat ${res.status}${code ? ` ${code}` : ""}: ${message}`, res.status, code, retryable);
  }
}

/* ------------------------------------------------------------------ */
/* Sandboxes                                                           */
/* ------------------------------------------------------------------ */

export type SandboxType = "small" | "default" | "large" | "xlarge";

export interface Sandbox {
  id: string;
  name?: string;
  state: string;
  createdAt?: string;
}

const READY = new Set(["ready", "idle", "running"]);

export interface CreateSandboxOptions {
  /** Saved snapshot name (or a bsh_ share code) to start from */
  from?: string;
  type?: SandboxType;
  ttlSeconds?: number;
  name?: string;
  labels?: Record<string, string>;
}

/** POST /sandboxes (202, `provisioning`). No account secrets are given to the sandbox (`noEnv`). */
export async function createSandbox(opts: CreateSandboxOptions = {}): Promise<Sandbox> {
  const body: Record<string, unknown> = { noEnv: true, ttlSeconds: opts.ttlSeconds ?? 1800 };
  if (opts.from) body.from = opts.from;
  if (opts.type) body.type = opts.type;
  if (opts.name) body.name = opts.name.slice(0, 120);
  if (opts.labels) body.labels = opts.labels;
  const r = await boat<{ sandbox: Sandbox }>("POST", "/sandboxes", { body, headers: { "Idempotency-Key": randomUUID() } });
  return r.sandbox;
}

export async function getSandbox(id: string): Promise<Sandbox> {
  const r = await boat<{ sandbox: Sandbox }>("GET", `/sandboxes/${encodeURIComponent(id)}`);
  return r.sandbox;
}

/** Poll GET /sandboxes/{id} until it is ready / idle / running. */
export async function waitReady(id: string, timeoutMs = 180_000): Promise<Sandbox> {
  const until = Date.now() + timeoutMs;
  let delay = 1000;
  for (;;) {
    const sb = await getSandbox(id);
    if (READY.has(sb.state)) return sb;
    if (sb.state === "error" || sb.state === "cancelled" || sb.state === "archived") {
      throw new BoatApiError(`sandbox ${id} is ${sb.state}`, 409, `sandbox_${sb.state}`);
    }
    if (Date.now() > until) throw new BoatApiError(`sandbox ${id} still ${sb.state} after ${Math.round(timeoutMs / 1000)}s`, 504, "timeout");
    await sleep(delay);
    delay = Math.min(3000, delay + 500);
  }
}

/** DELETE /sandboxes/{id} (irreversible; needs the X-Ascii-Confirm-Delete header). Best-effort: never throws. */
export async function deleteSandbox(id: string): Promise<boolean> {
  try {
    await boat("DELETE", `/sandboxes/${encodeURIComponent(id)}`, { headers: { "X-Ascii-Confirm-Delete": id } });
    return true;
  } catch (err) {
    console.warn(`[boat] delete ${id} failed: ${(err as Error).message}`);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Commands                                                            */
/* ------------------------------------------------------------------ */

export interface ExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Run a command synchronously (POST /sandboxes/{id}/commands, 600 s cap). */
export async function exec(
  id: string,
  command: string,
  opts: { timeoutSeconds?: number; cwd?: string; stdin?: string } = {},
): Promise<ExecResult> {
  const timeoutSeconds = Math.min(600, Math.max(1, Math.round(opts.timeoutSeconds ?? 30)));
  const body: Record<string, unknown> = { command, timeoutSeconds };
  if (opts.cwd) body.cwd = opts.cwd;
  if (opts.stdin !== undefined) body.stdin = opts.stdin;
  const r = await boat<ExecResult>("POST", `/sandboxes/${encodeURIComponent(id)}/commands`, {
    body,
    retry: false,
    timeoutMs: timeoutSeconds * 1000 + 70_000, // the API may also wait up to 60 s for a starting sandbox
  });
  return { exitCode: r.exitCode ?? null, stdout: r.stdout || "", stderr: r.stderr || "", timedOut: Boolean(r.timedOut) };
}

/** Start a command in the background; returns the process id to poll. */
export async function execDetached(id: string, command: string, opts: { cwd?: string } = {}): Promise<number> {
  const body: Record<string, unknown> = { command, detached: true };
  if (opts.cwd) body.cwd = opts.cwd;
  const r = await boat<{ processId: number }>("POST", `/sandboxes/${encodeURIComponent(id)}/commands`, { body, retry: false, timeoutMs: 90_000 });
  return r.processId;
}

export interface CommandStatus {
  status: "running" | "exited" | "lost";
  running: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** GET /sandboxes/{id}/commands/{processId}: status plus the tail of each log. */
export async function commandStatus(id: string, processId: number, tailBytes = 4000): Promise<CommandStatus> {
  return boat<CommandStatus>("GET", `/sandboxes/${encodeURIComponent(id)}/commands/${processId}?tailBytes=${tailBytes}`);
}

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

/** PUT /sandboxes/{id}/files (5 MiB decoded max; path under /home/user or /tmp, relative = /home/user). */
export async function writeFile(id: string, path: string, content: string, encoding: "utf8" | "base64" = "utf8"): Promise<void> {
  await boat("PUT", `/sandboxes/${encodeURIComponent(id)}/files`, { body: { path, content, encoding }, timeoutMs: 60_000 });
}

/** Read a file's bytes: GET /sandboxes/{id}/artifacts (≤ 50 MiB), else a signed download URL. */
export async function readFile(id: string, path: string): Promise<Buffer> {
  const key = process.env.BOAT_API_KEY;
  if (!key) throw new BoatApiError("BOAT_API_KEY is not configured", 503, "not_configured");
  const url = `${base()}/sandboxes/${encodeURIComponent(id)}/artifacts?path=${encodeURIComponent(path)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, redirect: "follow", signal: AbortSignal.timeout(120_000) });
  if (res.ok) return Buffer.from(await res.arrayBuffer());
  const down = await boat<{ url: string }>("POST", `/sandboxes/${encodeURIComponent(id)}/files/download-url`, { body: { path, ttlSeconds: 600 } });
  const r2 = await fetch(down.url, { signal: AbortSignal.timeout(120_000) });
  if (!r2.ok) throw new BoatApiError(`Boat download of ${path} failed: ${r2.status}`, r2.status, "download_failed");
  return Buffer.from(await r2.arrayBuffer());
}

/* ------------------------------------------------------------------ */
/* Saved snapshots (templates)                                         */
/* ------------------------------------------------------------------ */

export interface SavedSnapshot {
  name: string;
  status: "saving" | "ready" | "failed";
  error?: string;
}

/** GET /saved-snapshots/{name}, null when it does not exist. */
export async function getSavedSnapshot(name: string): Promise<SavedSnapshot | null> {
  try {
    const r = await boat<{ snapshot: SavedSnapshot }>("GET", `/saved-snapshots/${encodeURIComponent(name)}`);
    return r.snapshot;
  } catch (err) {
    if (err instanceof BoatApiError && err.status === 404) return null;
    throw err;
  }
}

/** POST /saved-snapshots: freeze a sandbox's disk under a name (202, `saving`; poll getSavedSnapshot). */
export async function saveSnapshot(sandboxId: string, name: string): Promise<SavedSnapshot> {
  const r = await boat<{ snapshot: SavedSnapshot }>("POST", "/saved-snapshots", { body: { sandboxId, name } });
  return r.snapshot;
}

/** Wait until a saved snapshot is ready (true) or failed / still saving at the deadline (false). */
export async function waitSnapshot(name: string, timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const s = await getSavedSnapshot(name).catch(() => null);
    if (s?.status === "ready") return true;
    if (!s || s.status === "failed" || Date.now() > until) return false;
    await sleep(3000);
  }
}
