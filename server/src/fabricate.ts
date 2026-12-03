/**
 * Manufacturing build on Boat: the CAD model is compiled into OpenCascade B-rep solids with CadQuery inside a Boat
 * sandbox (server/cad/build.py), which writes a named STEP assembly, per-part STLs, a GLB and a geometry report
 * (volumes, masses, solid validity, interferences). The files are copied back and stored with the project.
 *
 * Flow: start a sandbox from the saved snapshot BOAT_CAD_SNAPSHOT (CadQuery pre-installed; a fresh sandbox installs
 * it and is saved as that snapshot afterwards) → write model.json + build.py → run the build detached → poll →
 * download the outputs → delete the sandbox. The state lives in Project.fabrication, so a build that outlives one
 * serverless invocation is picked up again by the next request (driveFabrication).
 */
import { type CadModel, type CadPart, type Fabrication, type FabricationFileKind, type FabricationReport } from "@protoforge/shared";
import * as boat from "./boat";
import { BUILD_PY } from "./cadRunner";
import { approxSize } from "./normalize";

export const FAB_SNAPSHOT = process.env.BOAT_CAD_SNAPSHOT || "protoforge-cad";
const SANDBOX_TYPE = (process.env.BOAT_SANDBOX_TYPE as boat.SandboxType | undefined) || "default";
/** Auto-stop for build sandboxes, in case a build is never collected */
const SANDBOX_TTL_S = 1800;
const POLL_MS = 3000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

export const FAB_FILES: { name: string; kind: FabricationFileKind; contentType: string }[] = [
  { name: "model.step", kind: "step", contentType: "model/step" },
  { name: "parts-stl.zip", kind: "stl-zip", contentType: "application/zip" },
  { name: "model.glb", kind: "glb", contentType: "model/gltf-binary" },
  { name: "report.json", kind: "report", contentType: "application/json" },
];

export function fabricationContentType(name: string): string {
  return FAB_FILES.find((f) => f.name === name)?.contentType || "application/octet-stream";
}

/** Round catalog components get a cylinder envelope instead of a box. */
const ROUND_Y = new Set(["bldc_motor", "dc_motor", "battery_cell", "standoff", "propeller", "vibration_motor", "lens", "led", "microphone"]);

/** The model as build.py reads it: catalog components become envelope solids sized from the catalog. */
export function fabricationInput(model: CadModel): CadModel {
  const parts = model.parts.map((p): CadPart => {
    if (p.geometry.type !== "component") return p;
    const g = p.geometry;
    const size = approxSize(g).map((n) => (Number.isFinite(n) && n > 0 ? n : 10));
    // Catalog origin convention: centre of the bottom face, except the wheel (centre) and screw (under-head face)
    let centerY = size[1] / 2;
    if (g.model === "wheel") centerY = 0;
    if (g.model === "screw") {
      const d = typeof g.params?.diameter === "number" ? g.params.diameter : 3;
      const len = typeof g.params?.length === "number" ? g.params.length : 8;
      centerY = (d - len) / 2;
    }
    const round = g.model === "wheel" ? "x" : ROUND_Y.has(g.model) || (g.model === "speaker" && g.params?.variant !== "box") ? "y" : undefined;
    const env = { type: "envelope", size, centerY, model: g.model, ...(round ? { round } : {}) };
    return { ...p, geometry: env as unknown as CadPart["geometry"], cuts: undefined };
  });
  return { units: "mm", parts, joints: model.joints };
}

