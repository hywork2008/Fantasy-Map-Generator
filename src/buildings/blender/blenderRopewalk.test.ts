import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models as ropeworks } from "@/buildings/medieval/56-ropeworksModels";
import { OPUS_ROPEWALK, OPUS_ROPEWALK_LENGTHS, opusRopewalkModelId } from "@/buildings/medieval/opusTradeProfiles";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";

const LEVELS = ["low", "high"] as const;
const blenderId = (id: string, level: string) => `medieval.${id}@${level}#claude-opus-5.5~blender`;
const variantOf = (id: string, level: string) =>
  ropeworks.find(m => m.id === id)!.variants!.find(v => v.id === blenderId(id, level))!;

describe("Blender ropewalks", () => {
  it.each(OPUS_ROPEWALK_LENGTHS)("%s m: adopted by CE, filling its plot at one height, the head door open", length => {
    const id = opusRopewalkModelId(length);
    const heights: number[] = [];
    for (const level of LEVELS) {
      expect(adoptedVariant(`medieval.${id}`, level).id).toBe(blenderId(id, level));
      expect(placementDefinition(id, level)?.variant).toBe(blenderId(id, level));
      const model = variantOf(id, level).create();
      const box = new THREE.Box3().setFromObject(model.group, true);
      expect([box.min.x, box.min.z, box.max.x, box.max.z].map(v => +v.toFixed(3))).toEqual([
        -OPUS_ROPEWALK.width / 2,
        -length / 2,
        OPUS_ROPEWALK.width / 2,
        length / 2
      ]);
      expect(box.min.y).toBeCloseTo(0, 3);
      expect(box.max.y).toBeLessThan(5.3);
      heights.push(box.max.y);
      // The door of the hemp house on the road, 1.6 m clear, and on into the house.
      const position = model.pickables[0].geometry.getAttribute("position");
      let blocked = 0;
      for (let i = 0; i < position.count; i++) {
        const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
        if (Math.abs(x) < 0.75 && y > 0.35 && y < 2.2 && z > length / 2 - 1.2 && z < length / 2 + 0.01) blocked++;
      }
      expect(blocked).toBe(0);
      const colors = Array.from(model.pickables[0].geometry.getAttribute("color").array);
      expect(colors.every(v => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
      model.dispose();
    }
    expect(Math.abs(heights[0] - heights[1])).toBeLessThan(0.01);
  });
});
