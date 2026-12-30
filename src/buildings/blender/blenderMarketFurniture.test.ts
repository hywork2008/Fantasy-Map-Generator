import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models } from "@/buildings/medieval/59-market-square-furnitureModels";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";

const PLANS = {
  "market-cross-stepped": { half: [1.8, 1.8], height: 5.6 },
  "pillory-and-stocks": { half: [2.3, 1.4], height: 2.7 }
} as const;

describe("Blender stepped market cross and pillory", () => {
  it.each(Object.entries(PLANS))("%s is adopted on the earlier plan", (id, { half, height }) => {
    for (const level of ["low", "high"] as const) {
      const blender = `medieval.${id}@${level}#claude-opus-5.5~blender`;
      expect(adoptedVariant(`medieval.${id}`, level).id).toBe(blender);
      expect(placementDefinition(id, level)?.variant).toBe(blender);
      const model = models
        .find(m => m.id === id)!
        .variants!.find(v => v.id === blender)!
        .create();
      const box = new THREE.Box3().setFromObject(model.group, true);
      for (const [i, v] of [box.max.x, box.max.z].entries()) expect(Math.abs(v - half[i])).toBeLessThan(0.01);
      for (const [i, v] of [box.min.x, box.min.z].entries()) expect(Math.abs(v + half[i])).toBeLessThan(0.01);
      expect(box.min.y).toBeCloseTo(0, 3);
      expect(box.max.y).toBeLessThan(height);
      model.dispose();
    }
  });
});