const RUN_SH = `#!/usr/bin/env bash
# Protoforge CAD build (Boat sandbox). Installs CadQuery once into ~/cad, then builds ~/pf/model.json into ~/pf/out.
set -u
cd "$HOME/pf"
mkdir -p out
PY="$HOME/cad/bin/python"
t0=$(date +%s)
if ! "$PY" -c 'import cadquery, trimesh' >/dev/null 2>&1; then
  echo "[setup] installing CadQuery + trimesh into ~/cad"
  UV="$(command -v uv || true)"
  if [ -z "$UV" ]; then curl -LsSf https://astral.sh/uv/install.sh | sh; UV="$HOME/.local/bin/uv"; fi
  "$UV" venv --allow-existing --python 3.12 "$HOME/cad" || "$UV" venv --allow-existing "$HOME/cad" || exit 90
  "$UV" pip install --python "$PY" cadquery trimesh || exit 91
  if ! "$PY" -c 'import cadquery' 2>out/import_error.txt; then
    echo "[setup] cadquery import failed, adding GL libraries"; cat out/import_error.txt
    sudo apt-get install -y -q libgl1 libglu1-mesa libxrender1 libxcursor1 libxft2 libxinerama1 >/dev/null 2>&1 || true
    "$PY" -c 'import cadquery' || exit 92
  fi
  echo $(( $(date +%s) - t0 )) > out/install_secs
  echo "[setup] done in $(cat out/install_secs)s"
fi
"$PY" build.py model.json out
code=$?
echo $code > out/exit_code
exit $code
`;

export interface FabricationDeps {
  log: (level: "info" | "warn" | "error", message: string) => void;
  /** Persist the current state (called after every change; the caller decides how) */
  save: (f: Fabrication) => Promise<void> | void;
  putFile: (name: string, data: Buffer, contentType: string) => Promise<void>;
  /** Epoch ms: stop driving after this and leave the build running for the next invocation */
  deadline: number;
}

function summarize(raw: Record<string, unknown>): FabricationReport {
  const r = raw as {
    parts?: number;
    failed?: number;
    invalid?: number;
    envelopes?: number;
    totalVolume?: number;
    totalMassG?: number;
    bbox?: FabricationReport["bbox"];
    interferences?: FabricationReport["interferences"];
    interferenceCount?: number;
    unexpectedCount?: number;
    pairsChecked?: number;
    pairsSkipped?: number;
    partsDetail?: { id: string; ok?: boolean; error?: string }[];
  };
  return {
    parts: r.parts ?? 0,
    failed: r.failed ?? 0,
    invalid: r.invalid ?? 0,
    envelopes: r.envelopes ?? 0,
    totalVolume: r.totalVolume ?? 0,
    totalMassG: r.totalMassG ?? 0,
    bbox: r.bbox ?? { min: [0, 0, 0], max: [0, 0, 0] },
    interferences: (r.interferences ?? []).slice(0, 60),
    interferenceCount: r.interferenceCount ?? r.interferences?.length ?? 0,
    unexpectedCount: r.unexpectedCount ?? (r.interferences ?? []).filter((i) => !i.joint).length,
    pairsChecked: r.pairsChecked ?? 0,
    pairsSkipped: r.pairsSkipped ?? 0,
    errors: (r.partsDetail ?? [])
      .filter((p) => p.ok === false && p.error)
      .slice(0, 12)
      .map((p) => ({ id: p.id, error: String(p.error).slice(0, 240) })),
  };
}

const tail = (s: string, lines = 30) => s.split("\n").slice(-lines).join("\n").slice(-4000);

