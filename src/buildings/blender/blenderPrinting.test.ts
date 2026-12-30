import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models } from "@/buildings/medieval/38-printing-modelsModels";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";

const ID = "early-printing-workshop";
const blenderId = (level: string) => `medieval.${ID}@${level}#claude-opus-5.5~blender`;

describe("Blender printing workshop", () => {
  it.each(["low", "high"] as const)("%s is adopted on the plan CE saved, its street door clear", level => {
    expect(adoptedVariant(`medieval.${ID}`, level).id).toBe(blenderId(level));
    expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
    const model = models
      .find(m => m.id === ID)!
      .variants!.find(v => v.id === blenderId(level))!
      .create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    // The plan CE saved for the earlier Codex Low (x +-4.3, z -1 +- 2.876454), to which both levels keep within 1 cm.
    const expected = [-4.3, -1 - 2.876454, 4.3, -1 + 2.876454];
    for (const [i, v] of [box.min.x, box.min.z, box.max.x, box.max.z].entries())
      expect(Math.abs(v - expected[i])).toBeLessThan(0.01);
    expect(box.min.y).toBeCloseTo(0, 3);
    // The door at x 0 on the street, 1.4 m clear, and a metre into the room.
    const position = model.pickables[0].geometry.getAttribute("position");
    let blocked = 0;
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      if (Math.abs(x) < 0.7 && y > 0.35 && y < 2.3 && z > 0.5 && z < 1.9) blocked++;
    }
    expect(blocked).toBe(0);
    model.dispose();
  });
});
