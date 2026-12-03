import { useEffect, useState } from "react";
import { CircleCheck, Download, RefreshCw, TriangleExclamationPoint } from "lucide-react";
import type { Fabrication, FabricationFileKind, Project } from "@protoforge/shared";
import { fabricate, getProject, projectFileUrl } from "../../api";
import { Button, Spinner } from "../../components/ui";
import { fmtDuration, fmtNum } from "../../lib/format";
import { useHealth } from "../../lib/hooks";
import { InspectorSection } from "./Inspector";

const FILE_LABELS: Record<FabricationFileKind, string> = {
  step: "STEP",
  "stl-zip": "STL",
  glb: "GLB",
  report: "Report",
};

const FILE_HINTS: Record<FabricationFileKind, string> = {
  step: "STEP assembly for CAD/CAM",
  "stl-zip": "One STL per part (zip)",
  glb: "GLB model",
  report: "Geometry report (JSON)",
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
  const canBuild = !!health?.sandbox && finished && hasCad;

  return (
    <InspectorSection
      title="Files"
      aside={
        canBuild ? (
          <button
            type="button"
            onClick={build}
            disabled={busy || active}
            title={fab ? "Rebuild the solids in a Boat sandbox" : "Build STEP/STL/GLB in a Boat sandbox"}
            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11.5px] text-ink-faint outline-none hover:bg-panel-3 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
          >
            {busy || active ? <Spinner size={11} /> : <RefreshCw size={11} />}
            {fab ? "Rebuild" : "Build"}
          </button>
        ) : undefined
      }
    >
      {!fab && <p className="text-[12px] text-ink-faint">{finished ? "Not built yet." : "Builds when the CAD is ready."}</p>}

      {fab && active && (
        <div className="flex items-center gap-2 text-[12.5px] text-ink-dim">
          <Spinner size={13} />
          {fab.status === "queued" ? "Starting sandbox…" : `Building ${fmtNum(project.cad?.parts.length)} solids…`}
        </div>
      )}

      {fab?.status === "error" && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-bad/40 bg-bad/10 px-2.5 py-2 text-[12px] text-bad">
          <TriangleExclamationPoint size={13} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">Build failed: {fab.error}</span>
        </div>
      )}

      {fab?.status === "done" && r && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-1.5">
            {fab.files.map((f) => (
              <a
                key={f.name}
                href={projectFileUrl(project.id, f.name)}
                title={FILE_HINTS[f.kind]}
                className={
                  f.kind === "step"
                    ? "col-span-2 inline-flex h-9 items-center justify-center gap-2 rounded-md bg-accent px-3 text-[12.5px] font-medium text-white outline-none hover:bg-accent-2 focus-visible:ring-2 focus-visible:ring-accent/60"
                    : "inline-flex h-8 items-center justify-between gap-2 rounded-md border border-line-strong px-2.5 text-[12px] text-ink outline-none hover:bg-panel-3 focus-visible:ring-2 focus-visible:ring-accent/60"
                }
              >
                <span className="inline-flex items-center gap-1.5">
                  <Download size={12} />
                  {f.kind === "step" ? "Download STEP" : FILE_LABELS[f.kind]}
                </span>
                <span className={f.kind === "step" ? "text-[11px] text-white/70 tabular-nums" : "text-[10.5px] text-ink-faint tabular-nums"}>{fmtBytes(f.size)}</span>
              </a>
            ))}
          </div>

          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
            <dt className="text-ink-faint">Solids</dt>
            <dd className="text-right text-ink tabular-nums">
              {r.invalid || r.failed ? (
                <span className="text-warn">
                  {fmtNum(r.parts - r.failed - r.invalid)}/{fmtNum(r.parts)} valid
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <CircleCheck size={11} className="text-ok" />
                  {fmtNum(r.parts)}/{fmtNum(r.parts)} valid
                </span>
              )}
            </dd>
            <dt className="text-ink-faint">Build</dt>
            <dd className="text-right text-ink tabular-nums">{fmtDuration(fab.timings.totalMs)} on Boat</dd>
          </dl>

          {unexpected.length > 0 ? (
            <details className="group rounded-md border border-line">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-1.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
                <span className="inline-flex items-center gap-1.5 text-warn">
                  <TriangleExclamationPoint size={12} />
                  {fmtNum(r.unexpectedCount)} overlaps
                </span>
                <span className="text-[11px] text-ink-faint group-open:hidden">Show</span>
              </summary>
              <ul className="max-h-48 space-y-1 overflow-y-auto border-t border-line px-2.5 py-2 text-[11.5px] text-ink-dim">
                {unexpected.slice(0, 40).map((i) => (
                  <li key={`${i.a}-${i.b}`} className="flex min-w-0 items-baseline gap-2">
                    <span className="min-w-0 truncate" title={`${partName(i.a)} ↔ ${partName(i.b)}`}>
                      {partName(i.a)} ↔ {partName(i.b)}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-[10.5px] text-ink-faint">{fmtNum(i.volume, 0)} mm³</span>
                  </li>
                ))}
                {r.unexpectedCount > 40 && <li className="text-ink-faint">+{fmtNum(r.unexpectedCount - 40)} more in the report</li>}
              </ul>
            </details>
          ) : (
            <div className="inline-flex items-center gap-1.5 text-[12px] text-ok">
              <CircleCheck size={12} /> No overlaps
            </div>
          )}

          {r.errors.length > 0 && <div className="text-[11.5px] text-ink-faint">Skipped: {r.errors.map((e) => partName(e.id)).join(", ")}</div>}
        </div>
      )}
      {error && (
        <div role="alert" className="mt-2 text-[12px] text-bad">
          {error}
        </div>
      )}
      {!fab && canBuild && (
        <Button variant="secondary" className="mt-2 w-full" onClick={build} disabled={busy}>
          {busy ? <Spinner size={12} /> : <Download size={12} />} Build STEP / STL
        </Button>
      )}
    </InspectorSection>
  );
}
