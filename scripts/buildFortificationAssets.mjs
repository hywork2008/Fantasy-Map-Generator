#!/usr/bin/env node
/**
 * Build the town wall parts (docs/plan/town-wall-period-variants.md §5.4).
 *
 * Stage 1 (Blender): assets-src/fortifications/build.py writes an uncompressed .glb, a part .json and the shared
 * masonry PNGs into temp/fortifications/raw/. Skipped with --skip-blender, e.g. when the Blender MCP plugin
 * already ran it.
 * Stage 2 (this script): compresses the geometry with meshopt and the shared textures to KTX2 (KTX-Software `ktx`):
 * public/models/fortifications/<style>/<part>.glb (geometry and sockets, no textures),
 * public/models/fortifications/textures/<material>-<map>.ktx2 (shared by every part), and the manifest
 * src/buildings/fortifications/fortificationManifest.json, which the app imports and the manifest test checks.
 *
 * Usage: node scripts/buildFortificationAssets.mjs [--skip-blender] [--part <id>] [--rebake] [--skip-textures]
 * Env: BLENDER (default /Applications/Blender.app/Contents/MacOS/Blender), KTX (default `ktx` on PATH, then
 * ~/.local/share/ktx-software/bin/ktx).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compressModel, createModelIo, encodeMap, ktxBinary, MAP_ENCODINGS, runBlender, sha256 } from "./lib/blenderAssets.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "temp/fortifications/raw");
const OUT = path.join(ROOT, "public/models/fortifications");
const MANIFEST = path.join(ROOT, "src/buildings/fortifications/fortificationManifest.json");
const args = process.argv.slice(2);
const flag = name => args.includes(name);
const parts = args.flatMap((arg, i) => (arg === "--part" ? [args[i + 1]] : []));

function runBlenderStage() {
  const extra = [...parts.flatMap(part => ["--part", part]), ...(flag("--rebake") ? ["--rebake"] : [])];
  runBlender(path.join(ROOT, "assets-src/fortifications/build.py"), ["--out", RAW, ...extra]);
}

/** The shared masonry maps: PNGs from the Blender stage to KTX2 files every part's material reads. */
function finishTextures(ktx, material) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "fortification-"));
  const textures = {};
  for (const key of Object.keys(MAP_ENCODINGS)) {
    const png = path.join(RAW, "textures", `${material}-${key}.png`);
    const bytes = encodeMap(ktx, key, png, work);
    const file = `textures/${material}-${key}.ktx2`;
    fs.mkdirSync(path.join(OUT, "textures"), { recursive: true });
    fs.writeFileSync(path.join(OUT, file), bytes);
    textures[key] = { file, bytes: bytes.byteLength, sha256: sha256(bytes), pngBytes: fs.statSync(png).size };
  }
  fs.rmSync(work, { recursive: true, force: true });
  return textures;
}

async function finishPart(io, info) {
  const bytes = await compressModel(io, path.join(RAW, info.file));
  const file = `${info.style}/${info.id}.glb`;
  fs.mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
  fs.writeFileSync(path.join(OUT, file), bytes);
  const { seconds: _seconds, file: _raw, textures: _png, textureTileMeters: _tile, ...rest } = info;
  return { ...rest, file, bytes: bytes.byteLength, sha256: sha256(bytes) };
}

async function main() {
  if (!flag("--skip-blender")) runBlenderStage();
  const io = await createModelIo();
  const ktx = ktxBinary();
  const ktxVersion = execFileSync(ktx, ["--version"]).toString().trim();
  const infos = fs
    .readdirSync(RAW)
    .filter(name => name.endsWith(".json"))
    .map(name => JSON.parse(fs.readFileSync(path.join(RAW, name), "utf8")))
    .filter(info => !parts.length || parts.includes(info.id));
  const previous = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : {};
  const materials = { ...(previous.materials ?? {}) };
  const encoded = new Set();
  for (const info of infos) {
    for (const material of [info.material, info.trim?.material].filter(Boolean)) {
      if (encoded.has(material) || (flag("--skip-textures") && materials[material])) continue;
      encoded.add(material);
      materials[material] = {
        tileMeters: info.textureTileMeters,
        blender: info.blender,
        seed: info.seed,
        textures: finishTextures(ktx, material)
      };
    }
  }
  const finished = [];
  for (const info of infos) finished.push(await finishPart(io, info));
  const merged = [...(previous.parts ?? []).filter(part => !finished.some(item => item.id === part.id)), ...finished]
    .sort((a, b) => a.id.localeCompare(b.id));
  const manifest = { version: 2, ktx: ktxVersion, materials, parts: merged };
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Manifest: ${path.relative(ROOT, MANIFEST)}`);
  for (const part of finished) {
    const kb = (part.bytes / 1024).toFixed(0);
    console.log(`${part.file}: ${kb} KiB, LOD triangles ${part.lods.map(lod => lod.triangles).join(" / ")}`);
  }
}

await main();
