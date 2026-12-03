/**
 * Write the CadQuery build input (server/cad/build.py's model.json) of a stored project, for local testing:
 *   npx tsx --env-file=.env src/scripts/dump-fab-input.ts <projectId> <out.json>
 */
import fs from "node:fs";
import { fabricationInput } from "../fabricate";
import { initStore } from "../store";

const [id, out] = process.argv.slice(2);
if (!id || !out) {
  console.error("usage: dump-fab-input.ts <projectId> <out.json>");
  process.exit(2);
}
const { store } = await initStore();
const p = await store.get(id);
if (!p?.cad) {
  console.error(`project ${id} not found or has no CAD`);
  process.exit(1);
}
fs.writeFileSync(out, JSON.stringify(fabricationInput(p.cad)));
console.log(`${p.cad.parts.length} parts -> ${out}`);
await store.close();
