#!/usr/bin/env node
/**
 * Build the town wall parts (docs/plan/town-wall-period-variants.md §5.4).
 *
 * Stage 1 (Blender): assets-src/fortifications/build.py writes an uncompressed .glb, a part .json and the shared
 * masonry PNGs into temp/fortifications/raw/. Skipped with --skip-blender, e.g. when the Blender MCP plugin
 * already ran it.
 * Stage 2 (this script): compresses the geometry with meshopt and the textures to KTX2 (KTX-Software `ktx`),
 * writes public/models/fortifications/<style>/<part>.glb and public/models/fortifications/manifest.json.
 *
 * Usage: node scripts/buildFortificationAssets.mjs [--skip-blender] [--part <id>] [--rebake]
 * Env: BLENDER (default /Applications/Blender.app/Contents/MacOS/Blender), KTX (default `ktx` on PATH, then
 * ~/.local/share/ktx-software/bin/ktx).
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from "@gltf-transform/extensions";
import { dedup, prune, reorder } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW = path.join(ROOT, "temp/fortifications/raw");
const OUT = path.join(ROOT, "public/models/fortifications");
const MANIFEST = path.join(OUT, "manifest.json");
const BLENDER = process.env.BLENDER ?? "/Applications/Blender.app/Contents/MacOS/Blender";
const args = process.argv.slice(2);
const flag = name => args.includes(name);
const parts = args.flatMap((arg, i) => (arg === "--part" ? [args[i + 1]] : []));

/**
 * Texture encodings (§5.3): colour and ORM in ETC1S, the normal map in UASTC with RDO so zstd packs it tighter.
 * The normal map keeps all three channels: `--normal-mode` drops Z, which three.js does not rebuild.
 */
const ENCODING = {
  color: ["--format", "R8G8B8_SRGB", "--assign-tf", "srgb", "--assign-primaries", "bt709", "--encode", "basis-lz", "--clevel", "4", "--qlevel", "200"],
  orm: ["--format", "R8G8B8_UNORM", "--assign-tf", "linear", "--assign-primaries", "none", "--encode", "basis-lz", "--clevel", "4", "--qlevel", "200"],
  normal: [
    "--format", "R8G8B8_UNORM", "--assign-tf", "linear", "--assign-primaries", "none", "--encode", "uastc", "--uastc-quality", "2",
    "--uastc-rdo", "--uastc-rdo-l", "1", "--zstd", "18"
  ]
};

function ktxBinary() {
  if (process.env.KTX) return process.env.KTX;
  try {
    execFileSync("ktx", ["--version"], { stdio: "ignore" });
    return "ktx";
  } catch {
    const local = path.join(os.homedir(), ".local/share/ktx-software/bin/ktx");
    if (fs.existsSync(local)) return local;
    throw new Error("KTX-Software `ktx` not found: set KTX or install it (docs/plan/town-wall-period-variants.md §11)");
  }
}

const sha256 = bytes => crypto.createHash("sha256").update(bytes).digest("hex");

function runBlender() {
  const script = path.join(ROOT, "assets-src/fortifications/build.py");
  const extra = [...parts.flatMap(part => ["--part", part]), ...(flag("--rebake") ? ["--rebake"] : [])];
  execFileSync(BLENDER, ["--background", "--factory-startup", "--python", script, "--", "--out", RAW, ...extra], {
    stdio: "inherit"
  });
}

/** Which masonry map an image is, from the PNG name the Blender stage gave it. */
function textureKey(image) {
  const name = `${image.getName()} ${image.getURI()}`;
  return ["color", "normal", "orm"].find(key => name.includes(`masonry-${key}`));
}

function encodeKtx(ktx, key, png, work) {
  const input = path.join(work, `${key}.png`);
  const output = path.join(work, `${key}.ktx2`);
  fs.writeFileSync(input, png);
  execFileSync(ktx, ["create", ...ENCODING[key], "--generate-mipmap", input, output], { stdio: "inherit" });
  return fs.readFileSync(output);
}

async function finishPart(io, ktx, info) {
  const document = await io.read(path.join(RAW, info.file));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "fortification-"));
  const textures = {};
  document.createExtension(KHRTextureBasisu).setRequired(true);
  for (const texture of document.getRoot().listTextures()) {
    const key = textureKey(texture);
    if (!key) throw new Error(`${info.id}: unknown texture ${texture.getName()}`);
    const png = texture.getImage();
    const encoded = encodeKtx(ktx, key, png, work);
    texture.setImage(encoded).setMimeType("image/ktx2").setURI(`masonry-${key}.ktx2`);
    textures[key] = { pngBytes: png.byteLength, ktx2Bytes: encoded.byteLength };
  }
  fs.rmSync(work, { recursive: true, force: true });
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await document.transform(dedup(), prune({ keepExtras: true }), reorder({ encoder: MeshoptEncoder }));
  const bytes = await io.writeBinary(document);
  const file = `${info.style}/${info.id}.glb`;
  fs.mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
  fs.writeFileSync(path.join(OUT, file), bytes);
  const { seconds: _seconds, file: _raw, textures: _png, ...rest } = info;
  return { ...rest, file, bytes: bytes.byteLength, sha256: sha256(bytes), textures };
}

async function main() {
  if (!flag("--skip-blender")) runBlender();
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
  const ktx = ktxBinary();
  const ktxVersion = execFileSync(ktx, ["--version"]).toString().trim();
  const infos = fs
    .readdirSync(RAW)
    .filter(name => name.endsWith(".json"))
    .map(name => JSON.parse(fs.readFileSync(path.join(RAW, name), "utf8")))
    .filter(info => !parts.length || parts.includes(info.id));
  const previous = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")).parts : [];
  const finished = [];
  for (const info of infos) finished.push(await finishPart(io, ktx, info));
  const merged = [...previous.filter(part => !finished.some(item => item.id === part.id)), ...finished].sort(
    (a, b) => a.id.localeCompare(b.id)
  );
  const manifest = { version: 1, ktx: ktxVersion, parts: merged };
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  for (const part of finished) {
    const kb = (part.bytes / 1024).toFixed(0);
    console.log(`${part.file}: ${kb} KiB, LOD triangles ${part.lods.map(lod => lod.triangles).join(" / ")}`);
  }
}

await main();
