import { NavLink, Link, useLocation } from "react-router-dom";
import { Database, HardDrive, Unplug } from "lucide-react";
import { cn } from "../lib/format";
import { useHealth } from "../lib/hooks";
import { Logo } from "./ui";

function NavItem({ to, children, matchPrefix }: { to: string; children: React.ReactNode; matchPrefix?: string }) {
  const { pathname } = useLocation();
  const extraActive = matchPrefix ? pathname.startsWith(matchPrefix) : false;
  return (
    <NavLink
      to={to}
      end={to === "/"}
      className={({ isActive }) =>
        cn(
          "relative flex h-11 shrink-0 items-center px-2.5 text-[12.5px] whitespace-nowrap sm:px-3 outline-none transition-colors focus-visible:text-ink focus-visible:underline",
          isActive || extraActive ? "text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-[2px] after:rounded-full after:bg-accent" : "text-ink-dim hover:text-ink",
        )
      }
    >
      {children}
    </NavLink>
  );
}

function StorageBadge() {
  const { health, error, loading } = useHealth();
  if (loading && !health) {
    return <span className="h-5 w-24 animate-pulse rounded-full bg-panel-3" aria-hidden />;
  }
  if (error && !health) {
    return (
      <span title={error} className="inline-flex h-5 items-center gap-1.5 rounded-full border border-bad/40 bg-bad/10 px-2 text-[11px] text-bad">
        <Unplug size={11} /> Server offline
      </span>
    );
  }
  if (!health) return null;
  const mongo = health.storage === "mongodb";
  return (
    <span
      title={mongo ? "Projects are persisted in MongoDB" : `Projects are saved to a local JSON store${health.mongoError ? ` — MongoDB unavailable: ${health.mongoError}` : ""}`}
      className={cn(
        "inline-flex h-5 cursor-default items-center gap-1.5 rounded-full border px-2 text-[11px]",
        mongo ? "border-ok/35 bg-ok/10 text-ok" : "border-warn/35 bg-warn/10 text-warn",
      )}
    >
      {mongo ? <Database size={11} /> : <HardDrive size={11} />}
      {mongo ? "MongoDB" : "Local store"}
    </span>
  );
}

/** The services this deployment runs on, each with its live state. Model ids live in the tooltip, not the bar. */
function StackInfo() {
  const { health } = useHealth();
  if (!health) return null;
  const models = health.models?.fast && health.models.fast !== health.models.heavy ? `${health.models.heavy} + ${health.models.fast}` : health.models?.heavy;
  const items = [
    {
      name: health.provider === "verda" ? "Verda" : "Claude",
      on: health.anthropic,
      title: health.anthropic ? `Agents run on ${health.provider === "verda" ? "Verda Inference" : "the Claude API"}: ${models}` : "LLM API key missing on the server",
    },
    { name: "Keenable", on: true, title: `Live web research for sourcing (Keenable${health.search === "public" ? ", keyless" : ""})` },
    { name: "Boat", on: health.sandbox === "boat", title: health.sandbox === "boat" ? "CAD is compiled to STEP/STL/GLB in Boat sandboxes" : "Boat sandboxes off (BOAT_API_KEY not set)" },
    {
      name: "Creem",
      on: !!health.payments,
      title: health.payments ? `Design packages are sold through Creem (${health.payments} mode)` : "Payments off (CREEM_API_KEY not set)",
    },
  ];
  return (
    <ul className="hidden items-center gap-3 md:flex" aria-label="Services">
      {items.map((s) => (
        <li key={s.name} title={s.title} className={cn("inline-flex cursor-default items-center gap-1.5 text-[11.5px]", s.on ? "text-ink-dim" : "text-ink-faint line-through decoration-ink-faint/60")}>
          <span className={cn("h-1.5 w-1.5 rounded-full", s.on ? "bg-ok" : "bg-ink-faint")} aria-hidden />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

export function TopNav() {
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
      <Link to="/" className="flex shrink-0 items-center gap-2 rounded outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:mr-3" aria-label="Protoforge home">
        <Logo size={20} />
        <span className="hidden text-[13.5px] font-semibold tracking-tight text-ink sm:inline">Protoforge</span>
      </Link>
      <nav className="flex min-w-0 items-center overflow-x-auto" aria-label="Primary">
        <NavItem to="/" matchPrefix="/p/">
          Studio
        </NavItem>
        <NavItem to="/landscape">Landscape</NavItem>
        <NavItem to="/library">
          <span className="sm:hidden">Library</span>
          <span className="hidden sm:inline">Component library</span>
        </NavItem>
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-4">
        <StackInfo />
        <span className="hidden sm:contents">
          <StorageBadge />
        </span>
      </div>
    </header>
  );
}
