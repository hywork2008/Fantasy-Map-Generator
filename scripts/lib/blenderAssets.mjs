/** Shared by the scripts that turn Blender output into the files the app loads (glTF with meshopt, KTX2 maps). */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, prune, reorder } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const BLENDER = process.env.BLENDER ?? "/Applications/Blender.app/Contents/MacOS/Blender";

/** Runs a Python script in a Blender of its own, without a window; an open Blender is not touched. */
export function runBlender(script, args) {
  execFileSync(
    BLENDER,
    ["--background", "--factory-startup", "--python-exit-code", "1", "--python", script, "--", ...args],
    { stdio: "inherit" }
  );
}

/** KTX-Software's `ktx`: the KTX variable, then the PATH, then ~/.local/share/ktx-software/bin/ktx. */
export function ktxBinary() {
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

/**
 * Texture encodings (docs/plan/town-wall-period-variants.md §5.3): colour and ORM in ETC1S, the normal map in UASTC with RDO so zstd packs it tighter.
 * The normal map keeps all three channels: `--normal-mode` drops Z, which three.js does not rebuild.
 */
export const MAP_ENCODINGS = {
  color: ["--format", "R8G8B8_SRGB", "--assign-tf", "srgb", "--assign-primaries", "bt709", "--encode", "basis-lz", "--clevel", "4", "--qlevel", "200"],
  orm: ["--format", "R8G8B8_UNORM", "--assign-tf", "linear", "--assign-primaries", "none", "--encode", "basis-lz", "--clevel", "4", "--qlevel", "200"],
  normal: [
    "--format", "R8G8B8_UNORM", "--assign-tf", "linear", "--assign-primaries", "none", "--encode", "uastc", "--uastc-quality", "2",
    "--uastc-rdo", "--uastc-rdo-l", "1", "--zstd", "18"
  ]
};

/** One map's PNG as KTX2 bytes, through a file in `work`. */
export function encodeMap(ktx, key, input, work) {
  const output = path.join(work, `${key}.ktx2`);
  execFileSync(ktx, ["create", ...MAP_ENCODINGS[key], "--generate-mipmap", input, output], { stdio: "inherit" });
  return fs.readFileSync(output);
}

export const sha256 = bytes => crypto.createHash("sha256").update(bytes).digest("hex");

export async function createModelIo() {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
}

/** A Blender .glb compressed with meshopt, without its materials: the app builds those from the shared KTX2 maps. */
export async function compressModel(io, file) {
  const document = await io.read(file);
  for (const texture of document.getRoot().listTextures()) texture.dispose();
  for (const material of document.getRoot().listMaterials()) material.dispose();
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await document.transform(dedup(), prune({ keepExtras: true }), reorder({ encoder: MeshoptEncoder }));
  return io.writeBinary(document);
}