/** Create the sandbox, upload the model and launch the build. Returns the "building" state. */
export async function startFabrication(model: CadModel, deps: FabricationDeps, label?: string): Promise<Fabrication> {
  const t0 = Date.now();
  const fab: Fabrication = { status: "queued", provider: "boat", startedAt: nowIso(), files: [], timings: {}, leaseUntil: new Date(deps.deadline).toISOString() };
  await deps.save(fab);

  const snap = await boat.getSavedSnapshot(FAB_SNAPSHOT).catch(() => null);
  const name = `protoforge-cad${label ? `-${label}` : ""}`;
  let sb: boat.Sandbox;
  if (snap?.status === "ready") {
    try {
      sb = await boat.createSandbox({ from: FAB_SNAPSHOT, type: SANDBOX_TYPE, ttlSeconds: SANDBOX_TTL_S, name });
      fab.snapshot = FAB_SNAPSHOT;
    } catch (err) {
      deps.log("warn", `Boat: starting from snapshot "${FAB_SNAPSHOT}" failed (${(err as Error).message}); using a fresh sandbox`);
      sb = await boat.createSandbox({ type: SANDBOX_TYPE, ttlSeconds: SANDBOX_TTL_S, name });
      fab.installed = true;
    }
  } else {
    deps.log("info", `Boat: no ready snapshot "${FAB_SNAPSHOT}" yet; the sandbox will install CadQuery (first run only)`);
    sb = await boat.createSandbox({ type: SANDBOX_TYPE, ttlSeconds: SANDBOX_TTL_S, name });
    fab.installed = true;
  }
  fab.sandboxId = sb.id;
  await deps.save(fab);
  deps.log("info", `Boat: sandbox ${sb.id} provisioning${fab.snapshot ? ` from snapshot ${fab.snapshot}` : ""}`);
  try {
    await boat.waitReady(sb.id);
    fab.timings.bootMs = Date.now() - t0;
    const input = JSON.stringify(fabricationInput(model));
    await boat.writeFile(sb.id, "pf/model.json", input);
    await boat.writeFile(sb.id, "pf/build.py", BUILD_PY);
    await boat.writeFile(sb.id, "pf/run.sh", RUN_SH);
    fab.processId = await boat.execDetached(sb.id, "bash pf/run.sh");
    fab.status = "building";
    deps.log("info", `Boat: sandbox ready in ${(fab.timings.bootMs / 1000).toFixed(1)}s; building ${model.parts.length} parts (process ${fab.processId})`);
    await deps.save(fab);
    return fab;
  } catch (err) {
    await boat.deleteSandbox(sb.id);
    throw err;
  }
}

/**
 * Poll the build until it exits (then download, store and clean up) or until deps.deadline (then return the
 * "building" state for a later call). Never throws: failures end in status "error".
 */
export async function driveFabrication(fab: Fabrication, deps: FabricationDeps): Promise<Fabrication> {
  if (fab.status !== "building" || !fab.sandboxId || fab.processId === undefined) return fab;
  const sandboxId = fab.sandboxId;
  fab.leaseUntil = new Date(deps.deadline).toISOString();
  await deps.save(fab);
  const buildStart = Date.parse(fab.startedAt) + (fab.timings.bootMs || 0);
  let st: boat.CommandStatus | null = null;
  try {
    for (;;) {
      st = await boat.commandStatus(sandboxId, fab.processId);
      if (st.status !== "running") break;
      if (Date.now() + POLL_MS > deps.deadline) {
        fab.logTail = tail(st.stdout);
        deps.log("info", "Boat: build still running; it will be collected by the next request");
        await deps.save(fab);
        return fab;
      }
      await sleep(POLL_MS);
    }
    fab.timings.buildMs = Date.now() - buildStart;
    fab.logTail = tail(`${st.stdout}${st.stderr ? `\n${st.stderr}` : ""}`);
    if (st.exitCode !== 0) throw new Error(`build exited with code ${st.exitCode ?? "?"} (${st.status})${st.stderr ? `: ${tail(st.stderr, 3)}` : ""}`);

    const c0 = Date.now();
    const report = JSON.parse((await boat.readFile(sandboxId, "pf/out/report.json")).toString("utf8")) as Record<string, unknown>;
    const files: Fabrication["files"] = [];
    for (const f of FAB_FILES) {
      try {
        const data = f.name === "report.json" ? Buffer.from(JSON.stringify(report)) : await boat.readFile(sandboxId, `pf/out/${f.name}`);
        await deps.putFile(f.name, data, f.contentType);
        files.push({ name: f.name, kind: f.kind, size: data.length });
      } catch (err) {
        deps.log("warn", `Boat: could not store ${f.name}: ${(err as Error).message}`);
      }
    }
    if (fab.installed) {
      const secs = await boat.exec(sandboxId, "cat pf/out/install_secs 2>/dev/null || true", { timeoutSeconds: 15 }).catch(() => null);
      const n = Number(secs?.stdout.trim());
      if (Number.isFinite(n) && n > 0) fab.timings.installS = n;
    }
    fab.timings.collectMs = Date.now() - c0;
    fab.files = files;
    fab.report = summarize(report);
    fab.status = "done";
    fab.finishedAt = nowIso();
    fab.timings.totalMs = Date.parse(fab.finishedAt) - Date.parse(fab.startedAt);
    const r = fab.report;
    deps.log(
      "info",
      `Boat: built ${r.parts - r.failed}/${r.parts} solids (${r.invalid} invalid), ${Math.round(r.totalMassG)} g, ${r.unexpectedCount} unexpected interferences (${r.interferenceCount} overlaps in all); ${files.length} files stored`,
    );
  } catch (err) {
    fab.status = "error";
    fab.error = (err as Error).message.slice(0, 500);
    fab.finishedAt = nowIso();
    deps.log("error", `Boat: build failed: ${fab.error}`);
  }
  delete fab.leaseUntil;
  await deps.save(fab);
  await cleanup(fab, deps);
  return fab;
}

