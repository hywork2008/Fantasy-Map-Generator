import * as THREE from "three";
import { expect, it } from "vitest";
import { createDistantTree } from "./distantTree";
import { TREE_ASSET_MANIFEST, type TreeAssetId } from "./treeAssetManifest";
import type { TreeAppearanceOptions } from "./treeSeasonLayers";

const IDS = Object.keys(TREE_ASSET_MANIFEST.trees) as TreeAssetId[];

/** Triangles, bounds and the mean colour of a distant tree; its corners must be finite and lit from without. */
function measure(id: TreeAssetId, options?: TreeAppearanceOptions) {
  const model = createDistantTree(id, options),
    [{ geometry }] = model.pickables,
    colour = geometry.getAttribute("color"),
    mean = [0, 1, 2].map(k => {
      let sum = 0;
      for (let i = 0; i < colour.count; i++) sum += colour.getComponent(i, k);
      return sum / colour.count;
    });
  for (const name of ["position", "normal", "color"])
    expect([...geometry.getAttribute(name).array].every(Number.isFinite), `${id} ${name}`).toBe(true);
  const box = new THREE.Box3().setFromBufferAttribute(geometry.getAttribute("position") as THREE.BufferAttribute);
  model.dispose();
  return { triangles: geometry.index!.count / 3, box, mean };
}

it.each(IDS)("draws %s in few triangles at the size of its textured tiers, on the ground", id => {
  const { extent } = TREE_ASSET_MANIFEST.trees[id].looks.leafy;
  const { triangles, box } = measure(id, { appearance: "leaf" });
  expect(triangles).toBeLessThanOrEqual(190);
  expect(box.min.y).toBeLessThanOrEqual(0.05);
  expect(box.max.y / extent.height).toBeGreaterThan(0.85);
  expect(box.max.y / extent.height).toBeLessThan(1.15);
  const radius = Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z) / extent.radius;
  expect(radius).toBeGreaterThan(0.72);
  expect(radius).toBeLessThan(1.25);
});

it("takes the colours of the month, and other shapes for bare trees and dry seasons", () => {
  const leaf = measure("silver-birch", { appearance: "leaf" }),
    autumn = measure("silver-birch", { appearance: "autumn" }),
    bare = measure("silver-birch", { appearance: "bare" });
  expect(autumn.box).toEqual(leaf.box);
  expect(autumn.mean[0] / autumn.mean[1]).toBeGreaterThan(leaf.mean[0] / leaf.mean[1]);
  expect(bare.triangles).not.toBe(leaf.triangles);
  const wet = measure("umbrella-thorn", { appearance: "leaf" }),
    dry = measure("umbrella-thorn", { appearance: "sparse" });
  expect(dry.box.max.x).toBeLessThan(wet.box.max.x);
  // Evergreens have no bare tree to show.
  expect(measure("norway-spruce", { appearance: "bare" })).toEqual(measure("norway-spruce", { appearance: "leaf" }));
});
