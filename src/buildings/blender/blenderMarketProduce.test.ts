import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as stalls } from "@/buildings/medieval/06-market-stallsModels";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import high from "./models/market-produce-stall.high.json";
import low from "./models/market-produce-stall.low.json";

const ID = "market-produce-stall";
const FAMILY = `medieval.${ID}`;
const LEVELS = ["low", "high"] as const;
const blenderId = (level: string) => `${FAMILY}@${level}#claude-opus-5.5~blender`;
const model = () => stalls.find(m => m.id === ID)!;
const variantOf = (level: string) => model().variants!.find(v => v.id === blenderId(level))!;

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

describe("Blender produce stall (market-produce-stall)", () => {
  it("is registered beside the Codex model and adopted by CE at both levels", () => {
    for (const level of LEVELS) {
      const ids = MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === level).map(v => v.id);
      expect(ids).toContain(blenderId(level));
      expect(adoptedVariant(FAMILY, level).id).toBe(blenderId(level));
      expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
    }
  });

  it.each(LEVELS)("%s keeps the 4.6 x 3.5 m pitch under 3 m", level => {
    const built = variantOf(level).create();
    const box = new THREE.Box3().setFromObject(built.group, true);
    expect([box.min.x, box.min.z, box.max.x, box.max.z].map(v => +v.toFixed(2))).toEqual([-2.3, -1.75, 2.3, 1.75]);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeLessThan(3);
    built.dispose();
  });

  it.each(LEVELS)("%s leaves the customer side in front of the board open", level => {
    expect(inside(level, [-1.7, 0.05, 1.5], [1.7, 1.9, 1.76])).toBe(0);
  });

  it.each(LEVELS)("%s still packs away when closed and draws the distant and near market-day stall", level => {
    for (const [activity, detail, empty] of [
      ["closed", "near", true],
      ["market-day", "distant", false],
      ["market-day", "near", false]
    ] as const) {
      const built = model().marketDisplay!.create(blenderId(level), "ochre", activity, detail);
      expect(new THREE.Box3().setFromObject(built.group, true).isEmpty()).toBe(empty);
      built.dispose();
    }
  });

  it.each([
    ["low", low],
    ["high", high]
  ] as const)("%s carries finite normals and baked colours and owns its resources", (level, data) => {
    const built = variantOf(level).create();
    const geometry = built.pickables[0].geometry;
    expect(geometry.getAttribute("position").count).toBe(data.triangles * 3);
    expect(data.triangles).toBeLessThan(level === "low" ? 1200 : 6000);
    for (const name of ["position", "normal", "color"]) {
      const values = Array.from(geometry.getAttribute(name).array);
      expect(values.every(Number.isFinite)).toBe(true);
      if (name === "color") expect(values.every(v => v >= 0 && v <= 1)).toBe(true);
    }
    const spies = [geometry, built.pickables[0].material as THREE.Material].map(r => vi.spyOn(r, "dispose"));
    built.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });
});
