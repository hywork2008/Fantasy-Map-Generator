import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { WELL_VARIANTS } from "@/buildings/siteVariants";
import { MEDIEVAL_WELL } from "@/buildings/wells/medievalWell";
import { adoptedVariant } from "@/city3d/adoption";
import { createTownWells } from "@/city3d/three/wellMeshes";
import data from "./models/well.medieval.json";

const FAMILY = "well.medieval";
const ID = `${FAMILY}@default#claude-opus-5.5~blender`;
const variant = () => WELL_VARIANTS.find(v => v.id === ID)!;

describe("Blender town well", () => {
  it("is registered beside the Codex wells and adopted by CE", () => {
    const ids = WELL_VARIANTS.filter(v => v.family === FAMILY).map(v => v.id);
    expect(ids).toContain(ID);
    expect(ids).toContain(`${FAMILY}@default#codex-gpt-6.1-sol`);
    expect(adoptedVariant(FAMILY, "default").id).toBe(ID);
    expect(variant().author).toBe("Claude Opus 5.5");
    const wells = createTownWells([{ id: "w", point: [0, 0] }]);
    const drawn: string[] = [];
    wells.group.traverse(o => drawn.push(...((o.userData.modelVariants as string[] | undefined) ?? [])));
    expect(drawn).toContain(ID);
  });

  it("stands on the ground inside the Codex well's footprint and height, centred on the shaft", () => {
    const model = variant().create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeLessThanOrEqual(MEDIEVAL_WELL.height);
    expect(box.max.x - box.min.x).toBeLessThanOrEqual(MEDIEVAL_WELL.width);
    expect(box.max.z - box.min.z).toBeLessThanOrEqual(MEDIEVAL_WELL.depth);
    for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) expect(Math.abs(v)).toBeLessThan(1.9);
    model.dispose();
  });

  it("leaves the shaft open: nothing but the hanging bucket and its rope stands over it below the windlass drum", () => {
    const position = variant().create().pickables[0].geometry.getAttribute("position");
    let blocked = 0;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const r = Math.hypot(x, z);
      const bucket = Math.hypot(x - 0.22, z - 0.17) < 0.2;
      if (r < 0.55 && y > 0.1 && y < 1.0 && !bucket) blocked++;
    }
    expect(blocked).toBe(0);
  });

  it("carries finite normals and baked colours and owns its resources", () => {
    const model = variant().create();
    const geometry = model.pickables[0].geometry;
    expect(geometry.getAttribute("position").count).toBe(data.triangles * 3);
    expect(data.triangles).toBeLessThan(6000);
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
