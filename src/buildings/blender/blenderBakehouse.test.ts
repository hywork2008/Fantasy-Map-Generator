import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as bakehouses } from "@/buildings/medieval/52-dedicated-bakehousesModels";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import high from "./models/trade-workshop.dedicated-bakehouse.high.json";
import low from "./models/trade-workshop.dedicated-bakehouse.low.json";

const ID = "trade-workshop.dedicated-bakehouse";
const FAMILY = `medieval.${ID}`;
const LEVELS = ["low", "high"] as const;
const blenderId = (level: string) => `${FAMILY}@${level}#claude-opus-5.5~blender`;
const variantOf = (level: string) => bakehouses[0].variants!.find(v => v.id === blenderId(level))!;

describe("Blender dedicated bakehouse", () => {
  it("is registered beside the Codex qualities and adopted by CE at both levels", () => {
    for (const level of LEVELS) {
      const ids = MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === level).map(v => v.id);
      expect(ids).toContain(blenderId(level));
      expect(ids).toContain(`${FAMILY}@${level}#codex-gpt-6.1-sol`);
      expect(adoptedVariant(FAMILY, level).id).toBe(blenderId(level));
      expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
      expect(variantOf(level).author).toBe("Claude Opus 5.5");
    }
    // The baked mesh has no parts of its own; the Codex assemblies keep theirs.
    expect(bakehouses[0].parts!(blenderId("high"))).toEqual([]);
    expect(bakehouses[0].parts!(`${FAMILY}@high#codex-gpt-6.1-sol`).length).toBeGreaterThan(0);
  });

  it.each(LEVELS)("%s fills exactly the Codex site rectangle that CE reserves", level => {
    const model = variantOf(level).create();
    const bounds = new THREE.Box3().setFromObject(model.group, true);
    expect(bounds.min.toArray().map(v => +v.toFixed(3))).toEqual([-4.5, 0, -3.5]);
    expect(bounds.max.x).toBeCloseTo(10, 3);
    expect(bounds.max.z).toBeCloseTo(7, 3);
    expect(bounds.max.y).toBeLessThanOrEqual(bakehouses[0].size[2]);
    model.dispose();
  });

  it.each(LEVELS)("%s keeps the way from the main door at x = 0 to the front of the site clear", level => {
    const position = variantOf(level).create().pickables[0].geometry.getAttribute("position");
    let blocked = 0;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      if (Math.abs(x) < 0.5 && z > 3.3 && z < 6.99 && y > 0.2) blocked++;
    }
    expect(blocked).toBe(0);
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
    expect(data.blender).toBe("5.3.1");
    const spies = [geometry, model.pickables[0].material as THREE.Material].map(r => vi.spyOn(r, "dispose"));
    model.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });
});
