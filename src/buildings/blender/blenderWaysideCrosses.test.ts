import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models } from "@/buildings/medieval/65-wayside-crossesModels";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";

describe("wayside crosses and shrine (docs/plan/ce-meshless-european-waysides.md)", () => {
  it.each(models.map(m => [m.id, m] as const))("%s stands on the ground at its size in both levels", (id, model) => {
    const triangles = (["low", "high"] as const).map(level => {
      const variant = adoptedVariant(`medieval.${id}`, level);
      expect(variant.author).toBe("Claude Opus 5.6");
      const built = placementDefinition(id, level)!.create(),
        box = new THREE.Box3().setFromObject(built.group, true),
        size = box.getSize(new THREE.Vector3()),
        { position, normal } = built.pickables[0].geometry.attributes;
      expect(box.min.y).toBeCloseTo(0, 3);
      for (const [i, value] of [size.x, size.z, size.y].entries()) expect(value).toBeCloseTo(model.size[i], 2);
      expect(Array.from(normal.array).every(Number.isFinite)).toBe(true);
      built.dispose();
      return position.count / 3;
    });
    expect(triangles[0]).toBeLessThan(1300);
    expect(triangles[1]).toBeGreaterThan(triangles[0]);
  });
});
