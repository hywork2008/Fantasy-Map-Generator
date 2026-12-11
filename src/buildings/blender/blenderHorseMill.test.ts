import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as mills } from "@/buildings/medieval/61-horse-millsModels";
import { HORSE_MILL } from "@/buildings/medieval/horseMill";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import high from "./models/trade-workshop.dedicated-horse-mill.high.json";
import low from "./models/trade-workshop.dedicated-horse-mill.low.json";

const ID = "trade-workshop.dedicated-horse-mill";
const FAMILY = `medieval.${ID}`;
const LEVELS = ["low", "high"] as const;
const blenderId = (level: string) => `${FAMILY}@${level}#claude-opus-5.5~blender`;
const variantOf = (level: string) => mills[0].variants!.find(v => v.id === blenderId(level))!;
/** The upright shaft and the sweep's reach in horseMill.py (assets-src/models/horsemill.py). */
const SHAFT = [-1, -0.8] as const;
const SWEEP = 3.6;

function positions(level: string) {
  const model = variantOf(level).create();
  const position = model.pickables[0].geometry.getAttribute("position");
  const points = Array.from({ length: position.count }, (_, i) => [
    position.getX(i),
    position.getY(i),
    position.getZ(i)
  ]);
  model.dispose();
  return points;
}

describe("Blender horse mill", () => {
  it("is registered beside the Opus qualities and adopted by CE at both levels", () => {
    for (const level of LEVELS) {
      const ids = MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === level).map(v => v.id);
      expect(ids).toContain(blenderId(level));
      expect(ids).toContain(`${FAMILY}@${level}#claude-opus-5.5`);
      expect(adoptedVariant(FAMILY, level).id).toBe(blenderId(level));
      expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
    }
    expect(mills[0].parts!(blenderId("high"))).toEqual([]);
    expect(mills[0].parts!(`${FAMILY}@high#claude-opus-5.5`).length).toBeGreaterThan(0);
  });

  it.each(LEVELS)("%s keeps the placed envelope of the 12 x 11 m house", level => {
    const model = variantOf(level).create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    expect([box.min.x, box.min.z, box.max.x, box.max.z].map(v => +v.toFixed(2))).toEqual([-6.3, -6.1, 6.3, 5.87]);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeLessThan(7.5);
    model.dispose();
  });

  it.each(LEVELS)("%s leaves the cart door and the horses' ring clear", level => {
    const [dx0, dx1] = [-HORSE_MILL.main.clearWidth / 2, HORSE_MILL.main.clearWidth / 2];
    const doorZ = HORSE_MILL.main.position[2];
    const inDoor = positions(level).filter(
      ([x, y, z]) => x > dx0 + 0.05 && x < dx1 - 0.05 && y > 0.1 && y < 2.2 && z > doorZ - 0.6 && z < doorZ + 0.3
    );
    expect(inDoor).toEqual([]);
    // Above the sweeps and under the beams, the ring the horses walk is open.
    const inRing = positions(level).filter(([x, y, z]) => {
      const r = Math.hypot(x - SHAFT[0], z - SHAFT[1]);
      return r > SWEEP - 0.45 && r < SWEEP + 0.4 && y > 1.3 && y < 2.0;
    });
    expect(inRing).toEqual([]);
  });

  it.each([
    ["low", low],
    ["high", high]
  ] as const)("%s carries finite normals and baked colours and owns its resources", (level, data) => {
    const model = variantOf(level).create();
    const geometry = model.pickables[0].geometry;
    expect(geometry.getAttribute("position").count).toBe(data.triangles * 3);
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
