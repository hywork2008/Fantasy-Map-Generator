import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models } from "@/buildings/medieval/14-town-churchesModels";
import { placementDefinition, placementEntrances, placementFootprint } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";

const ID = "town-church-parish";
const blenderId = (level: string) => `medieval.${ID}@${level}#claude-opus-5.5~blender`;

describe("Blender market-town church", () => {
  it.each(["low", "high"] as const)("%s is adopted on the earlier plan with its west and porch doors open", level => {
    expect(adoptedVariant(`medieval.${ID}`, level).id).toBe(blenderId(level));
    expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
    const model = models
      .find(m => m.id === ID)!
      .variants!.find(v => v.id === blenderId(level))!
      .create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    // The plan CE saved for the earlier Low: 21.845 x 10.54 m, centred.
    for (const [i, v] of [box.min.x, box.min.z, box.max.x, box.max.z].entries())
      expect(Math.abs(v - [-10.9225, -5.27, 10.9225, 5.27][i])).toBeLessThan(0.01);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeLessThanOrEqual(13.9);
    const footprint = placementFootprint(ID, level)!;
    const position = model.pickables[0].geometry.getAttribute("position");
    const blocked = (lo: number[], hi: number[]) => {
      let n = 0;
      for (let i = 0; i < position.count; i++) {
        const p = [position.getX(i), position.getY(i), position.getZ(i)];
        if (p.every((v, k) => v > lo[k] && v < hi[k])) n++;
      }
      return n;
    };
    const [west, porch] = placementEntrances(ID, level);
    // Before each door (the leaf stands 0.22 m into the wall): the tower's west door and the porch's outer arch.
    const wz = footprint.centerZ + west.local[1];
    expect(blocked([footprint.centerX - footprint.halfX - 0.01, 0.4, wz - 0.5], [-10.4, 1.8, wz + 0.5])).toBe(0);
    const px = footprint.centerX + porch.local[0];
    expect(blocked([px - 0.7, 0.45, 3.0], [px + 0.7, 2.2, 5.28])).toBe(0);
    model.dispose();
  });
});
