import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "../../lib/format";

/** One titled block of the overview's right-hand inspector. */
export function InspectorSection({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("border-b border-line px-4 py-4", className)}>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-medium text-ink-dim">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A collapsed block of long-form detail: the summary row stays one line, the body opens on demand. */
export function Disclosure({ title, count, children, defaultOpen }: { title: string; count?: number; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="group border-b border-line last:border-0" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-[12.5px] text-ink outline-none hover:bg-panel-2 focus-visible:bg-panel-2">
        <ChevronRight size={13} className="shrink-0 text-ink-faint transition-transform group-open:rotate-90" />
        {title}
        {count !== undefined && <span className="ml-auto text-[11.5px] text-ink-faint tabular-nums">{count}</span>}
      </summary>
      <div className="px-4 pt-0.5 pb-3.5">{children}</div>
    </details>
  );
}
