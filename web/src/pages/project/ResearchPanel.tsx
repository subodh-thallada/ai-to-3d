import { useState, type FormEvent } from "react";
import { ExternalLink, Globe, Search } from "lucide-react";
import type { WebResearch, WebResult } from "@protoforge/shared";
import { searchWeb } from "../../api";
import { Button, Card, SectionTitle, Spinner } from "../../components/ui";

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function ResultRow({ r }: { r: WebResult }) {
  return (
    <li className="min-w-0">
      <a href={r.url} target="_blank" rel="noreferrer" className="group block rounded px-1 py-1 outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-accent/60">
        <div className="flex items-center gap-1.5 text-[12px] text-ink group-hover:underline">
          <span className="truncate">{r.title}</span>
          <ExternalLink size={10} className="shrink-0 text-ink-faint" />
        </div>
        <div className="font-mono text-[10.5px] text-ink-faint">{host(r.url)}</div>
        {r.snippet && <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-ink-dim">{r.snippet}</p>}
      </a>
    </li>
  );
}

/** Live web research (Keenable) the sourcing agent used, plus an ad-hoc search box. */
export function ResearchPanel({ research }: { research?: WebResearch[] }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ query: string; results: WebResult[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const query = q.trim();
    if (!query || busy) return;
    setBusy(true);
    setError(null);
    try {
      setFound(await searchWeb(query));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <SectionTitle right={<span className="font-mono text-[10.5px] text-ink-faint">powered by Keenable</span>}>Web research</SectionTitle>
      <Card className="p-3">
        <form onSubmit={submit} className="flex gap-2">
          <div className="relative flex-1">
            <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-faint" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search the web for a part, price or alternative…"
              aria-label="Web search"
              className="h-8 w-full rounded-md border border-line-strong bg-panel-2 pr-2 pl-8 text-[12.5px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            />
          </div>
          <Button type="submit" disabled={busy || !q.trim()}>
            {busy ? <Spinner size={12} /> : <Globe size={12} />}
            Search
          </Button>
        </form>
        {error && <p className="mt-2 text-[12px] text-bad">{error}</p>}
        {found && (
          <div className="mt-3">
            <div className="mb-1 text-[11px] text-ink-faint">
              {found.results.length} results for “{found.query}”
            </div>
            <ul className="grid grid-cols-1 gap-1 lg:grid-cols-2">
              {found.results.map((r) => (
                <ResultRow key={r.url} r={r} />
              ))}
            </ul>
          </div>
        )}
        {research && research.length > 0 && (
          <div className="mt-4 border-t border-line pt-3">
            <div className="mb-2 text-[11px] text-ink-faint">Searches the sourcing agent used to ground prices and suppliers</div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
              {research.map((r) => (
                <div key={r.query} className="min-w-0 rounded-md border border-line bg-panel p-2">
                  <div className="truncate text-[12px] font-semibold text-ink" title={r.query}>
                    {r.topic === "market" ? "Comparable products" : r.topic}
                  </div>
                  <ul className="mt-1">
                    {r.results.slice(0, 3).map((x) => (
                      <ResultRow key={x.url} r={x} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
