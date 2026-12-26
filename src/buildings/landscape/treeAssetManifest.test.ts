import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { adoptedTree } from "@/city3d/adoption";
import { TREE_ASSET_MANIFEST, type TreeAssetFile } from "./treeAssetManifest";

const MODELS = join(resolve(__dirname, "../../.."), "public/models/trees");

it("matches the tree models and atlases byte for byte", () => {
  const check = (entry: TreeAssetFile) => {
    const bytes = readFileSync(join(MODELS, entry.file));
    expect(bytes.byteLength, entry.file).toBe(entry.bytes);
    expect(createHash("sha256").update(bytes).digest("hex"), entry.file).toBe(entry.sha256);
  };
  for (const { looks } of Object.values(TREE_ASSET_MANIFEST.trees))
    for (const look of Object.values(looks)) {
      check(look);
      check(look.texture);
    }
});

it("draws each textured lime with fewer triangles than the tree it replaces", () => {
  const triangles = (level: string) => {
    // Without a renderer the adopted model is not loaded, so every textured tier builds its stand-in here.
    const model = adoptedTree("garden_parkland", level).create();
    const count = model.pickables.reduce(
      (sum, { geometry }) => sum + (geometry.index?.count ?? geometry.getAttribute("position").count) / 3,
      0
    );
    model.dispose();
    return count;
  };
  const { near, mid, far } = TREE_ASSET_MANIFEST.trees["small-leaved-lime"].looks.leafy.tiers;
  expect(mid.triangles).toBeGreaterThan(triangles("medium"));
  expect(far.triangles).toBeLessThan(triangles("medium"));
  expect(near.triangles).toBeGreaterThan(mid.triangles);
  expect(mid.triangles).toBeLessThan(triangles("high"));
  expect(near.triangles).toBeLessThan(triangles("ultra"));
});
