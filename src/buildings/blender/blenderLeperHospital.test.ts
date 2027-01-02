import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models } from "@/buildings/medieval/66-leper-hospitalModels";
import { LEPER_HOSPITAL_METERS } from "@/city-editor/generators/vector/landmark";

describe("leper hospital (docs/plan/ce-meshless-european-waysides.md §5)", () => {
  it("fills the yard CE keeps for it, alike in both levels", () => {
    const [model] = models;
    expect([model.size[0], model.size[1]]).toEqual([LEPER_HOSPITAL_METERS.width, LEPER_HOSPITAL_METERS.depth]);
    for (const [level, most] of [
      ["low", 6000],
      ["high", 32000]
    ] as const) {
      const variant = model.variants!.find(v => v.level === level)!,
        built = variant.create(),
        box = new THREE.Box3().setFromObject(built.group, true),
        size = box.getSize(new THREE.Vector3()),
        { position, normal } = built.pickables[0].geometry.attributes;
      expect(variant.author).toBe("Claude Opus 5.6");
      expect(box.min.y).toBeCloseTo(0, 3);
      for (const [i, value] of [size.x, size.z, size.y].entries()) expect(value).toBeCloseTo(model.size[i], 1);
      expect(Array.from(normal.array).every(Number.isFinite)).toBe(true);
      expect(position.count / 3).toBeLessThan(most);
      built.dispose();
    }
  });
});
