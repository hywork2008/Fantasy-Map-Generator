import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as tanneries } from "@/buildings/medieval/55-dedicated-tanneriesModels";
import { DEDICATED_TANNERY } from "@/buildings/medieval/dedicatedTanneryProfile";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import high from "./models/trade-workshop.dedicated-wet-tannery.high.json";
import low from "./models/trade-workshop.dedicated-wet-tannery.low.json";

const ID = "trade-workshop.dedicated-wet-tannery";
const FAMILY = `medieval.${ID}`;
const LEVELS = ["low", "high"] as const;
const blenderId = (level: string) => `${FAMILY}@${level}#claude-opus-5.5~blender`;
const variantOf = (level: string) => tanneries[0].variants!.find(v => v.id === blenderId(level))!;

describe("Blender wet tannery", () => {
  it("is registered beside the Codex qualities and adopted by CE at both levels", () => {
    for (const level of LEVELS) {
      const ids = MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === level).map(v => v.id);
      expect(ids).toContain(blenderId(level));
      expect(ids).toContain(`${FAMILY}@${level}#codex-gpt-6.1-sol`);
      expect(adoptedVariant(FAMILY, level).id).toBe(blenderId(level));
      expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
    }
    expect(tanneries[0].parts!(blenderId("high"))).toEqual([]);
    expect(tanneries[0].parts!(`${FAMILY}@high#codex-gpt-6.1-sol`).length).toBeGreaterThan(0);
  });

  it.each(LEVELS)("%s fills the 18 x 16 m site inside the declared envelope", level => {
    const model = variantOf(level).create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    const [x0, z0, x1, z1] = DEDICATED_TANNERY.siteXZ;
    expect([box.min.x, box.min.z, box.max.x, box.max.z].map(v => +v.toFixed(3))).toEqual([x0, z0, x1, z1]);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeLessThanOrEqual(DEDICATED_TANNERY.envelope.max[1]);
    model.dispose();
  });

  it.each(LEVELS)("%s keeps every circulation strip clear up to the carrying height", level => {
    const position = variantOf(level).create().pickables[0].geometry.getAttribute("position");
    for (const strip of DEDICATED_TANNERY.circulation) {
      const [a, b, c, d] = strip.rectXZ;
      let blocked = 0;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i),
          y = position.getY(i),
          z = position.getZ(i);
        if (
          x > a + 0.05 &&
          x < c - 0.05 &&
          z > b + 0.05 &&
          z < d - 0.05 &&
          y > 0.25 &&
          y < DEDICATED_TANNERY.handling.movingHeight
        )
          blocked++;
      }
      expect(blocked, strip.id).toBe(0);
    }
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