/** Delete the sandbox, after saving it as the CadQuery snapshot when it installed CadQuery itself. */
async function cleanup(fab: Fabrication, deps: FabricationDeps): Promise<void> {
  if (!fab.sandboxId) return;
  if (fab.installed && fab.status === "done") {
    try {
      await boat.saveSnapshot(fab.sandboxId, FAB_SNAPSHOT);
      deps.log("info", `Boat: saving sandbox as snapshot "${FAB_SNAPSHOT}" so later builds skip the install`);
      const ready = await boat.waitSnapshot(FAB_SNAPSHOT, Math.max(5_000, Math.min(240_000, deps.deadline - Date.now())));
      if (!ready) {
        deps.log("warn", `Boat: snapshot "${FAB_SNAPSHOT}" not ready yet; sandbox ${fab.sandboxId} is left to auto-stop`);
        return;
      }
    } catch (err) {
      deps.log("warn", `Boat: snapshot save failed: ${(err as Error).message}`);
    }
  }
  await boat.deleteSandbox(fab.sandboxId);
}

/** Start (or continue) a build and drive it until it finishes or the deadline passes. Never throws. */
export async function runFabrication(model: CadModel, deps: FabricationDeps, existing?: Fabrication, label?: string): Promise<Fabrication> {
  let fab = existing;
  if (!fab || fab.status === "done" || fab.status === "error" || (fab.status === "queued" && !fab.processId)) {
    try {
      fab = await startFabrication(model, deps, label);
    } catch (err) {
      const failed: Fabrication = {
        status: "error",
        provider: "boat",
        startedAt: fab?.startedAt && fab.status === "queued" ? fab.startedAt : nowIso(),
        finishedAt: nowIso(),
        files: [],
        timings: {},
        error: (err as Error).message.slice(0, 500),
      };
      deps.log("error", `Boat: could not start the build: ${failed.error}`);
      await deps.save(failed);
      return failed;
    }
  }
  return driveFabrication(fab, deps);
}

/** Text for the reviewer agent. */
export function fabricationForPrompt(f: Fabrication | undefined): string {
  if (!f?.report) return "";
  const r = f.report;
  const lines = [
    `B-rep build (CadQuery/OpenCascade on Boat): ${r.parts - r.failed}/${r.parts} parts built as solids, ${r.invalid} invalid solids, ${r.envelopes} purchased parts as envelopes.`,
    `Measured: total volume ${Math.round(r.totalVolume)} mm³, mass ${Math.round(r.totalMassG)} g (materials × density), overall bbox ${r.bbox.min.map(Math.round).join(",")} → ${r.bbox.max.map(Math.round).join(",")} mm.`,
  ];
  const unjoined = r.interferences.filter((i) => !i.joint);
  if (unjoined.length) lines.push(`${r.unexpectedCount} interferences between parts that are not mated (overlapping solids, mm³, largest first): ${unjoined.slice(0, 15).map((i) => `${i.a}↔${i.b} ${i.volume}`).join("; ")}`);
  else lines.push(`No unexpected interferences among ${r.pairsChecked} checked part pairs.`);
  if (r.errors.length) lines.push(`Parts that failed to build: ${r.errors.map((e) => `${e.id} (${e.error})`).join("; ")}`);
  return lines.join("\n");
}
