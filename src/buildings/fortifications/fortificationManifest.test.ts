import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FORTIFICATION_FILES_LIMIT_BYTES,
  FORTIFICATION_MANIFEST,
  FORTIFICATION_TRIANGLE_BUDGETS,
  type FortificationFile
} from "./fortificationManifest";

// The manifest check of docs/plan/town-wall-period-variants.md §8: CI checks the written files, never Blender.
const ROOT = resolve(__dirname, "../../..");
const MODELS = join(ROOT, "public/models/fortifications");

function checkFile(entry: FortificationFile) {
  const bytes = readFileSync(join(MODELS, entry.file));
  expect(bytes.byteLength, entry.file).toBe(entry.bytes);
  expect(createHash("sha256").update(bytes).digest("hex"), entry.file).toBe(entry.sha256);
}

function folderBytes(folder: string): number {
  return readdirSync(folder, { withFileTypes: true }).reduce(
    (sum, entry) =>
      sum + (entry.isDirectory() ? folderBytes(join(folder, entry.name)) : statSync(join(folder, entry.name)).size),
    0
  );
}

describe("fortification manifest", () => {
  it("matches the part and texture files byte for byte", () => {
    for (const part of FORTIFICATION_MANIFEST.parts) checkFile(part);
    for (const material of Object.values(FORTIFICATION_MANIFEST.materials))
      for (const texture of Object.values(material.textures)) checkFile(texture);
  });

  it("gives every part a known material, curtain sockets, a plan and LODs within budget", () => {
    expect(FORTIFICATION_MANIFEST.parts.length).toBeGreaterThan(0);
    for (const part of FORTIFICATION_MANIFEST.parts) {
      expect(FORTIFICATION_MANIFEST.materials[part.material], part.id).toBeDefined();
      expect(
        part.sockets
          .filter(socket => socket.kind === "curtain")
          .map(socket => socket.side)
          .sort()
      ).toEqual(part.kind === "fixture" ? [] : ["left", "right"]);
      expect(part.footprint.length, part.id).toBeGreaterThanOrEqual(3);
      const budgets = FORTIFICATION_TRIANGLE_BUDGETS[part.kind];
      expect(part.lods.length, part.id).toBe(budgets.length);
      for (const [index, lod] of part.lods.entries()) {
        expect(lod.triangles, `${part.id} ${lod.name}`).toBeLessThanOrEqual(budgets[index]);
      }
      // Finer LODs carry more detail.
      for (let i = 1; i < part.lods.length; i++)
        expect(part.lods[i].triangles).toBeLessThan(part.lods[i - 1].triangles);
      if (part.trim) {
        expect(FORTIFICATION_MANIFEST.materials[part.trim.material], part.id).toBeDefined();
        expect(
          part.trim.lods.map(lod => lod.name),
          part.id
        ).toEqual(part.lods.map(lod => lod.name));
        for (const [index, lod] of part.trim.lods.entries())
          expect(lod.triangles + part.lods[index].triangles, `${part.id} ${lod.name}`).toBeLessThanOrEqual(
            budgets[index]
          );
      }
    }
  });

  it("keeps the masonry maps at 1024 px or less and the folder under its limit", () => {
    for (const material of Object.values(FORTIFICATION_MANIFEST.materials))
      for (const texture of Object.values(material.textures)) {
        const header = readFileSync(join(MODELS, texture.file)).subarray(0, 48);
        // KTX2: 12-byte identifier, vkFormat, typeSize, then pixelWidth and pixelHeight.
        expect(header.readUInt32LE(20), texture.file).toBeLessThanOrEqual(1024);
        expect(header.readUInt32LE(24), texture.file).toBeLessThanOrEqual(1024);
      }
    expect(folderBytes(MODELS)).toBeLessThanOrEqual(FORTIFICATION_FILES_LIMIT_BYTES);
  });

  it("serves the KTX2 transcoder of the installed three.js", () => {
    for (const name of ["basis_transcoder.js", "basis_transcoder.wasm"])
      expect(
        readFileSync(join(ROOT, "public/libs/basis", name)).equals(
          readFileSync(join(ROOT, "node_modules/three/examples/jsm/libs/basis", name))
        ),
        `public/libs/basis/${name} differs from three's copy: copy it again`
      ).toBe(true);
  });
});
