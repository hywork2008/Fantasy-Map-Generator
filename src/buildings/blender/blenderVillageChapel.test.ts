import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as churches } from "@/buildings/medieval/14-parish-churchesModels";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { placementDefinition, placementEntrances, placementFootprint } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import high from "./models/village-chapel.high.json";
import low from "./models/village-chapel.low.json";

const ID = "village-chapel";
const FAMILY = `medieval.${ID}`;
const LEVELS = ["low", "high"] as const;
const blenderId = (level: string) => `${FAMILY}@${level}#claude-opus-5.5~blender`;
const variantOf = (level: string) => churches.find(m => m.id === ID)!.variants!.find(v => v.id === blenderId(level))!;

/** Vertices inside a box [x0, y0, z0]..[x1, y1, z1] of the model. */
function inside(level: string, lo: number[], hi: number[]) {
  const position = variantOf(level).create().pickables[0].geometry.getAttribute("position");
  let n = 0;
  for (let i = 0; i < position.count; i++) {
    const p = [position.getX(i), position.getY(i), position.getZ(i)];
    if (p.every((v, k) => v > lo[k] && v < hi[k])) n++;
  }
  return n;
}

describe("Blender village chapel", () => {
  it("is registered beside the Codex chapel and adopted by CE at every level", () => {
    for (const level of [...LEVELS, "default"]) {
      const ids = MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === level).map(v => v.id);
      expect(ids).toContain(blenderId(level));
      expect(adoptedVariant(FAMILY, level).id).toBe(blenderId(level));
    }
    for (const level of LEVELS) expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
  });

  it.each(LEVELS)("%s stays within the earlier chapel's plan and height, standing on the ground", level => {
    const model = variantOf(level).create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeLessThanOrEqual(7.73);
    expect(box.max.x - box.min.x).toBeLessThanOrEqual(11.45);
    expect(box.max.z - box.min.z).toBeLessThanOrEqual(6.2);
    model.dispose();
  });

  it.each(LEVELS)("%s has a door where CE puts the outside stair on the south side", level => {
    const footprint = placementFootprint(ID, level)!;
    const [entrance] = placementEntrances(ID, level);
    const x = footprint.centerX + entrance.local[0];
    // The doorway's recess in front of the leaf, 0.22 m deep into the 0.6 m south wall (the iron handle stands 0.14 m off the leaf).
    expect(inside(level, [x - 0.45, 0.4, 2.36], [x + 0.45, 1.9, 2.49])).toBe(0);
    // And the west door, facing the approach (front axis -x).
    expect(inside(level, [-3.99, 0.4, -0.5], [-3.86, 1.9, 0.5])).toBe(0);
  });

  it.each([
    ["low", low],
    ["high", high]
  ] as const)("%s carries finite normals and baked colours and owns its resources", (level, data) => {
    const model = variantOf(level).create();
    const geometry = model.pickables[0].geometry;
    expect(geometry.getAttribute("position").count).toBe(data.triangles * 3);
    expect(data.triangles).toBeLessThan(level === "low" ? 3000 : 30000);
    for (const name of ["position", "normal", "color"]) {
      const values = Array.from(geometry.getAttribute(name).array);
      expect(values.every(Number.isFinite)).toBe(true);
      if (name === "color") expect(values.every(v => v >= 0 && v <= 1)).toBe(true);
    }
    const spies = [geometry, model.pickables[0].material as THREE.Material].map(r => vi.spyOn(r, "dispose"));
    model.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });
});
