#!/usr/bin/env node
/**
 * Build the buildings of a Japanese town (docs/plan/ce-japanese-town-models.md).
 *
 * Stage 1 (Blender): assets-src/japanese-town/build.py writes an uncompressed .glb and a .json per part, and the maps of
 * the boarded roofs and earthen walls, into temp/japanese-town/raw/. Skipped with --skip-blender.
 * Stage 2 (this script): compresses the geometry with meshopt and the maps to KTX2, into public/models/japanese-town/,
 * and writes src/buildings/japanese/japaneseTownManifest.json. The other maps are the castles' and the town walls'.
 *
 * Usage: node scripts/buildJapaneseTownAssets.mjs [--skip-blender] [--part <id>] [--skip-textures]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compressModel, createModelIo, encodeMap, ktxBinary, MAP_ENCODINGS, runBlender, sha256 } from "./lib/blenderAssets.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "temp/japanese-town/raw");
const OUT = path.join(ROOT, "public/models/japanese-town");
const MANIFEST = path.join(ROOT, "src/buildings/japanese/japaneseTownManifest.json");
const MATERIALS = ["itabuki", "itakabe", "tsuchikabe", "hiwada", "ikegaki"];
const TILE_METERS = 2;
const SEED = 1;
const args = process.argv.slice(2);
const parts = args.flatMap((arg, i) => (arg === "--part" ? [args[i + 1]] : []));

if (!args.includes("--skip-blender")) {
  // A part taken out of the catalogue must not linger.
  if (!parts.length && fs.existsSync(RAW))
    for (const name of fs.readdirSync(RAW)) if (/\.(glb|json)$/.test(name)) fs.rmSync(path.join(RAW, name));
  runBlender(path.join(ROOT, "assets-src/japanese-town/build.py"), ["--out", RAW, ...parts.flatMap(part => ["--part", part])]);
}
const previous = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : {};
fs.mkdirSync(path.join(OUT, "textures"), { recursive: true });
fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });

const materials = { ...previous.materials };
const work = fs.mkdtempSync(path.join(os.tmpdir(), "japanese-town-"));
const ktx = ktxBinary();
for (const material of MATERIALS) {
  if (args.includes("--skip-textures") && materials[material]) continue;
  const textures = {};
  for (const key of Object.keys(MAP_ENCODINGS)) {
    const file = `textures/${material}-${key}.ktx2`;
    const bytes = encodeMap(ktx, key, path.join(RAW, "textures", `${material}-${key}.png`), work);
    fs.writeFileSync(path.join(OUT, file), bytes);
    textures[key] = { file, bytes: bytes.byteLength, sha256: sha256(bytes) };
  }
  materials[material] = { tileMeters: TILE_METERS, seed: SEED, textures };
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
const kept = parts.length ? (previous.parts ?? []).filter(part => !finished.some(item => item.id === part.id)) : [];
const merged = [...kept, ...finished].sort((a, b) => a.id.localeCompare(b.id));
for (const name of fs.readdirSync(OUT))
  if (name.endsWith(".glb") && !merged.some(part => part.file === name)) fs.rmSync(path.join(OUT, name));
fs.writeFileSync(
  MANIFEST,
  `${JSON.stringify({ version: 1, ktx: execFileSync(ktx, ["--version"]).toString().trim(), materials, parts: merged }, null, 2)}\n`
);
for (const part of finished)
  console.log(`${part.id}: ${(part.bytes / 1024).toFixed(0)} KiB, ${part.lods.map(lod => lod.triangles).join(" / ")}`);
