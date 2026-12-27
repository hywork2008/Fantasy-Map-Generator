#!/usr/bin/env node
/**
 * Build the forest floor CE's 3D view draws under its trees (docs/plan/ce-meshless-forest-floor.md).
 *
 * Stage 1 (Blender, headless): assets-src/forest/build.py writes an uncompressed .glb of the boulders and plants, the
 * mip levels of the pictures as PNG and forest.json into temp/forest/raw/. Skipped with --skip-blender.
 * Stage 2 (this script): compresses the geometry with meshopt and the pictures to KTX2 (KTX-Software `ktx`):
 * public/models/forest/, and the manifest src/buildings/landscape/forestAssetManifest.json.
 *
 * Usage: node scripts/buildForestAssets.mjs [--skip-blender] [--only=litter,crowns,models]
 * Env: BLENDER, KTX (see scripts/lib/blenderAssets.mjs).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { compressModel, createModelIo, ktxBinary, runBlender, sha256 } from "./lib/blenderAssets.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "temp/forest/raw");
const OUT = path.join(ROOT, "public/models/forest");
const MANIFEST = path.join(ROOT, "src/buildings/landscape/forestAssetManifest.json");
const COLOUR = ["--format", "R8G8B8A8_SRGB", "--assign-tf", "srgb", "--assign-primaries", "bt709"];
const DATA = ["--format", "R8G8B8A8_UNORM", "--assign-tf", "linear", "--assign-primaries", "bt709"];
/** Four unrelated channels, so UASTC rather than ETC1S. */
const encoding = loss => ["--encode", "uastc", "--uastc-quality", "2", "--uastc-rdo", "--uastc-rdo-l", loss, "--zstd", "18"];

function record(file) {
  const bytes = fs.readFileSync(path.join(OUT, file));
  return { file, bytes: bytes.byteLength, sha256: sha256(bytes) };
}

const only = process.argv.find(arg => arg.startsWith("--only="))?.slice("--only=".length);
if (!process.argv.includes("--skip-blender"))
  runBlender(path.join(ROOT, "assets-src/forest/build.py"), ["--out", RAW, ...(only ? ["--only", only] : [])]);
const ktx = ktxBinary();
const { file, textures, ...facts } = JSON.parse(fs.readFileSync(path.join(RAW, "forest.json"), "utf8"));
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, file), await compressModel(await createModelIo(), path.join(RAW, file)));
const maps = {};
for (const [use, { name, data, ...texture }] of Object.entries(textures)) {
  const mips = [];
  for (let level = 0; fs.existsSync(path.join(RAW, `${name}-mip${level}.png`)); level++)
    mips.push(path.join(RAW, `${name}-mip${level}.png`));
  const target = `${use}.ktx2`;
  execFileSync(
    ktx,
    ["create", ...(data ? DATA : COLOUR), ...encoding(data ? "2" : "3"), "--levels", String(mips.length), ...mips, path.join(OUT, target)],
    { stdio: "inherit" }
  );
  maps[use] = { ...record(target), ...texture, levels: mips.length };
}
const manifest = { version: 1, ktx: execFileSync(ktx, ["--version"]).toString().trim(), ...facts, ...record(file), textures: maps };
fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
for (const { file: name, bytes } of [manifest, ...Object.values(maps)]) console.log(`${name}: ${(bytes / 1024).toFixed(0)} KiB`);
