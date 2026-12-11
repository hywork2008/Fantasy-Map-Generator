import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { models as graves } from "@/buildings/medieval/19-grave-markersModels";
import { MEDIEVAL_VARIANTS } from "@/buildings/medieval/medievalVariants";
import { adoptedVariant } from "@/city3d/adoption";
import { createTownOpenSpaces } from "@/city3d/three/openSpaceMeshes";
import data from "./models/plain-stone-grave-marker.json";

const FAMILY = "medieval.plain-stone-grave-marker";
const ID = `${FAMILY}@default#claude-opus-5.5~blender`;

describe("Blender plain stone grave marker", () => {
  it("is registered beside the Codex default and adopted by CE", () => {
    const defaults = MEDIEVAL_VARIANTS.filter(v => v.family === FAMILY && v.level === "default").map(v => v.id);
    expect(defaults).toContain(ID);
    expect(defaults).toContain(`${FAMILY}@default#codex-gpt-6.1-sol`);
    expect(adoptedVariant(FAMILY, "default").id).toBe(ID);
    expect(graves[0].variants!.find(v => v.id === ID)?.author).toBe("Claude Opus 5.5");
  });

  it("stands on the ground inside the declared envelope, close to the churchyard plot it is scaled to", () => {
    const variant = graves[0].variants!.find(v => v.id === ID)!;
    const model = variant.create();
    const bounds = new THREE.Box3().setFromObject(model.group, true),
      size = bounds.getSize(new THREE.Vector3());
    expect(bounds.min.y).toBeCloseTo(0, 3);
    const [width, depth, height] = graves[0].size;
    expect(size.x).toBeLessThanOrEqual(width);
    expect(size.z).toBeLessThanOrEqual(depth);
    expect(size.y).toBeLessThanOrEqual(height);
    // openSpaceSites scales headstones to a 0.8 x 1.3 m plot: keep the stretch near uniform.
    expect(0.8 / size.x).toBeGreaterThan(0.9);
    expect(0.8 / size.x).toBeLessThan(1.3);
    expect(1.3 / size.z).toBeGreaterThan(0.85);
    expect(1.3 / size.z).toBeLessThan(1.15);
    // The headstone stands at the head (-Z) and is taller than the footstone at the foot (+Z).
    const top = (z0: number, z1: number) => {
      const p = model.pickables[0].geometry.getAttribute("position");
      let y = 0;
      for (let i = 0; i < p.count; i++) if (p.getZ(i) >= z0 && p.getZ(i) <= z1) y = Math.max(y, p.getY(i));
      return y;
    };
    expect(top(-1, -0.4)).toBeGreaterThan(0.8);
    expect(top(0.55, 1)).toBeLessThan(0.3);
    model.dispose();
  });

  it("carries finite normals and baked colours for every vertex and owns its resources", () => {
    const model = graves[0].variants!.find(v => v.id === ID)!.create();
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

  it("is what churchyards draw for their headstones", () => {
    const spaces = createTownOpenSpaces(
      {
        surfaces: [],
        sites: [
          { model: "headstone", point: [0, 0], angle: 0, width: 0.8, depth: 1.3 },
          { model: "headstone", point: [2, 0], angle: 0, width: 0.8, depth: 1.3 }
        ]
      } as unknown as Parameters<typeof createTownOpenSpaces>[0],
      undefined,
      false
    );
    const meshes: THREE.InstancedMesh[] = [];
    spaces.group.traverse(o => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) meshes.push(o as THREE.InstancedMesh);
    });
    const headstones = meshes.filter(m => m.name === "headstone-instances");
    expect(headstones).toHaveLength(1);
    expect(headstones[0].count).toBe(2);
    expect(headstones[0].userData.modelVariants).toEqual([ID]);
    expect(headstones[0].geometry.getAttribute("color")).toBeDefined();
    spaces.dispose();
  });
});
