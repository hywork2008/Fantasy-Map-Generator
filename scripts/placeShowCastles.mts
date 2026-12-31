/**
 * Puts the show castles of `<id>.parts.json` (`showCastle`) on the reference castles that are already baked, without the
 * survey rasters `bakeCastleReference.mts` reads (docs/plan/ce-meshless-show-castles.md). The traced structures and the
 * walls the parts file no longer has give way; terrain, water and the other houses stay as they were baked.
 *
 *   npx tsx scripts/placeShowCastles.mts [--castle <id>]...
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { removeVectorPath } from "../src/city-editor/generators/vector/editing/paths";
import { assertVectorDocument } from "../src/city-editor/generators/vector/validation/document";
import type { VectorCityDocument } from "../src/city-editor/types/vector/document";
import { detectWallWaterViolations } from "../src/city-simulator/core/ceImportVerify";
import { type CastleParts, layShowCastle } from "./castleReferenceParts.mts";

const DIR = path.resolve(import.meta.dirname, "../src/city-editor/data/references/castles"),
  INDEX = path.join(DIR, "index.json"),
  WALL_WATER_DEPTH_METERS = 2,
  args = process.argv.slice(2),
  only = args.flatMap((arg, i) => (arg === "--castle" ? [args[i + 1]] : [])),
  index = JSON.parse(fs.readFileSync(INDEX, "utf8"));

for (const castle of index.castles) {
  const partsFile = path.join(DIR, `${castle.id}.parts.json`);
  if ((only.length && !only.includes(castle.id)) || !castle.baked || !fs.existsSync(partsFile)) continue;
  const parts = JSON.parse(fs.readFileSync(partsFile, "utf8")) as CastleParts;
  if (!parts.showCastle) continue;
  const file = path.join(DIR, `${castle.id}.json`);
  let doc = JSON.parse(fs.readFileSync(file, "utf8")) as VectorCityDocument;
  const walls = new Set((parts.walls ?? []).map(wall => `wall:${wall.id}`));
  for (const wall of Object.values(doc.paths).filter(p => p.role === "wall" && !walls.has(p.id))) {
    const name = wall.id.slice("wall:".length);
    doc = removeVectorPath(doc, wall.id);
    // Its gates' short roads stood only to pass it.
    for (const id of Object.keys(doc.paths).filter(p => p.startsWith(`road:gate:${name}:`))) doc = removeVectorPath(doc, id);
  }
  doc = structuredClone(doc);
  for (const p of Object.values(doc.placements))
    if (p.id.startsWith("reference:") && !p.id.startsWith("reference:house:")) delete doc.placements[p.id];
  layShowCastle(doc, parts.showCastle);
  doc.revision++;
  assertVectorDocument(doc);
  if (detectWallWaterViolations(doc, WALL_WATER_DEPTH_METERS).length) throw new Error(`${castle.id}: walls over water`);
  const text = `${JSON.stringify(doc)}\n`;
  fs.writeFileSync(file, text);
  const houses = Object.keys(doc.placements).filter(id => id.startsWith("reference:house:")).length;
  castle.baked.parts = {
    ...castle.baked.parts,
    walls: walls.size,
    gates: Object.keys(doc.connections.gates).length,
    structures: 1,
    buildings: houses
  };
  castle.baked.documentBytes = Buffer.byteLength(text);
  castle.baked.documentSha256 = crypto.createHash("sha256").update(text).digest("hex");
  console.log(`${castle.id}: ${houses} houses, ${(Buffer.byteLength(text) / 1e6).toFixed(2)} MB`);
}
fs.writeFileSync(INDEX, `${JSON.stringify(index, null, 2)}\n`);
