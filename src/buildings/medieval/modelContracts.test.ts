import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { TREE_SPECIES } from "@/buildings/landscape/trees";
import { meshProjection } from "@/buildings/meshProjection";
import type { MedievalModel } from "./modelKit";

/** Landscape trees bury their roots this deep (borealTrees.test.ts, coniferTreeLod.test.ts). */
const TREE_ROOT_DEPTH = 0.35;
/** Groups of landscape trees placed inside other models, such as the abbey's lime. */
const TREE_GROUP_NAMES = new Set(["small-leaved-lime", "european-yew"]);

/** Lowest point of the built parts, leaving out landscape trees whose roots go below ground. */
function builtMinY(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  let min = Infinity;
  const visit = (object: THREE.Object3D) => {
    if (TREE_GROUP_NAMES.has(object.name)) return;
    if ((object as THREE.Mesh).isMesh) min = Math.min(min, new THREE.Box3().setFromObject(object, true).min.y);
    for (const child of object.children) visit(child);
  };
  visit(root);
  return min;
}

const modules = import.meta.glob<{ models: MedievalModel[] }>("./*Models.ts", { eager: true });
const requested = process.env.MEDIEVAL_MODEL_TASK?.split(",").map(Number);
const models = Object.values(modules)
  .flatMap(module => module.models)
  .filter(model => !requested || requested.includes(model.task));
const treeIds = new Set(TREE_SPECIES.map(species => species.replaceAll("_", "-")));
expect(models.length).toBeGreaterThan(0);
describe.each(models)("$id", definition => {
  it("has finite, pickable, grounded geometry inside the declared meter envelope and valid drawings", () => {
    const model = definition.create();
    const bounds = new THREE.Box3().setFromObject(model.group, true);
    const size = bounds.getSize(new THREE.Vector3());
    if (treeIds.has(definition.id)) {
      // Landscape trees: buried roots, and the envelope tolerances of their own tests.
      expect(bounds.min.y).toBeCloseTo(-TREE_ROOT_DEPTH, 3);
      expect(size.x / definition.size[0]).toBeLessThan(1.2);
      expect(size.z / definition.size[1]).toBeLessThan(1.2);
      expect(bounds.max.y / definition.size[2]).toBeLessThan(1.08);
    } else {
      // Built parts stand on Y=0; a landscape tree inside the model may reach down to its roots.
      const built = builtMinY(model.group);
      expect(Math.abs(built)).toBeLessThan(0.0001);
      expect(bounds.min.y).toBeGreaterThanOrEqual(-TREE_ROOT_DEPTH - 0.0001);
      expect(size.x).toBeLessThanOrEqual(definition.size[0] + 0.0001);
      expect(size.z).toBeLessThanOrEqual(definition.size[1] + 0.0001);
      expect(bounds.max.y).toBeLessThanOrEqual(definition.size[2] + 0.0001);
    }
    // A slab or continuous boundary may legitimately be a single rendered mesh.
    expect(model.pickables.length).toBeGreaterThan(0);
    for (const mesh of model.pickables)
      expect(Array.from(mesh.geometry.getAttribute("position").array).every(Number.isFinite)).toBe(true);
    for (const view of ["side", "top"] as const) {
      const drawing = meshProjection(model, view);
      expect(drawing).toContain("<path");
      expect(drawing).not.toMatch(/NaN|Infinity|undefined/);
    }
    model.dispose();
  });
  it("owns its resources and disposes each rendered geometry and material exactly once", () => {
    const model = definition.create(),
      other = definition.create();
    const resources = new Set<THREE.BufferGeometry | THREE.Material>();
    for (const mesh of model.pickables) {
      resources.add(mesh.geometry);
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) resources.add(material);
    }
    const spies = [...resources].map(resource => vi.spyOn(resource, "dispose"));
    const otherDispose = vi.spyOn(other.pickables[0].geometry, "dispose");
    model.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(otherDispose).not.toHaveBeenCalled();
    other.dispose();
  });
});
