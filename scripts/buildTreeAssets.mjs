#!/usr/bin/env node
/**
 * Build the textured trees CE and MV draw near the camera (docs/plan/ce-forest-biome-tree-lod-tasks.md §10).
 *
 * Stage 1 (Blender, headless): assets-src/trees/build.py writes an uncompressed .glb per tree and look, the mip levels
 * of its atlases as PNG and <tree>.json into temp/trees/raw/. Skipped with --skip-blender.
 * Stage 2 (this script): compresses the geometry with meshopt and the atlases to KTX2 (KTX-Software `ktx`):
 * public/models/trees/<tree>/<look>.{glb,ktx2}, and the manifest src/buildings/landscape/treeAssetManifest.json,
 * which the app imports and the manifest test checks.
 * Stage 3 (scripts/lib/distantTrees.mjs): the shells drawn beyond 400 m, from the compressed models of stage 2:
 * src/buildings/landscape/distantTrees.json. With --only-distant nothing else runs.
 *
 * Usage: node scripts/buildTreeAssets.mjs [--skip-blender] [--only ginkgo,japanese-maple] [--only-distant]
 * `--only` builds the named trees and keeps the manifest entries of the others.
 * Env: BLENDER (default /Applications/Blender.app/Contents/MacOS/Blender), KTX (see scripts/lib/blenderAssets.mjs).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { compressModel, createModelIo, ktxBinary, runBlender, sha256 } from "./lib/blenderAssets.mjs";
import { distantTrees } from "./lib/distantTrees.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "temp/trees/raw");
const OUT = path.join(ROOT, "public/models/trees");
const MANIFEST = path.join(ROOT, "src/buildings/landscape/treeAssetManifest.json");
const DISTANT = path.join(ROOT, "src/buildings/landscape/distantTrees.json");
/** Leaf outlines live in the alpha channel, which ETC1S blurs: UASTC, with the mip levels the Blender stage drew. */
const ENCODING = [
  "--format", "R8G8B8A8_SRGB", "--assign-tf", "srgb", "--assign-primaries", "bt709",
  "--encode", "uastc", "--uastc-quality", "2", "--zstd", "18"
];

function encodeAtlas(ktx, texture, output) {
  const mips = [];
  for (let level = 0; fs.existsSync(path.join(RAW, `${texture.name}-mip${level}.png`)); level++)
    mips.push(path.join(RAW, `${texture.name}-mip${level}.png`));
  execFileSync(ktx, ["create", ...ENCODING, "--levels", String(mips.length), ...mips, output], { stdio: "inherit" });
  return { width: texture.width, height: texture.height, levels: mips.length, cardColour: texture.cardColour, barkColour: texture.barkColour };
}

/** A written file's place under public/models/trees, size and hash. */
function record(file) {
  const bytes = fs.readFileSync(path.join(OUT, file));
  return { file, bytes: bytes.byteLength, sha256: sha256(bytes) };
}

async function writeDistant(io, trees) {
  const shells = await distantTrees(io, trees, OUT);
  fs.writeFileSync(DISTANT, `${JSON.stringify(shells)}\n`);
  for (const [id, looks] of Object.entries(shells))
    console.log(`${id} distant: triangles ${Object.entries(looks).map(([look, { index }]) => `${look} ${index.length / 3}`).join(", ")}`);
}

async function main() {
  if (process.argv.includes("--only-distant"))
    return writeDistant(await createModelIo(), JSON.parse(fs.readFileSync(MANIFEST, "utf8")).trees);
  const at = process.argv.indexOf("--only"),
    only = at < 0 ? undefined : process.argv[at + 1].split(",");
  if (!process.argv.includes("--skip-blender")) {
    fs.rmSync(RAW, { recursive: true, force: true });
    runBlender(path.join(ROOT, "assets-src/trees/build.py"), ["--out", RAW, ...(only ? ["--only", only.join(",")] : [])]);
  }
  const io = await createModelIo();
  const ktx = ktxBinary();
  const trees = only ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")).trees : {};
  for (const name of fs.readdirSync(RAW).filter(name => name.endsWith(".json")).sort()) {
    const info = JSON.parse(fs.readFileSync(path.join(RAW, name), "utf8"));
    fs.mkdirSync(path.join(OUT, info.id), { recursive: true });
    const looks = {};
    for (const [look, entry] of Object.entries(info.looks)) {
      const model = `${info.id}/${look}.glb`, atlas = `${info.id}/${look}.ktx2`;
      fs.writeFileSync(path.join(OUT, model), await compressModel(io, path.join(RAW, entry.file)));
      const size = encodeAtlas(ktx, entry.texture, path.join(OUT, atlas));
      looks[look] = { ...record(model), extent: entry.extent, tiers: entry.tiers, texture: { ...record(atlas), ...size } };
    }
    trees[info.id] = { blender: info.blender, colourScale: info.colourScale, looks };
  }
  // The same order whichever trees were built.
  const sorted = Object.fromEntries(Object.entries(trees).sort(([a], [b]) => a.localeCompare(b)));
  const manifest = { version: 1, ktx: execFileSync(ktx, ["--version"]).toString().trim(), trees: sorted };
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Manifest: ${path.relative(ROOT, MANIFEST)}`);
  for (const [id, tree] of Object.entries(trees))
    for (const [look, { bytes, tiers, texture }] of Object.entries(tree.looks))
      console.log(
        `${id} ${look}: model ${(bytes / 1024).toFixed(0)} KiB, atlas ${(texture.bytes / 1024).toFixed(0)} KiB, triangles ${Object.values(tiers).map(tier => tier.triangles).join(" / ")}`
      );
  await writeDistant(io, sorted);
}

await main();
