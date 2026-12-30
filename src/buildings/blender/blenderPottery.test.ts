import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models } from "@/buildings/medieval/34-pottery-workshopsModels";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";

const ID = "potters-workshop";
const blenderId = (level: string) => `medieval.${ID}@${level}#claude-opus-5.5~blender`;

describe("Blender pottery", () => {
  it.each(["low", "high"] as const)("%s is adopted on the plan CE saved, its street door clear", level => {
    expect(adoptedVariant(`medieval.${ID}`, level).id).toBe(blenderId(level));
    expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
    const model = models
      .find(m => m.id === ID)!
      .variants!.find(v => v.id === blenderId(level))!
      .create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    // The plan CE saved for the earlier Codex Low (x -5.8..5.5, z -0.137 +- 3.737), to which both levels keep within 1 cm.
    const expected = [-5.8, -0.1375 - 3.7375, 5.5, -0.1375 + 3.7375];
    for (const [i, v] of [box.min.x, box.min.z, box.max.x, box.max.z].entries())
      expect(Math.abs(v - expected[i])).toBeLessThan(0.01);
    expect(box.min.y).toBeCloseTo(0, 3);
    // The door at x -2 on the front, 1.4 m clear, and a metre into the shed.
    const position = model.pickables[0].geometry.getAttribute("position");
    let blocked = 0;
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      if (Math.abs(x + 2) < 0.7 && y > 0.3 && y < 2.25 && z > 0.5 && z < 1.9) blocked++;
    }
    expect(blocked).toBe(0);
    model.dispose();
  });
});
