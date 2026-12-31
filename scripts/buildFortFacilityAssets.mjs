#!/usr/bin/env node
/**
 * Build the fort's parts (docs/plan/ce-meshless-fort-interior-facilities.md §4, §7).
 *
 * Stage 1 (Blender): assets-src/fort-facilities/build.py writes an uncompressed .glb and a .json per part, and the
 * roof and plaster PNGs, into temp/fort-facilities/raw/. Skipped with --skip-blender.
 * Stage 2 (this script): compresses the geometry with meshopt and the maps to KTX2, into public/models/fort-facilities/,
 * and writes src/buildings/fortresses/fortFacilityManifest.json, and the show castles' ground plans beside it. Masonry and timber are the town walls' own maps.
 *
 * Usage: node scripts/buildFortFacilityAssets.mjs [--skip-blender] [--part <id>] [--skip-textures]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ClipperLib from "clipper-lib";
import { compressModel, createModelIo, encodeMap, ktxBinary, MAP_ENCODINGS, runBlender, sha256 } from "./lib/blenderAssets.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "temp/fort-facilities/raw");
const OUT = path.join(ROOT, "public/models/fort-facilities");
const MANIFEST = path.join(ROOT, "src/buildings/fortresses/fortFacilityManifest.json");
const PLANS = path.join(ROOT, "src/buildings/fortresses/showCastlePlans.json");
const MATERIALS = { "roof-tile": 1, "roof-slate": 1, "lime-plaster": 1, thatch: 1, kawara: 1, shikkui: 1, ishigaki: 1, limestone: 1 };
const TILE_METERS = 2;
const args = process.argv.slice(2);
const parts = args.flatMap((arg, i) => (arg === "--part" ? [args[i + 1]] : []));

if (!args.includes("--skip-blender"))
  runBlender(path.join(ROOT, "assets-src/fort-facilities/build.py"), [
    "--out",
    RAW,
    ...parts.flatMap(part => ["--part", part])
  ]);
const previous = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : {};
fs.mkdirSync(path.join(OUT, "textures"), { recursive: true });

const materials = { ...previous.materials };
const work = fs.mkdtempSync(path.join(os.tmpdir(), "fort-facilities-"));
const ktx = ktxBinary();
for (const [material, seed] of Object.entries(MATERIALS)) {
  if (args.includes("--skip-textures") && materials[material]) continue;
  const textures = {};
  for (const key of Object.keys(MAP_ENCODINGS)) {
    const file = `textures/${material}-${key}.ktx2`;
    const bytes = encodeMap(ktx, key, path.join(RAW, "textures", `${material}-${key}.png`), work);
    fs.writeFileSync(path.join(OUT, file), bytes);
    textures[key] = { file, bytes: bytes.byteLength, sha256: sha256(bytes) };
  }
  materials[material] = { tileMeters: TILE_METERS, seed, textures };
}
fs.rmSync(work, { recursive: true, force: true });

/** The ground a show castle covers: the union of its walls' outlines, (x, z) metres, with its courts as holes. */
function outlineOf(plan) {
  const SCALE = 1000,
    toPath = ring => {
      const path = ring.map(([x, z]) => ({ X: Math.round(x * SCALE), Y: Math.round(z * SCALE) }));
      return ClipperLib.Clipper.Orientation(path) ? path : path.reverse();
    },
    toRing = path => path.map(p => [Math.round((p.X / SCALE) * 100) / 100, Math.round((p.Y / SCALE) * 100) / 100]);
  // Walls that all but touch close up, and the hairline courts between them go.
  const offset = (paths, meters) => {
    const worker = new ClipperLib.ClipperOffset(2, 0.05 * SCALE),
      out = new ClipperLib.Paths();
    worker.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
    worker.Execute(out, meters * SCALE);
    return out;
  };
  const clipper = new ClipperLib.Clipper(),
    union = new ClipperLib.Paths(),
    fill = ClipperLib.PolyFillType.pftNonZero;
  clipper.AddPaths(plan.map(wall => toPath(wall.ring)), ClipperLib.PolyType.ptSubject, true);
  clipper.Execute(ClipperLib.ClipType.ctUnion, union, fill, fill);
  const again = new ClipperLib.Clipper(),
    tree = new ClipperLib.PolyTree();
  again.AddPaths(ClipperLib.Clipper.CleanPolygons(offset(offset(union, 0.3), -0.3), 0.05 * SCALE), ClipperLib.PolyType.ptSubject, true);
  again.Execute(ClipperLib.ClipType.ctUnion, tree, fill, fill);
  return ClipperLib.JS.PolyTreeToExPolygons(tree).map(({ outer, holes }) => ({
    outer: toRing(outer),
    holes: (holes ?? []).filter(hole => Math.abs(ClipperLib.Clipper.Area(hole)) > 10 * SCALE * SCALE).map(toRing)
  }));
}

const plans = fs.existsSync(PLANS) ? JSON.parse(fs.readFileSync(PLANS, "utf8")) : {};
const io = await createModelIo();
const finished = [];
for (const name of fs.readdirSync(RAW).filter(name => name.endsWith(".json"))) {
  const { plan, ...info } = JSON.parse(fs.readFileSync(path.join(RAW, name), "utf8"));
  if (parts.length && !parts.includes(info.id)) continue;
  if (plan) plans[info.id] = outlineOf(plan);
  const bytes = await compressModel(io, path.join(RAW, info.file));
  fs.writeFileSync(path.join(OUT, info.file), bytes);
  finished.push({ ...info, bytes: bytes.byteLength, sha256: sha256(bytes) });
}
const merged = [...(previous.parts ?? []).filter(part => !finished.some(item => item.id === part.id)), ...finished].sort(
  (a, b) => a.id.localeCompare(b.id)
);
const manifest = {
  version: 1,
  ktx: execFileSync(ktx, ["--version"]).toString().trim(),
  materials,
  parts: merged
};
fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
fs.writeFileSync(PLANS, `${JSON.stringify(plans)}\n`);
for (const part of finished)
  console.log(`${part.id}: ${(part.bytes / 1024).toFixed(0)} KiB, ${part.lods.map(lod => lod.triangles).join(" / ")}`);
