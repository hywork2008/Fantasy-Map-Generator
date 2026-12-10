import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as breweries } from "@/buildings/medieval/15-breweriesModels";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import footprints from "../placementFootprints.json";
import high from "./models/ale-brewhouse.high.json";
import low from "./models/ale-brewhouse.low.json";

const ID = "ale-brewhouse";
const FAMILY = `medieval.${ID}`;
const LEVELS = ["low", "high"] as const;
const blenderId = (level: string) => `${FAMILY}@${level}#claude-opus-5.5~blender`;
const ale = breweries.find(model => model.id === ID)!;
const variantOf = (level: string) => ale.variants!.find(v => v.id === blenderId(level))!;

describe("Blender ale brewhouse", () => {
  it("is registered beside the Codex qualities and adopted by CE at both levels", () => {
    for (const level of LEVELS) {
      const ids = MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === level).map(v => v.id);
      expect(ids).toContain(blenderId(level));
      expect(ids).toContain(`${FAMILY}@${level}#codex-gpt-6.1-sol`);
      expect(adoptedVariant(FAMILY, level).id).toBe(blenderId(level));
      expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
      expect(variantOf(level).author).toBe("Claude Opus 5.5");
    }
    expect(ale.parts!(blenderId("high"))).toEqual([]);
    expect(ale.parts!(`${FAMILY}@high#codex-gpt-6.1-sol`).length).toBeGreaterThan(0);
  });

  it.each(LEVELS)(
    "%s fills exactly the site rectangle CE reserves for the brewhouse, under its declared height",
    level => {
      const model = variantOf(level).create();
      const bounds = new THREE.Box3().setFromObject(model.group, true);
      const site = footprints[`${ID}:${level}` as keyof typeof footprints];
      expect(bounds.min.x).toBeCloseTo(site.centerX - site.halfX, 2);
      expect(bounds.max.x).toBeCloseTo(site.centerX + site.halfX, 2);
      expect(bounds.min.z).toBeCloseTo(site.centerZ - site.halfZ, 2);
      expect(bounds.max.z).toBeCloseTo(site.centerZ + site.halfZ, 2);
      expect(bounds.min.y).toBeCloseTo(0, 3);
      expect(bounds.max.y).toBeLessThanOrEqual(ale.size[2]);
      model.dispose();
    }
  );

  it.each(LEVELS)("%s keeps the way from the main door at x = -2 to the front of the site clear", level => {
    const position = variantOf(level).create().pickables[0].geometry.getAttribute("position");
    let blocked = 0;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      if (Math.abs(x + 2) < 0.5 && z > 1.85 && z < 3.49 && y > 0.2) blocked++;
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
