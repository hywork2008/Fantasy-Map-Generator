import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CEMETERY_VARIANTS } from "@/buildings/siteVariants";
import { adoptedVariant } from "@/city3d/adoption";

const FAMILY = "cemetery.high_stone_wall";
const ID = `${FAMILY}@default#claude-opus-5.5~blender`;
const variant = () => CEMETERY_VARIANTS.find(v => v.id === ID)!;

describe("Blender churchyard wall", () => {
  it("is registered beside the Codex wall and adopted by CE", () => {
    const ids = CEMETERY_VARIANTS.filter(v => v.family === FAMILY).map(v => v.id);
    expect(ids).toContain(ID);
    expect(ids.length).toBeGreaterThan(1);
    expect(adoptedVariant(FAMILY, "default").id).toBe(ID);
    expect(variant().author).toBe("Claude Opus 5.5");
  });

  it("is one 4 m module standing on the ground, ends flush so modules meet without a gap", () => {
    const model = variant().create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.x - box.min.x).toBeCloseTo(4, 3);
    expect(box.max.y).toBeGreaterThan(2);
    expect(box.max.y).toBeLessThan(2.4);
    expect(box.max.z - box.min.z).toBeLessThan(0.8);
    model.dispose();
  });

  it("has vertex colours of weathered stone, not raw white or black", () => {
    const model = variant().create();
    const colour = model.pickables[0].geometry.getAttribute("color");
    expect(colour).toBeDefined();
    let sum = 0;
    for (let i = 0; i < colour.count; i++) sum += colour.getX(i) + colour.getY(i) + colour.getZ(i);
    const mean = sum / colour.count / 3;
    expect(mean).toBeGreaterThan(0.05);
    expect(mean).toBeLessThan(0.8);
    model.dispose();
  });
});
