/**
 * Run one real Boat fabrication for a stored project without changing it; files go to a local directory:
 *   npx tsx --env-file=.env src/scripts/fab-test.ts <projectId | model.json> <outDir>
 */
import fs from "node:fs";
import type { CadModel } from "@protoforge/shared";
import path from "node:path";
import { runFabrication } from "../fabricate";
import { initStore } from "../store";

const [id, outDir] = process.argv.slice(2);
if (!id || !outDir) {
  console.error("usage: fab-test.ts <projectId> <outDir>");
  process.exit(2);
}
let cad: CadModel | undefined;
if (id.endsWith(".json")) cad = JSON.parse(fs.readFileSync(id, "utf8")) as CadModel;
else {
  const { store } = await initStore();
  cad = (await store.get(id))?.cad;
  await store.close();
}
if (!cad) {
  console.error(`project ${id} not found or has no CAD`);
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
const t0 = Date.now();
const fab = await runFabrication(
  cad,
  {
    log: (level, m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${level}: ${m}`),
    save: () => undefined,
    putFile: async (name, data) => fs.writeFileSync(path.join(outDir, name), data),
    deadline: Date.now() + 15 * 60_000,
  },
  undefined,
  "test",
);
const { report, ...rest } = fab;
console.log(JSON.stringify(rest, null, 1));
if (report) console.log(JSON.stringify({ ...report, interferences: report.interferences.slice(0, 10) }, null, 1));
