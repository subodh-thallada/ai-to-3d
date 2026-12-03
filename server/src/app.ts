import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { nanoid } from "nanoid";
import { CATALOG, type CommerceOrder, type HealthInfo, type Project } from "@protoforge/shared";
import { LLM_PROVIDER, MODEL_FAST, MODEL_HEAVY, SERVERLESS, WEB_DIST } from "./config";
import { FAB_FILES } from "./fabricate";
import { createCheckout, createProduct, creemMode, verifyRedirect, verifyWebhook } from "./creem";
import { boatConfigured } from "./boat";
import { attachPollingStream, attachStream, backlogFor, dropBus } from "./events";
import { keenableMode, webSearch } from "./keenable";
import { llmConfigured, llmKeyName } from "./llm";
import { continueFabrication, fabricateProject, getLiveProject, isRunning, refineProject, resumeIfStalled, startProject } from "./pipeline";
import type { ProjectStore } from "./store";


const MAX_PROMPT = 2000;
/** Default price of a design package on Creem when the seller does not set one. */
const DEFAULT_PRICE_CENTS = Number(process.env.CREEM_DEFAULT_PRICE_CENTS) || 1900;
const CURRENCY = (process.env.CREEM_CURRENCY || "USD").toUpperCase();

/** Public origin of this deployment, for Creem's success_url. */
function originOf(req: Request): string {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, "");
  const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0] || req.protocol || "https";
  const host = (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0] || req.headers.host;
  return `${proto}://${host}`;
}

