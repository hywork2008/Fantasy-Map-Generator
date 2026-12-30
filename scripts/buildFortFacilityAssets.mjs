#!/usr/bin/env node
/**
 * Build the fort's parts (docs/plan/ce-meshless-fort-interior-facilities.md §4, §7).
 *
 * Stage 1 (Blender): assets-src/fort-facilities/build.py writes an uncompressed .glb and a .json per part, and the
 * roof and plaster PNGs, into temp/fort-facilities/raw/. Skipped with --skip-blender.
 * Stage 2 (this script): compresses the geometry with meshopt and the maps to KTX2, into public/models/fort-facilities/,
 * and writes src/buildings/fortresses/fortFacilityManifest.json. Masonry and timber are the town walls' own maps.
 *
 * Usage: node scripts/buildFortFacilityAssets.mjs [--skip-blender] [--part <id>] [--skip-textures]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compressModel, createModelIo, encodeMap, ktxBinary, MAP_ENCODINGS, runBlender, sha256 } from "./lib/blenderAssets.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "temp/fort-facilities/raw");
const OUT = path.join(ROOT, "public/models/fort-facilities");
const MANIFEST = path.join(ROOT, "src/buildings/fortresses/fortFacilityManifest.json");
const MATERIALS = { "roof-tile": 1, "roof-slate": 1, "lime-plaster": 1, thatch: 1, kawara: 1, shikkui: 1, ishigaki: 1 };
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

const io = await createModelIo();
const finished = [];
for (const name of fs.readdirSync(RAW).filter(name => name.endsWith(".json"))) {
  const info = JSON.parse(fs.readFileSync(path.join(RAW, name), "utf8"));
  if (parts.length && !parts.includes(info.id)) continue;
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
for (const part of finished)
  console.log(`${part.id}: ${(part.bytes / 1024).toFixed(0)} KiB, ${part.lods.map(lod => lod.triangles).join(" / ")}`);
