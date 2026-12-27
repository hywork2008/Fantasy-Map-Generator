import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { CROP_ASSET_MANIFEST } from "./cropAssetManifest";

it("matches the crop models and textures byte for byte", () => {
  const folder = join(resolve(__dirname, "../../.."), "public/models/crops");
  for (const crop of [...Object.values(CROP_ASSET_MANIFEST.crops), CROP_ASSET_MANIFEST.ground])
    for (const entry of [crop, ...Object.values(crop.textures)]) {
      const bytes = readFileSync(join(folder, entry.file));
      expect(bytes.byteLength, entry.file).toBe(entry.bytes);
      expect(createHash("sha256").update(bytes).digest("hex"), entry.file).toBe(entry.sha256);
    }
});
