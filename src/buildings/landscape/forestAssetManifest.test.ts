import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { FOREST_ASSET_MANIFEST } from "./forestAssetManifest";

it("matches the forest floor's models and pictures byte for byte", () => {
  const folder = join(resolve(__dirname, "../../.."), "public/models/forest");
  for (const entry of [FOREST_ASSET_MANIFEST, ...Object.values(FOREST_ASSET_MANIFEST.textures)]) {
    const bytes = readFileSync(join(folder, entry.file));
    expect(bytes.byteLength, entry.file).toBe(entry.bytes);
    expect(createHash("sha256").update(bytes).digest("hex"), entry.file).toBe(entry.sha256);
  }
});
