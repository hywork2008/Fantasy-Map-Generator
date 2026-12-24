import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { placementFootprint } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import { models } from "./64-mining-worksModels";
import { MINING_WORKS_AUTHOR } from "./miningWorks";
import { MINING_WORKS, type MiningWorksKind } from "./miningWorksProfile";

const triangles = (group: THREE.Object3D) => {
  let n = 0;
  group.traverse(o => {
    if (o instanceof THREE.Mesh) n += (o.geometry.index ?? o.geometry.attributes.position).count / 3;
  });
  return n;
};

describe("mining works", () => {
  it.each(models)("$id stands on its yard at both qualities", model => {
    const kind = model.id.split(".")[1] as MiningWorksKind,
      { width, depth } = MINING_WORKS[kind],
      counts = model.variants!.map(variant => {
        expect(variant.author).toBe(MINING_WORKS_AUTHOR);
        const built = variant.create();
        built.group.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(built.group),
          total = triangles(built.group);
        expect(box.min.y).toBeCloseTo(0, 3);
        // Nothing reaches past the yard a plot is sized for.
        expect(box.min.x).toBeGreaterThanOrEqual(-width / 2 - 0.01);
        expect(box.max.x).toBeLessThanOrEqual(width / 2 + 0.01);
        expect(box.min.z).toBeGreaterThanOrEqual(-depth / 2 - 0.01);
        expect(box.max.z).toBeLessThanOrEqual(depth / 2 + 0.01);
        expect(Math.abs(box.max.y - model.size[2])).toBeLessThan(0.3);
        built.group.traverse(o => {
          if (o instanceof THREE.Mesh)
            expect(Array.from(o.geometry.attributes.normal.array as Float32Array).every(Number.isFinite)).toBe(true);
        });
        built.dispose();
        return total;
      });
    expect(counts[1]).toBeGreaterThan(counts[0]);
    const low = placementFootprint(model.id, "low")!,
      high = placementFootprint(model.id, "high")!;
    expect(high).toEqual(low);
    expect(low.halfX * 2).toBeCloseTo(width);
    expect(adoptedVariant(`medieval.${model.id}`, "low")).toBeDefined();
    const materials = model.materials as Exclude<typeof model.materials, undefined | ((...args: never[]) => unknown)>;
    for (const bill of [materials.structure, materials.furnishings ?? {}])
      expect(Object.values(bill).every(v => Number.isFinite(v) && v >= 0)).toBe(true);
    expect(materials.structureMeta.footprintM2).toBe(width * depth);
  });
});
