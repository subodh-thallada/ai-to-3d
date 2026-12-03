import { useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Boxes } from "lucide-react";
import type { Commerce, Project } from "@protoforge/shared";
import type { CadViewerApi } from "../../cad/CadViewer";
import { projectFileUrl } from "../../api";
import { CadViewer, GlbViewer } from "../../components/lazy3d";
import { cn, fmtDims, fmtMass, fmtNum, fmtUsd, fmtVec } from "../../lib/format";
import { headlineMetrics, scoreColor } from "../../lib/metrics";
import { FabricationPanel } from "./FabricationPanel";
import { Disclosure, InspectorSection } from "./Inspector";
import { SellPanel } from "./SellPanel";

/** "acousticOutput" / "battery_life" → "Acoustic output" / "Battery life" */
function humanizeKey(k: string): string {
  const words = k
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const TOOL = "h-7 rounded px-2.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/60";

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2 text-[12.5px] leading-snug text-ink-dim">
          <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ink-faint" aria-hidden />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

export function OverviewTab({
  project,
  onOpenTab,
  onCommerce,
  onProject,
}: {
  project: Project;
  onOpenTab: (tab: string) => void;
  onCommerce: (c: Commerce) => void;
  onProject: (p: Project) => void;
}) {
  const b = project.brief!;
  const m = headlineMetrics(project);
  const perf = Object.entries(b.requirements?.performance ?? {});
  const functional = b.requirements?.functional ?? [];
  const constraints = b.requirements?.constraints ?? [];
  const hasCad = !!project.cad && project.cad.parts.length > 0;
  const glb = project.fabrication?.status === "done" ? project.fabrication.files.find((f) => f.kind === "glb") : undefined;
  const [view, setView] = useState<"design" | "brep">("design");
  const showBrep = view === "brep" && !!glb;
  const viewer = useRef<CadViewerApi | null>(null);
  const [exploded, setExploded] = useState(false);
  const [edges, setEdges] = useState(true);
  const fails = project.review?.checks.filter((c) => c.status === "fail").length;

  const stats: { label: string; value: ReactNode; title?: string }[] = [
    { label: "Parts", value: m.parts !== undefined ? fmtNum(m.parts) : "—" },
    { label: "BOM cost", value: fmtUsd(m.costUsd), title: project.bom ? `${project.bom.length} BOM lines` : undefined },
    { label: "Mass", value: fmtMass(m.massG) },
    {
      label: "Review",
      value: (
        <span style={{ color: scoreColor(m.score) }}>
          {m.score !== undefined ? Math.round(m.score) : "—"}
          <span className="text-[13px] text-ink-faint">/100</span>
        </span>
      ),
      title: fails !== undefined ? `${fails} failing checks` : undefined,
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      {/* Studio viewer */}
      <div className="relative h-[52vh] min-h-[320px] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1">
        {hasCad ? (
          <>
            {showBrep ? (
              <GlbViewer url={projectFileUrl(project.id, glb.name, true)} autoRotate className="h-full w-full" />
            ) : (
              <CadViewer model={project.cad!} apiRef={viewer} explode={exploded ? 0.6 : 0} showEdges={edges} autoRotate={!exploded} className="h-full w-full" />
            )}
            {glb && (
              <div className="absolute top-3 left-3 inline-flex rounded-md border border-white/10 bg-black/40 p-0.5 text-[12px] backdrop-blur-md" role="group" aria-label="Model source">
                {(["design", "brep"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setView(v)}
                    aria-pressed={view === v}
                    title={v === "brep" ? "Solids built with CadQuery in a Boat sandbox" : "The design model"}
                    className={cn(
                      "h-7 rounded px-2.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                      view === v ? "bg-white/12 text-ink" : "text-ink-dim hover:text-ink",
                    )}
                  >
                    {v === "brep" ? "Solid" : "Design"}
                  </button>
                ))}
              </div>
            )}
            {!showBrep && (
              <div className="absolute top-3 right-3 inline-flex rounded-md border border-white/10 bg-black/40 p-0.5 text-[12px] backdrop-blur-md" role="toolbar" aria-label="View">
                <button type="button" onClick={() => viewer.current?.fit()} title="Frame the whole model" className={cn(TOOL, "text-ink-dim hover:text-ink")}>
                  Fit
                </button>
                <button type="button" onClick={() => setExploded((x) => !x)} aria-pressed={exploded} title="Exploded view" className={cn(TOOL, exploded ? "bg-white/12 text-ink" : "text-ink-dim hover:text-ink")}>
                  Explode
                </button>
                <button type="button" onClick={() => setEdges((x) => !x)} aria-pressed={edges} title="Feature edges" className={cn(TOOL, edges ? "bg-white/12 text-ink" : "text-ink-dim hover:text-ink")}>
                  Edges
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => onOpenTab("cad")}
              className="absolute right-3 bottom-3 inline-flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-black/40 px-3 text-[12px] text-ink backdrop-blur-md outline-none hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              Open workspace <ArrowUpRight size={13} />
            </button>
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-[12.5px] text-ink-faint">
            <Boxes size={26} />
            <span>The model appears when the CAD agents finish</span>
          </div>
        )}
      </div>

      {/* Inspector */}
      <aside className="shrink-0 border-t border-line bg-panel lg:min-h-0 lg:w-[300px] lg:overflow-y-auto lg:border-t-0 lg:border-l" aria-label="Project details">
        <InspectorSection title="Summary">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            {stats.map((s) => (
              <div key={s.label} title={s.title}>
                <dt className="text-[11.5px] text-ink-faint">{s.label}</dt>
                <dd className="mt-0.5 text-[17px] font-medium tracking-tight text-ink tabular-nums">{s.value}</dd>
              </div>
            ))}
          </dl>
        </InspectorSection>

        <FabricationPanel project={project} onProject={onProject} />
        <SellPanel project={project} onCommerce={onCommerce} />

        <div>
          {b.description && (
            <Disclosure title="Description">
              <p className="text-[12.5px] leading-relaxed text-ink-dim">{b.description}</p>
            </Disclosure>
          )}
          {functional.length > 0 && (
            <Disclosure title="Requirements" count={functional.length}>
              <Bullets items={functional} />
            </Disclosure>
          )}
          {perf.length > 0 && (
            <Disclosure title="Performance specs" count={perf.length}>
              <dl className="space-y-2">
                {perf.map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[11.5px] text-ink-faint">{humanizeKey(k)}</dt>
                    <dd className="text-[12.5px] leading-snug text-ink">{String(v)}</dd>
                  </div>
                ))}
              </dl>
            </Disclosure>
          )}
          {constraints.length > 0 && (
            <Disclosure title="Constraints" count={constraints.length}>
              <Bullets items={constraints} />
            </Disclosure>
          )}
          {b.subsystems?.length > 0 && (
            <Disclosure title="Subsystems" count={b.subsystems.length}>
              <ul className="space-y-2.5">
                {b.subsystems.map((s) => {
                  const partCount = project.cad?.parts.filter((p) => p.subsystem === s.name).length ?? 0;
                  return (
                    <li key={s.id}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[12.5px] font-medium text-ink">{s.name}</span>
                        {partCount > 0 && <span className="text-[11.5px] text-ink-faint tabular-nums">{partCount} parts</span>}
                      </div>
                      <div className="font-mono text-[10.5px] text-ink-faint">
                        {fmtDims(s.envelope?.size)} @ {fmtVec(s.envelope?.center)}
                      </div>
                      {s.description && <p className="mt-0.5 text-[12px] leading-snug text-ink-dim">{s.description}</p>}
                    </li>
                  );
                })}
              </ul>
            </Disclosure>
          )}
          {b.keyComponents?.length > 0 && (
            <Disclosure title="Key components" count={b.keyComponents.length}>
              <ul className="space-y-1.5">
                {b.keyComponents.map((k, i) => (
                  <li key={i} className="flex items-baseline gap-2 text-[12.5px]">
                    <span className="min-w-0 flex-1 truncate text-ink" title={k.role}>
                      {k.name}
                    </span>
                    {k.partNumber && <span className="max-w-[45%] truncate font-mono text-[10.5px] text-ink-faint">{k.partNumber}</span>}
                    <span className="shrink-0 text-[11.5px] text-ink-faint tabular-nums">×{fmtNum(k.qty)}</span>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
          {b.risks?.length > 0 && (
            <Disclosure title="Risks" count={b.risks.length}>
              <Bullets items={b.risks} />
            </Disclosure>
          )}
          {(b.coordinateNotes || b.envelope) && (
            <Disclosure title="Coordinates">
              {b.envelope && <div className="mb-1.5 font-mono text-[11px] text-ink-dim">Envelope {fmtDims(b.envelope)}</div>}
              {b.coordinateNotes && <p className="text-[12px] leading-relaxed text-ink-dim">{b.coordinateNotes}</p>}
            </Disclosure>
          )}
        </div>
      </aside>
    </div>
  );
}
