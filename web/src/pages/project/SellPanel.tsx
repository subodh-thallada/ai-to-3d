import { useState, type FormEvent } from "react";
import { BadgeCheck, CreditCard, ExternalLink, Store, TriangleExclamationPoint } from "lucide-react";
import type { Commerce, Project } from "@protoforge/shared";
import { listForSale, startCheckout } from "../../api";
import { Button, Spinner } from "../../components/ui";
import { InspectorSection } from "./Inspector";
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
    <InspectorSection
      title="Sell"
      aside={
        <span className="text-[11px] text-ink-faint" title="Payments are processed by Creem (creem.io)">
          Creem{health.payments === "test" ? " · test" : ""}
        </span>
      }
    >
      {commerce ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-2">
            <span className="text-[20px] font-semibold tracking-tight text-ink tabular-nums">{fmtPrice(commerce.priceCents, commerce.currency)}</span>
            <span className="text-[11.5px] text-ink-faint">design package</span>
            {commerce.productUrl && (
              <a href={commerce.productUrl} target="_blank" rel="noreferrer" title="Product page on Creem" className="ml-auto rounded p-1 text-ink-faint outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60">
                <ExternalLink size={12} />
              </a>
            )}
          </div>
          <input
            type="email"
            placeholder="Buyer email (optional)"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-label="Buyer email"
            className="h-8 w-full rounded-md border border-line-strong bg-panel-2 px-2.5 text-[12.5px] text-ink placeholder:text-ink-faint outline-none focus-visible:border-accent/60"
          />
          <Button variant="secondary" size="md" className="w-full" onClick={buy} disabled={busy !== null}>
            {busy === "buy" ? <Spinner size={13} /> : <CreditCard size={14} />}
            Buy
          </Button>
          {orders.length > 0 && (
            <ul className="space-y-1 text-[11.5px]">
              {orders.slice(-3).map((o) => (
                <li key={o.checkoutId} className="flex items-center gap-1.5 text-ok" title={fmtDateTime(o.at)}>
                  <BadgeCheck size={12} /> Paid · <span className="truncate font-mono text-[10.5px]">{o.orderId || o.checkoutId}</span>
                </li>
              ))}
              {orders.length > 3 && <li className="text-ink-faint">+{orders.length - 3} more</li>}
            </ul>
          )}
        </div>
      ) : null}
      <form onSubmit={list} className={commerce ? "mt-3 flex items-center gap-1.5" : "flex items-center gap-1.5"}>
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Price ({commerce?.currency ?? "USD"})</span>
          <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[12px] text-ink-faint">$</span>
          <input
            type="number"
            min={1}
            max={10000}
            step={0.01}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            disabled={!finished || busy !== null}
            className="h-8 w-full rounded-md border border-line-strong bg-panel-2 pr-2 pl-5 text-[12.5px] text-ink tabular-nums outline-none focus-visible:border-accent/60"
          />
        </label>
        <Button type="submit" size="md" className="h-8" disabled={!finished || !priceValid || busy !== null || commerce?.priceCents === priceCents}>
          {busy === "list" ? <Spinner size={12} /> : <Store size={12} />}
          {commerce ? "Update" : "List"}
        </Button>
      </form>
      {!finished && <p className="mt-2 text-[11.5px] text-ink-faint">Available when the run finishes.</p>}
      {error && (
        <div role="alert" className="mt-2 flex items-start gap-1.5 text-[12px] text-bad">
          <TriangleExclamationPoint size={12} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}
    </InspectorSection>
  );
}
