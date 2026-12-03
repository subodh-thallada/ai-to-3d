/**
 * Creem payments (https://docs.creem.io): every generated design can be listed as a one-time digital product
 * (the full design package: CAD, electronics, firmware, BOM, assembly) and bought through a hosted checkout.
 * Test keys (creem_test_…) go to test-api.creem.io, live keys to api.creem.io.
 */
import crypto from "node:crypto";

export type CreemMode = "live" | "test";

export function creemMode(): CreemMode | null {
  const key = process.env.CREEM_API_KEY;
  if (!key) return null;
  return key.startsWith("creem_test_") ? "test" : "live";
}

function base(): string {
  if (process.env.CREEM_BASE_URL) return process.env.CREEM_BASE_URL.replace(/\/+$/, "");
  return creemMode() === "test" ? "https://test-api.creem.io/v1" : "https://api.creem.io/v1";
}

async function creem<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const key = process.env.CREEM_API_KEY;
  if (!key) throw new Error("CREEM_API_KEY is not configured");
  const res = await fetch(base() + path, {
    method,
    headers: { "x-api-key": key, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON */
  }
  if (!res.ok) {
    const m = (data as { message?: unknown } | null)?.message;
    throw new Error(`Creem ${res.status}: ${Array.isArray(m) ? m.join("; ") : typeof m === "string" ? m : text.slice(0, 200)}`);
  }
  return data as T;
}

export interface CreemProduct {
  id: string;
  price: number;
  currency: string;
  product_url?: string;
}

/** Create (or upsert by external_id) a one-time digital product. */
export function createProduct(p: { externalId: string; name: string; description: string; priceCents: number; currency: string }): Promise<CreemProduct> {
  return creem<CreemProduct>("POST", "/products", {
    external_id: p.externalId,
    name: p.name.slice(0, 120),
    description: p.description.slice(0, 1000),
    price: p.priceCents,
    currency: p.currency,
    billing_type: "onetime",
    tax_mode: "exclusive",
    tax_category: "digital-goods-service",
  });
}

export interface CreemCheckout {
  id: string;
  checkout_url: string;
  status: string;
}

export function createCheckout(p: {
  productId: string;
  requestId: string;
  successUrl: string;
  metadata: Record<string, string>;
  email?: string;
}): Promise<CreemCheckout> {
  return creem<CreemCheckout>("POST", "/checkouts", {
    product_id: p.productId,
    request_id: p.requestId,
    success_url: p.successUrl,
    metadata: p.metadata,
    ...(p.email ? { customer: { email: p.email } } : {}),
  });
}

/**
 * Verify the signature Creem appends to success_url: SHA-256 hex of the redirect params (in URL order, empty
 * values dropped) as "k=v|k=v|…|salt=<apiKey>".
 */
export function verifyRedirect(params: [string, string][]): boolean {
  const key = process.env.CREEM_API_KEY;
  const sig = params.find(([k]) => k === "signature")?.[1];
  if (!key || !sig) return false;
  const data = params
    .filter(([k, v]) => k !== "signature" && v && v !== "null")
    .map(([k, v]) => `${k}=${v}`)
    .concat(`salt=${key}`)
    .join("|");
  const expected = crypto.createHash("sha256").update(data).digest("hex");
  return safeEqual(expected, sig);
}

/** Verify a webhook delivery: HMAC-SHA256 of the raw body with the webhook secret, hex, in `creem-signature`. */
export function verifyWebhook(rawBody: Buffer, signature: string | undefined): boolean {
  const secret = process.env.CREEM_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
