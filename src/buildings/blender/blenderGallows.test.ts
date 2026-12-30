import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models } from "@/buildings/medieval/36-gallowsModels";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { adoptedVariant } from "@/city3d/adoption";

const FAMILY = "medieval.permanent-town-gallows";
const blenderId = (level: string) => `${FAMILY}@${level}#claude-opus-5.5~blender`;

describe("Blender town gallows", () => {
  it("is adopted by CE at every level and keeps within the earlier 8 x 7 x 6 m, the same plan at both levels", () => {
    const plans: number[][] = [];
    for (const level of ["low", "high", "default"]) {
      expect(MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === level).map(v => v.id)).toContain(
        blenderId(level)
      );
      expect(adoptedVariant(FAMILY, level).id).toBe(blenderId(level));
      const model = models[0].variants!.find(v => v.id === blenderId(level))!.create();
      const box = new THREE.Box3().setFromObject(model.group, true);
      expect(box.min.y).toBeCloseTo(0, 3);
      expect(box.max.y).toBeLessThan(6);
      expect(box.max.x - box.min.x).toBeLessThan(8);
      expect(box.max.z - box.min.z).toBeLessThan(7);
      plans.push([box.min.x, box.min.z, box.max.x, box.max.z]);
      const colors = Array.from(model.pickables[0].geometry.getAttribute("color").array);
      expect(colors.every(v => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
      model.dispose();
    }
    for (const plan of plans) for (const [i, v] of plan.entries()) expect(v).toBeCloseTo(plans[0][i], 2);
    expect(models[0].parts?.(blenderId("high"))).toEqual([]);
  });
});