/** Build the Express app. Used by the long-running server (index.ts) and the Vercel function (vercel.ts). */
export function createApp(store: ProjectStore, mongoError?: string, opts: { serveWeb?: boolean } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors());

  const api = express.Router();

  /** Record a paid order once (idempotent per checkout), on the live copy too if the project is generating. */
  const recordOrder = async (projectId: string, order: CommerceOrder): Promise<Project | null> => {
    const p = await store.get(projectId);
    if (!p?.commerce) return p;
    for (const target of [p, getLiveProject(projectId)]) {
      if (!target?.commerce) continue;
      const existing = target.commerce.orders.find((o) => o.checkoutId === order.checkoutId);
      if (existing) Object.assign(existing, Object.fromEntries(Object.entries(order).filter(([, v]) => v !== undefined)));
      else target.commerce.orders.push(order);
    }
    p.updatedAt = new Date().toISOString();
    await store.save(p);
    return p;
  };

  // Creem webhook: needs the raw body for the HMAC, so it is registered before express.json().
  app.post("/api/creem/webhook", express.raw({ type: "*/*", limit: "1mb" }), async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
    if (!process.env.CREEM_WEBHOOK_SECRET) return void res.status(503).json({ error: "CREEM_WEBHOOK_SECRET is not configured" });
    if (!verifyWebhook(raw, req.header("creem-signature"))) return void res.status(401).json({ error: "invalid signature" });
    const ev = JSON.parse(raw.toString("utf8")) as {
      eventType?: string;
      object?: { id?: string; metadata?: Record<string, string>; order?: { id?: string; amount?: number }; customer?: { id?: string; email?: string } };
    };
    if (ev.eventType === "checkout.completed" && ev.object?.id && ev.object.metadata?.projectId) {
      await recordOrder(ev.object.metadata.projectId, {
        checkoutId: ev.object.id,
        orderId: ev.object.order?.id,
        customerId: ev.object.customer?.id,
        email: ev.object.customer?.email,
        amountCents: ev.object.order?.amount,
        at: new Date().toISOString(),
        via: "webhook",
      });
    }
    res.json({ received: true });
  });

  app.use(express.json({ limit: "5mb" }));

  const loadProject = async (id: string) => getLiveProject(id) || (await store.get(id));
  /** Serverless: continue a pipeline whose invocation ran out of time (no-op elsewhere). */
  const kick = (p: Project) =>
    resumeIfStalled(store, p).catch((err) => {
      console.error("[resume]", (err as Error).message);
      return false;
    });

  api.get("/health", (_req, res) => {
    const info: HealthInfo = {
      ok: true,
      storage: store.kind,
      anthropic: llmConfigured(),
      provider: LLM_PROVIDER,
      models: { heavy: MODEL_HEAVY, fast: MODEL_FAST },
      search: keenableMode(),
      payments: creemMode(),
      sandbox: boatConfigured() ? "boat" : null,
    };
    if (mongoError) info.mongoError = mongoError;
    res.json(info);
  });

  api.get("/catalog", (_req, res) => {
    res.json(CATALOG);
  });

  api.get("/projects", async (_req, res) => {
    const list = await store.list(50);
    // Running projects: prefer the live in-memory status
    res.json(
      list.map((s) => {
        const p = getLiveProject(s.id);
        return p ? { ...s, status: p.status, name: p.brief?.name ?? s.name, tagline: p.brief?.tagline ?? s.tagline, partCount: p.cad?.parts.length ?? s.partCount } : s;
      }),
    );
  });

  api.post("/projects", async (req, res) => {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt) return void res.status(400).json({ error: "prompt is required" });
    if (prompt.length > MAX_PROMPT) return void res.status(400).json({ error: `prompt is too long (max ${MAX_PROMPT} characters)` });
    if (!llmConfigured()) return void res.status(503).json({ error: `${llmKeyName()} is not configured on the server` });
    const project = await startProject(store, prompt);
    res.status(201).json({ id: project.id });
  });

  api.get("/projects/:id", async (req, res) => {
    const p = await loadProject(req.params.id);
    if (!p) return void res.status(404).json({ error: "project not found" });
    if (SERVERLESS && p.status === "running") await kick(p);
    continueFabrication(store, p);
    res.json(p);
  });

  api.post("/projects/:id/resume", async (req, res) => {
    const p = await loadProject(req.params.id);
    if (!p) return void res.status(404).json({ error: "project not found" });
    res.json({ resumed: await kick(p) });
  });

  api.delete("/projects/:id", async (req, res) => {
    if (isRunning(req.params.id)) return void res.status(409).json({ error: "project is still generating; wait for it to finish" });
    await store.delete(req.params.id);
    dropBus(req.params.id);
    res.json({ ok: true });
  });

  api.post("/projects/:id/refine", async (req, res) => {
    const instruction = typeof req.body?.instruction === "string" ? req.body.instruction.trim() : "";
    if (!instruction) return void res.status(400).json({ error: "instruction is required" });
    if (instruction.length > MAX_PROMPT) return void res.status(400).json({ error: `instruction is too long (max ${MAX_PROMPT} characters)` });
    if (isRunning(req.params.id)) return void res.status(409).json({ error: "project is already generating" });
    if (!llmConfigured()) return void res.status(503).json({ error: `${llmKeyName()} is not configured on the server` });
    const p = await store.get(req.params.id);
    if (!p) return void res.status(404).json({ error: "project not found" });
    await refineProject(store, p, instruction);
    res.json({ id: p.id });
  });

  /* ---------------- Web search (Keenable) ---------------- */

  api.get("/search", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) return void res.status(400).json({ error: "q is required" });
    if (q.length > 300) return void res.status(400).json({ error: "query is too long (max 300 characters)" });
    try {
      res.json({ query: q, results: await webSearch(q, { maxResults: 8 }) });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  /* ---------------- Selling the design package (Creem) ---------------- */

  /** List (or re-price) the project's design package as a one-time Creem product. */
  api.post("/projects/:id/listing", async (req, res) => {
    const mode = creemMode();
    if (!mode) return void res.status(503).json({ error: "CREEM_API_KEY is not configured on the server" });
    if (isRunning(req.params.id)) return void res.status(409).json({ error: "project is still generating; list it once it is done" });
    const p = await store.get(req.params.id);
    if (!p) return void res.status(404).json({ error: "project not found" });
    if (p.status !== "done" || !p.brief) return void res.status(409).json({ error: "only finished designs can be listed" });
    const priceCents = Math.round(Number(req.body?.priceCents ?? p.commerce?.priceCents ?? DEFAULT_PRICE_CENTS));
    if (!Number.isFinite(priceCents) || priceCents < 100 || priceCents > 1_000_000) {
      return void res.status(400).json({ error: "price must be between 1.00 and 10,000.00" });
    }
    if (p.commerce && p.commerce.priceCents === priceCents && p.commerce.mode === mode) return void res.json(p.commerce);
    const b = p.brief;
    const parts = p.cad?.parts.length || 0;
    const description =
      `${b.tagline || b.description || p.prompt}\n\n` +
      `Complete AI-generated design package: 3D CAD assembly (${parts} parts, STL/GLB), ` +
      `${p.electronics ? "electronics netlist, schematic and breadboard wiring, " : ""}` +
      `${p.firmware ? "firmware source, " : ""}bill of materials with suppliers, and step-by-step assembly guide.`;
    try {
      const prod = await createProduct({
        // external_id makes this an upsert; a new price gets a new product so open checkouts keep theirs
        externalId: `protoforge-${p.id}-${priceCents}`,
        name: `${b.name} — design package`,
        description,
        priceCents,
        currency: CURRENCY,
      });
      p.commerce = {
        productId: prod.id,
        priceCents: prod.price ?? priceCents,
        currency: prod.currency || CURRENCY,
        mode,
        productUrl: prod.product_url,
        listedAt: new Date().toISOString(),
        orders: p.commerce?.orders || [],
      };
      await store.save(p);
      res.json(p.commerce);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  /** Start a hosted Creem checkout for the listed design package. */
  api.post("/projects/:id/checkout", async (req, res) => {
    if (!creemMode()) return void res.status(503).json({ error: "CREEM_API_KEY is not configured on the server" });
    const p = await loadProject(req.params.id);
    if (!p) return void res.status(404).json({ error: "project not found" });
    if (!p.commerce) return void res.status(409).json({ error: "this design is not for sale yet" });
    const raw = typeof req.body?.email === "string" ? req.body.email.trim() : "";
    const email = /^\S+@\S+\.\S+$/.test(raw) ? raw : undefined;
    try {
      const co = await createCheckout({
        productId: p.commerce.productId,
        requestId: `${p.id}-${nanoid(8)}`,
        successUrl: `${originOf(req)}/p/${encodeURIComponent(p.id)}?purchase=1`,
        metadata: { projectId: p.id },
        email,
      });
      res.json({ checkoutId: co.id, checkoutUrl: co.checkout_url });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  /** Confirm a purchase from Creem's signed success redirect (params passed through in their original order). */
  api.post("/projects/:id/checkout/confirm", async (req, res) => {
    const params: [string, string][] = Array.isArray(req.body?.params)
      ? (req.body.params as unknown[]).filter(
          (x): x is [string, string] => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string",
        )
      : [];
    const creemParams = params.filter(([k]) => k !== "purchase");
    if (!verifyRedirect(creemParams)) return void res.status(400).json({ error: "invalid or missing Creem signature" });
    const get = (k: string) => creemParams.find(([x]) => x === k)?.[1] || undefined;
    const checkoutId = get("checkout_id");
    if (!checkoutId) return void res.status(400).json({ error: "checkout_id missing" });
    const p = await recordOrder(req.params.id, {
      checkoutId,
      orderId: get("order_id"),
      customerId: get("customer_id"),
      at: new Date().toISOString(),
      via: "redirect",
    });
    if (!p) return void res.status(404).json({ error: "project not found" });
    res.json({ ok: true, commerce: p.commerce });
  });

  /* ---------------- Manufacturing build (Boat) ---------------- */

  /** (Re)build the CAD model as B-rep solids in a Boat sandbox; progress arrives in project.fabrication. */
  api.post("/projects/:id/fabricate", async (req, res) => {
    if (!boatConfigured()) return void res.status(503).json({ error: "BOAT_API_KEY is not configured on the server" });
    if (isRunning(req.params.id)) return void res.status(409).json({ error: "project is still generating; it builds on Boat when it is done" });
    const p = await store.get(req.params.id);
    if (!p) return void res.status(404).json({ error: "project not found" });
    if (p.status === "running") return void res.status(409).json({ error: "project is still generating" });
    const f = p.fabrication;
    if (f && (f.status === "queued" || f.status === "building") && f.leaseUntil && Date.parse(f.leaseUntil) > Date.now()) {
      return void res.status(409).json({ error: "a build is already running" });
    }
    try {
      res.status(202).json(await fabricateProject(store, p));
    } catch (err) {
      res.status(409).json({ error: (err as Error).message });
    }
  });

  /** Download a stored manufacturing file (model.step, parts-stl.zip, model.glb, report.json). */
  api.get("/projects/:id/files/:name", async (req, res) => {
    const spec = FAB_FILES.find((f) => f.name === req.params.name);
    if (!spec) return void res.status(404).json({ error: "unknown file" });
    const file = await store.getFile(req.params.id, spec.name);
    if (!file) return void res.status(404).json({ error: "file not found; build the project on Boat first" });
    const p = await store.get(req.params.id);
    const base = (p?.brief?.name || req.params.id).replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-") || req.params.id;
    const inline = req.query.inline === "1";
    // Serve the stored gzip as-is when the client accepts it: keeps big STEP/GLB files under serverless response limits.
    const gz = file.gzipped && /\bgzip\b/.test(String(req.headers["accept-encoding"] || "")) ? file.gzipped : null;
    const body = gz || file.data;
    res.setHeader("Content-Type", file.contentType);
    if (gz) res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("Content-Length", String(body.length));
    res.setHeader("Cache-Control", "private, max-age=60");
    res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${base}-${spec.name}"`);
    res.end(body);
  });

  api.get("/projects/:id/logs", async (req, res) => {
    const p = await loadProject(req.params.id);
    if (!p) return void res.status(404).json({ error: "project not found" });
    res.json(await store.getLogs(req.params.id));
  });

  api.get("/projects/:id/stream", async (req, res) => {
    const p = await loadProject(req.params.id);
    if (!p) return void res.status(404).json({ error: "project not found" });
    const logs = backlogFor(p.id) || (await store.getLogs(p.id, 300));
    if (!SERVERLESS) return attachStream(req, res, p, logs);
    // Serverless: the pipeline may run in another instance, so poll the store instead of the in-process bus.
    if (p.status === "running") await kick(p);
    attachPollingStream(req, res, p, logs, {
      load: async () => getLiveProject(p.id) || (await store.get(p.id)),
      logs: () => store.getLogs(p.id, 300),
      onTick: (cur) => {
        if (cur.status === "running") void kick(cur);
        else continueFabrication(store, cur);
      },
    });
  });

  api.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use("/api", api);

  // Static web build (production) with SPA fallback
  if (opts.serveWeb !== false && fs.existsSync(path.join(WEB_DIST, "index.html"))) {
    app.use(express.static(WEB_DIST, { index: false, maxAge: "1h" }));
    app.get("/{*splat}", (req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      res.sendFile(path.join(WEB_DIST, "index.html"));
    });
    console.log(`[web] serving ${WEB_DIST}`);
  }

  // Error handler: never leak stack traces, never crash.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    void _next;
    const status = (err as { status?: number; statusCode?: number })?.status || (err as { statusCode?: number })?.statusCode || 500;
    const message = err instanceof Error ? err.message : String(err);
    if (status >= 500) console.error("[http]", message);
    if (res.headersSent) return;
    res.status(status).json({ error: status >= 500 ? `internal error: ${message}` : message });
  });

  return app;
}
