import { useEffect, useState } from "react";
import { CircleCheck, Download, Hammer, RefreshCw, Ship, TriangleExclamationPoint } from "lucide-react";
import type { Fabrication, FabricationFileKind, Project } from "@protoforge/shared";
import { fabricate, getProject, projectFileUrl } from "../../api";
import { Badge, Button, Card, Metric, SectionTitle, Spinner } from "../../components/ui";
import { fmtDuration, fmtMass, fmtNum } from "../../lib/format";
import { useHealth } from "../../lib/hooks";

const FILE_LABELS: Record<FabricationFileKind, string> = {
  step: "STEP assembly",
  "stl-zip": "STL per part (zip)",
  glb: "GLB model",
  report: "Geometry report",
};

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const POLL_MS = 4000;

/** Manufacturing files compiled from the CAD model with CadQuery (OpenCascade) inside a Boat sandbox. */
export function FabricationPanel({ project, onProject }: { project: Project; onProject: (p: Project) => void }) {
  const { health } = useHealth();
  const fab: Fabrication | undefined = project.fabrication;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = fab?.status === "queued" || fab?.status === "building";

  // A build can outlive the pipeline (and its live stream): poll until it settles.
  useEffect(() => {
    if (!active || project.status === "running") return;
    const t = setInterval(() => {
      getProject(project.id).then(onProject).catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [active, project.id, project.status, onProject]);

  if (!health?.sandbox && !fab) return null;
  const finished = project.status === "done";
  const hasCad = !!project.cad?.parts.length;

  const build = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const f = await fabricate(project.id);
      onProject({ ...project, fabrication: f, updatedAt: new Date().toISOString() });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const r = fab?.report;
  const unexpected = r?.interferences.filter((i) => !i.joint) ?? [];
  const partName = (id: string) => project.cad?.parts.find((p) => p.id === id)?.name || id;

  return (
    <div>
      <SectionTitle
        right={
          <div className="flex items-center gap-2">
            <Badge tone="cyan" title="Built with CadQuery (OpenCascade) in an isolated Boat sandbox (boat.dev)">
              Boat · CadQuery
            </Badge>
            {health?.sandbox && finished && hasCad && (
              <Button onClick={build} disabled={busy || active}>
                {busy || active ? <Spinner size={12} /> : fab ? <RefreshCw size={12} /> : <Hammer size={12} />}
                {fab ? "Rebuild on Boat" : "Build on Boat"}
              </Button>
            )}
          </div>
        }
      >
        Manufacturing files — built on Boat
      </SectionTitle>
      <Card className="p-4">
        {!fab && (
          <p className="text-[12.5px] text-ink-dim">
            Compile the CAD model into real B-rep solids: a STEP assembly for CAD/CAM, an STL per part for printing, a GLB, plus measured
            volumes, masses and interference checks. {finished ? "" : "Runs automatically when the pipeline finishes the CAD."}
          </p>
        )}

        {fab && active && (
          <div className="flex items-start gap-3">
            <Spinner size={16} />
            <div className="min-w-0 text-[12.5px] text-ink-dim">
              <div className="font-medium text-ink">
                {fab.status === "queued" ? "Starting a Boat sandbox…" : `Building ${fmtNum(project.cad?.parts.length)} parts in sandbox ${fab.sandboxId}`}
              </div>
              <div className="mt-0.5 text-[11.5px] text-ink-faint">
                {fab.installed ? "First build: installing CadQuery in the sandbox (later builds start from a saved snapshot). " : ""}
                {fab.timings.bootMs ? `Sandbox ready in ${fmtDuration(fab.timings.bootMs)}.` : ""}
              </div>
              {fab.logTail && <pre className="mt-2 max-h-28 overflow-auto rounded-md bg-panel-2 p-2 font-mono text-[10.5px] text-ink-faint">{fab.logTail}</pre>}
            </div>
          </div>
        )}

        {fab?.status === "error" && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-[12px] text-bad">
            <TriangleExclamationPoint size={13} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div>Boat build failed: {fab.error}</div>
              {fab.logTail && <pre className="mt-1.5 max-h-28 overflow-auto font-mono text-[10.5px] whitespace-pre-wrap opacity-80">{fab.logTail}</pre>}
            </div>
          </div>
        )}

        {fab?.status === "done" && r && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              <Metric
                label="Solids"
                value={`${fmtNum(r.parts - r.failed)}/${fmtNum(r.parts)}`}
                sub={r.invalid ? `${r.invalid} invalid` : r.envelopes ? `${r.envelopes} bought parts as envelopes` : "all valid"}
              />
              <Metric label="Measured mass" value={fmtMass(r.totalMassG)} sub={`${fmtNum(r.totalVolume / 1000, 1)} cm³ of material`} />
              <Metric
                label="Interferences"
                value={<span className={r.unexpectedCount ? "text-warn" : "text-ok"}>{fmtNum(r.unexpectedCount)}</span>}
                sub={`not mated · ${fmtNum(r.pairsChecked)} pairs checked${r.pairsSkipped ? `, ${fmtNum(r.pairsSkipped)} skipped` : ""}`}
              />
              <Metric
                label="Build time"
                value={fmtDuration(fab.timings.totalMs)}
                sub={fab.snapshot ? `from snapshot ${fab.snapshot}` : fab.installed ? `incl. CadQuery install${fab.timings.installS ? ` (${fab.timings.installS}s)` : ""}` : "Boat sandbox"}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {fab.files.map((f) => (
                <a
                  key={f.name}
                  href={projectFileUrl(project.id, f.name)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong bg-panel-2 px-3 text-[12px] text-ink outline-none hover:bg-panel-3 focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <Download size={12} />
                  {FILE_LABELS[f.kind]}
                  <span className="font-mono text-[10.5px] text-ink-faint">{fmtBytes(f.size)}</span>
                </a>
              ))}
            </div>

            {unexpected.length > 0 ? (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-warn">
                  <TriangleExclamationPoint size={12} /> Overlapping solids
                </div>
                <ul className="grid grid-cols-1 gap-x-6 gap-y-1 text-[11.5px] text-ink-dim md:grid-cols-2">
                  {unexpected.slice(0, 12).map((i) => (
                    <li key={`${i.a}-${i.b}`} className="flex min-w-0 items-baseline gap-1.5">
                      <span className="truncate">
                        {partName(i.a)} ↔ {partName(i.b)}
                      </span>
                      <span className="ml-auto shrink-0 font-mono text-[10.5px] text-ink-faint">{fmtNum(i.volume, 1)} mm³</span>
                    </li>
                  ))}
                </ul>
                {r.unexpectedCount > 12 && <div className="mt-1 text-[11px] text-ink-faint">+{r.unexpectedCount - 12} more in the geometry report</div>}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[12px] text-ok">
                <CircleCheck size={12} /> No unexpected overlaps between solids.
              </div>
            )}

            {r.errors.length > 0 && (
              <div className="text-[11.5px] text-ink-faint">
                Could not build: {r.errors.map((e) => `${partName(e.id)} (${e.error})`).join("; ")}
              </div>
            )}
          </div>
        )}
        {error && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-[12px] text-bad">
            <TriangleExclamationPoint size={13} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {fab && (
          <div className="mt-3 flex items-center gap-1.5 text-[10.5px] text-ink-faint">
            <Ship size={11} /> Boat sandbox{fab.sandboxId ? ` ${fab.sandboxId}` : ""} · deleted after the build
          </div>
        )}
      </Card>
    </div>
  );
}
