import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as smithies } from "@/buildings/medieval/53-dedicated-smithiesModels";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { OPUS_SMITHY } from "@/buildings/medieval/opusTradeProfiles";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import high from "./models/trade-workshop.dedicated-smithy.high.json";
import low from "./models/trade-workshop.dedicated-smithy.low.json";

const ID = "trade-workshop.dedicated-smithy";
const FAMILY = `medieval.${ID}`;
const LEVELS = ["low", "high"] as const;
const blenderId = (level: string) => `${FAMILY}@${level}#claude-opus-5.5~blender`;
const variantOf = (level: string) => smithies.find(m => m.id === ID)!.variants!.find(v => v.id === blenderId(level))!;

describe("Blender smithy", () => {
  it("is registered beside the Codex and Opus smithies and adopted by CE at both levels", () => {
    for (const level of LEVELS) {
      const ids = MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === level).map(v => v.id);
      expect(ids).toContain(blenderId(level));
      expect(ids).toContain(`${FAMILY}@${level}#claude-opus-5.5`);
      expect(adoptedVariant(FAMILY, level).id).toBe(blenderId(level));
      expect(placementDefinition(ID, level)?.variant).toBe(blenderId(level));
    }
  });

  it.each(LEVELS)("%s fills the 10 x 8 m envelope under the Opus smithy's height", level => {
    const model = variantOf(level).create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    expect([box.min.x, box.min.z, box.max.x, box.max.z].map(v => +v.toFixed(3))).toEqual([
      -OPUS_SMITHY.width / 2,
      -OPUS_SMITHY.depth / 2,
      OPUS_SMITHY.width / 2,
      OPUS_SMITHY.depth / 2
    ]);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeLessThan(5.6);
    model.dispose();
  });

  it.each(LEVELS)("%s keeps the way from the road through the open front to the anvil clear", level => {
    const model = variantOf(level).create();
    const geometry = model.pickables[0].geometry,
      position = geometry.getAttribute("position");
    const way = new THREE.Box3(new THREE.Vector3(-0.6, 0.1, -0.4), new THREE.Vector3(0.6, 1.9, OPUS_SMITHY.depth / 2));
    const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(position, i);
    let blocking = 0;
    for (let i = 0; i < position.count; i += 3)
      if (way.intersectsTriangle(new THREE.Triangle(corner(i), corner(i + 1), corner(i + 2)))) blocking++;
    expect(blocking).toBe(0);
    model.dispose();
  });

  it.each([
    ["low", low],
    ["high", high]
  ] as const)("%s carries finite normals and baked colours and owns its resources", (level, data) => {
    const model = variantOf(level).create();
    const geometry = model.pickables[0].geometry;
    expect(geometry.getAttribute("position").count).toBe(data.triangles * 3);
    expect(data.triangles).toBeLessThan(level === "low" ? 3000 : 15000);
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
