import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { adoptedTree } from "@/city3d/adoption";
import { TREE_ASSET_MANIFEST, type TreeAssetFile } from "./treeAssetManifest";
import { createLandscapeTree } from "./trees";
import { TREE_VARIANTS } from "./treeVariants";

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

it("gives every textured tree a registered stand-in of the same species", () => {
  for (const variant of TREE_VARIANTS.filter(entry => entry.files)) {
    const standIn = TREE_VARIANTS.find(entry => entry.id === variant.files!.standIn);
    expect(standIn?.family, variant.id).toBe(variant.family);
    expect(standIn!.files, variant.id).toBeUndefined();
  }
});

it.each([
  ["garden_parkland", "small-leaved-lime"],
  ["european_beech", "european-beech"],
  ["pedunculate_oak", "pedunculate-oak"]
] as const)("draws each textured %s with fewer triangles than the tree it replaces", (species, asset) => {
  const triangles = (level: string) => {
    // Without a renderer the adopted model is not loaded, so every textured tier builds its stand-in here.
    const model = adoptedTree(species, level).create();
    const count = model.pickables.reduce(
      (sum, { geometry }) => sum + (geometry.index?.count ?? geometry.getAttribute("position").count) / 3,
      0
    );
    model.dispose();
    return count;
  };
  const { near, mid, far } = TREE_ASSET_MANIFEST.trees[asset].looks.leafy.tiers;
  expect(mid.triangles).toBeGreaterThan(triangles("medium"));
  expect(far.triangles).toBeLessThan(triangles("medium"));
  expect(near.triangles).toBeGreaterThan(mid.triangles);
  expect(mid.triangles).toBeLessThan(triangles("high"));
  expect(near.triangles).toBeLessThan(triangles("ultra"));
});

it.each(["european_beech", "pedunculate_oak"] as const)(
  "tones the distant %s down without moving a vertex",
  species => {
    const plain = createLandscapeTree(species, "low"),
      toned = adoptedTree(species, "low").create();
    plain.pickables.forEach(({ geometry }, part) => {
      const other = toned.pickables[part].geometry;
      expect(other.getAttribute("position").array).toEqual(geometry.getAttribute("position").array);
      for (const channel of [0, 1, 2])
        expect(other.getAttribute("color").getComponent(0, channel)).toBeLessThan(
          geometry.getAttribute("color").getComponent(0, channel)
        );
    });
    plain.dispose();
    toned.dispose();
  }
);
