#!/usr/bin/env node
/**
 * Build the textured crops CE's 3D view draws on its open fields (docs/plan/ce-meshless-crop-fields.md).
 *
 * Stage 1 (Blender, headless): assets-src/crops/build.py writes an uncompressed .glb per crop, the mip levels of its
 * textures as PNG and <crop>.json into temp/crops/raw/. Skipped with --skip-blender.
 * Stage 2 (this script): compresses the geometry with meshopt and the textures to KTX2 (KTX-Software `ktx`):
 * public/models/crops/<crop>/, and the manifest src/buildings/landscape/cropAssetManifest.json.
 *
 * Usage: node scripts/buildCropAssets.mjs [--skip-blender | --pieces-only] [--only=barley,ground]
 * --only draws and encodes the named crops again and keeps the others' files and manifest entries.
 * --pieces-only rebuilds the models alone, in seconds, beside the textures of the last run.
 * Env: BLENDER, KTX (see scripts/lib/blenderAssets.mjs).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { compressModel, createModelIo, ktxBinary, runBlender, sha256 } from "./lib/blenderAssets.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "temp/crops/raw");
const OUT = path.join(ROOT, "public/models/crops");
const MANIFEST = path.join(ROOT, "src/buildings/landscape/cropAssetManifest.json");
/** The alpha channels hold stalk outlines and heights, which ETC1S blurs: UASTC, with the mip levels Blender's stage drew. */
const ENCODING = [
  "--format", "R8G8B8A8_SRGB", "--assign-tf", "srgb", "--assign-primaries", "bt709",
  "--encode", "uastc", "--uastc-quality", "2", "--uastc-rdo", "--uastc-rdo-l"
];
/** What is lost for size: more in the maps that tile and are seen from afar. */
const LOSS = { wheat: "0.5", cards: "1.4", plants: "1" };

function record(file) {
  const bytes = fs.readFileSync(path.join(OUT, file));
  return { file, bytes: bytes.byteLength, sha256: sha256(bytes) };
}

function encode(ktx, { name, ...facts }, file, loss) {
  const mips = [];
  for (let level = 0; fs.existsSync(path.join(RAW, `${name}-mip${level}.png`)); level++)
    mips.push(path.join(RAW, `${name}-mip${level}.png`));
  execFileSync(ktx, ["create", ...ENCODING, loss, "--zstd", "18", "--levels", String(mips.length), ...mips, path.join(OUT, file)], {
    stdio: "inherit"
  });
  return { ...record(file), ...facts, levels: mips.length };
}

async function main() {
  const only = process.argv.find(arg => arg.startsWith("--only="))?.slice("--only=".length);
  if (!process.argv.includes("--skip-blender")) {
    const piecesOnly = process.argv.includes("--pieces-only");
    if (!piecesOnly && !only) fs.rmSync(RAW, { recursive: true, force: true });
    runBlender(path.join(ROOT, "assets-src/crops/build.py"), ["--out", RAW, ...(piecesOnly ? ["--pieces-only"] : []), ...(only ? ["--only", only] : [])]);
  }
  const io = await createModelIo();
  const ktx = ktxBinary();
  const kept = only ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : {};
  const crops = { ...kept.crops, ...(kept.ground ? { ground: kept.ground } : {}) };
  for (const name of only?.split(",").map(id => `${id}.json`) ?? fs.readdirSync(RAW).filter(f => f.endsWith(".json")).sort()) {
    const { id, file, textures, ...facts } = JSON.parse(fs.readFileSync(path.join(RAW, name), "utf8"));
    fs.mkdirSync(path.join(OUT, id), { recursive: true });
    const model = `${id}/${id}.glb`;
    fs.writeFileSync(path.join(OUT, model), await compressModel(io, path.join(RAW, file)));
    const maps = {};
    for (const [use, texture] of Object.entries(textures)) maps[use] = encode(ktx, texture, `${id}/${use}.ktx2`, LOSS[id] ?? LOSS[use] ?? "3");
    crops[id] = { ...facts, ...record(model), textures: maps };
  }
  const { ground, ...corn } = crops;
  const manifest = { version: 1, ktx: execFileSync(ktx, ["--version"]).toString().trim(), crops: corn, ground };
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  for (const [id, { bytes, pieces, weeds, textures }] of Object.entries(crops)) {
    const kib = n => (n / 1024).toFixed(0),
      triangles = [...Object.values(pieces), ...(weeds?.plants ?? [])].map(p => p.triangles).join(" / "),
      maps = Object.entries(textures).map(([use, t]) => `${use} ${kib(t.bytes)}`);
    console.log(`${id}: model ${kib(bytes)} KiB, triangles ${triangles}, textures ${maps.join(", ")} KiB`);
  }
}

await main();
