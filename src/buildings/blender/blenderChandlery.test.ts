import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as trades } from "@/buildings/medieval/58-town-tradesModels";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { OPUS_TOWN_TRADES } from "@/buildings/medieval/opusTradeProfiles";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import high from "./models/trade-workshop.dedicated-chandlery.high.json";
import low from "./models/trade-workshop.dedicated-chandlery.low.json";

const ID = "trade-workshop.dedicated-chandlery";
const FAMILY = `medieval.${ID}`;
const LEVELS = ["low", "high"] as const;
const PLOT = OPUS_TOWN_TRADES.chandlery;
const blenderId = (level: string) => `${FAMILY}@${level}#claude-opus-5.5~blender`;
const variantOf = (level: string) => trades.find(m => m.id === ID)!.variants!.find(v => v.id === blenderId(level))!;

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

describe("Blender tallow chandler's plot (chandlery)", () => {
  it("is registered beside the Codex and Opus models and adopted by CE at both levels", () => {
    for (const level of LEVELS) {
      const ids = MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === level).map(v => v.id);
      expect(ids).toContain(blenderId(level));
      expect(ids).toContain(`${FAMILY}@${level}#claude-opus-5.5`);
      expect(adoptedVariant(FAMILY, level).id).toBe(blenderId(level));
      expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
    }
  });

  it.each(LEVELS)("%s fills exactly the 12 x 10 m plot under the declared height", level => {
    const model = variantOf(level).create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    expect([box.min.x, box.min.z, box.max.x, box.max.z].map(v => +v.toFixed(3))).toEqual([
      -PLOT.width / 2,
      -PLOT.depth / 2,
      PLOT.width / 2,
      PLOT.depth / 2
    ]);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeLessThanOrEqual(PLOT.height);
    model.dispose();
  });

  it.each(LEVELS)("%s leaves the shop door, the way to the yard and the cart way to the melting house open", level => {
    const [x, , z] = PLOT.entrance.position;
    const half = PLOT.entrance.clearWidth / 2;
    // From the street through the shop door into the shop.
    expect(inside(level, [x - half + 0.05, 0.35, 3.6], [x + half - 0.05, 2.1, z + 0.01])).toBe(0);
    // Out of the back door along the path between the house and the dipping shed.
    expect(inside(level, [-1.15, 0.35, -2.0], [-0.35, 2.1, 1.0])).toBe(0);
    // The cart gate between its swung-back leaves, and on across the yard to the melting house door.
    expect(inside(level, [1.9, 0.1, 2.0], [3.7, 2.0, z + 0.01])).toBe(0);
    expect(inside(level, [1.9, 0.1, -1.45], [2.6, 2.0, 5.0])).toBe(0);
  });

  it.each([
    ["low", low],
    ["high", high]
  ] as const)("%s carries finite normals and baked colours and owns its resources", (level, data) => {
    const model = variantOf(level).create();
    const geometry = model.pickables[0].geometry;
    expect(geometry.getAttribute("position").count).toBe(data.triangles * 3);
    expect(data.triangles).toBeLessThan(level === "low" ? 6000 : 50000);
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
