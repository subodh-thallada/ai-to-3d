import { useState, type FormEvent } from "react";
import { BadgeCheck, CreditCard, ExternalLink, Store, TriangleExclamationPoint } from "lucide-react";
import type { Commerce, Project } from "@protoforge/shared";
import { listForSale, startCheckout } from "../../api";
import { Badge, Button, Card, SectionTitle, Spinner } from "../../components/ui";
import { fmtDateTime } from "../../lib/format";
import { useHealth } from "../../lib/hooks";

function fmtPrice(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

/** Sell the generated design package through Creem: list it at a price, then buyers pay on Creem's hosted checkout. */
export function SellPanel({ project, onCommerce }: { project: Project; onCommerce: (c: Commerce) => void }) {
  const { health } = useHealth();
  const commerce = project.commerce;
  const [price, setPrice] = useState(() => ((commerce?.priceCents ?? 1900) / 100).toFixed(2));
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<"list" | "buy" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!health?.payments) return null;
  const finished = project.status === "done";
  const priceCents = Math.round(Number(price) * 100);
  const priceValid = Number.isFinite(priceCents) && priceCents >= 100 && priceCents <= 1_000_000;

  const list = async (e: FormEvent) => {
    e.preventDefault();
    if (!priceValid || busy) return;
    setBusy("list");
    setError(null);
    try {
      onCommerce(await listForSale(project.id, priceCents));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const buy = async () => {
    if (busy) return;
    setBusy("buy");
    setError(null);
    try {
      const { checkoutUrl } = await startCheckout(project.id, email.trim() || undefined);
      window.location.assign(checkoutUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  };

  const orders = commerce?.orders ?? [];

  return (
    <div>
      <SectionTitle
        right={
          <Badge tone={health.payments === "live" ? "ok" : "warn"} title="Payments are processed by Creem (creem.io)">
            Creem · {health.payments}
          </Badge>
        }
      >
        Sell this design
      </SectionTitle>
      <Card className="grid grid-cols-1 gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            <Store size={14} className="text-accent" />
            {project.brief?.name} — design package
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-ink-dim">
            A one-time digital product: the 3D CAD assembly, {project.electronics ? "electronics and wiring, " : ""}
            {project.firmware ? "firmware, " : ""}bill of materials and assembly guide. Buyers pay on Creem's hosted checkout.
          </p>
          <form onSubmit={list} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-[11px] text-ink-faint">
              Price ({commerce?.currency ?? "USD"})
              <input
                type="number"
                min={1}
                max={10000}
                step={0.01}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                disabled={!finished || busy !== null}
                className="h-7 w-28 rounded-md border border-line-strong bg-panel-2 px-2 font-mono text-[12px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              />
            </label>
            <Button type="submit" disabled={!finished || !priceValid || busy !== null || (commerce?.priceCents === priceCents)}>
              {busy === "list" ? <Spinner size={12} /> : <Store size={12} />}
              {commerce ? "Update price" : "List on Creem"}
            </Button>
          </form>
          {!finished && <p className="mt-2 text-[11.5px] text-ink-faint">Available once the pipeline finishes.</p>}
        </div>

        <div className="min-w-0 border-t border-line pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-4">
          {commerce ? (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-[22px] font-semibold tracking-tight text-ink">{fmtPrice(commerce.priceCents, commerce.currency)}</span>
                <span className="text-[11.5px] text-ink-faint">one-time</span>
                {commerce.productUrl && (
                  <a href={commerce.productUrl} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-[11.5px] text-ink-dim hover:text-ink">
                    Product page <ExternalLink size={11} />
                  </a>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  placeholder="Email (optional)"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-label="Buyer email"
                  className="h-9 min-w-0 flex-1 rounded-md border border-line-strong bg-panel-2 px-2.5 text-[12.5px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                />
                <Button variant="primary" size="md" onClick={buy} disabled={busy !== null}>
                  {busy === "buy" ? <Spinner size={13} /> : <CreditCard size={14} />}
                  Buy design package
                </Button>
              </div>
              <div className="mt-3 text-[11.5px] text-ink-faint">
                {orders.length ? (
                  <ul className="space-y-1">
                    {orders.slice(-3).map((o) => (
                      <li key={o.checkoutId} className="flex items-center gap-1.5 text-ok">
                        <BadgeCheck size={12} /> Paid · {o.orderId || o.checkoutId} · {fmtDateTime(o.at)}
                      </li>
                    ))}
                    {orders.length > 3 && <li>+{orders.length - 3} more orders</li>}
                  </ul>
                ) : (
                  "No orders yet."
                )}
              </div>
            </>
          ) : (
            <div className="flex h-full flex-col justify-center gap-1 rounded-md border border-dashed border-line-strong px-3 py-3 text-[12px] text-ink-faint">
              <span className="text-ink-dim">Not listed yet</span>
              <span>Set a price and list it. A buy button, the Creem product link and paid orders then show up here.</span>
            </div>
          )}
        </div>
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-[12px] text-bad md:col-span-2">
            <TriangleExclamationPoint size={13} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </Card>
    </div>
  );
}
