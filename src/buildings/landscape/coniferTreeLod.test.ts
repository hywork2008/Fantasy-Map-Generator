import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { adoptedTree } from "@/city3d/adoption";
import { createBvPrototypeCache } from "@/city3d/three/bvInstances";
import { TREE_QUALITIES } from "./treeQuality";
import type { TreeSpecies } from "./treeSpecies";

const GARDEN: ReadonlySet<TreeSpecies> = new Set([
  "mediterranean_cypress",
  "oriental_evergreen",
  "sacred_bodhi_and_fig",
  "peaceful_willow"
]);

it.each([
  "western_red_cedar",
  "silver_fir",
  "date_palm",
  "umbrella_thorn",
  "saxaul",
  "tamarisk",
  "olive",
  "kapok",
  "red_mangrove",
  "black_alder",
  "rowan",
  "canary_pine",
  "mediterranean_cypress",
  "oriental_evergreen",
  "sacred_bodhi_and_fig",
  "peaceful_willow"
] as const)("keeps %s tier envelopes grounded, finite and owned independently", species => {
  const reference = adoptedTree(species, "ultra").create();
  const envelope = new THREE.Box3().setFromObject(reference.group).getSize(new THREE.Vector3());
  reference.dispose();
  for (const quality of TREE_QUALITIES) {
    const variant = adoptedTree(species, quality);
    // CE adopts Blender trees except in the garden species; without a renderer they build the tree they replaced.
    const garden = GARDEN.has(species);
    expect(variant.author).toBe(
      !garden ? "Claude Opus 5.6" : quality === "ultra" ? "Claude Opus 5.5" : "Codex GPT-6.1 Sol"
    );
    const model = variant.create();
    const bounds = new THREE.Box3().setFromObject(model.group);
    const size = bounds.getSize(new THREE.Vector3());
    expect(bounds.min.y).toBeCloseTo(-0.35, 3);
    expect(size.y / envelope.y).toBeGreaterThan(0.92);
    expect(size.y / envelope.y).toBeLessThan(1.08);
    for (const axis of ["x", "z"] as const) {
      expect(size[axis] / envelope[axis]).toBeGreaterThan(0.8);
      expect(size[axis] / envelope[axis]).toBeLessThan(1.2);
    }
    const resources = new Set<THREE.BufferGeometry | THREE.Material>();
    for (const mesh of model.pickables) {
      resources.add(mesh.geometry);
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) resources.add(material);
      for (const name of ["position", "normal"]) {
        expect([...mesh.geometry.getAttribute(name).array].every(Number.isFinite)).toBe(true);
      }
    }
    const frees = [...resources].map(resource => vi.spyOn(resource, "dispose"));
    model.dispose();
    for (const free of frees) expect(free).toHaveBeenCalledOnce();
  }
});

it.each([
  "western_red_cedar",
  "silver_fir",
  "date_palm",
  "umbrella_thorn",
  "saxaul",
  "tamarisk",
  "olive",
  "kapok",
  "red_mangrove",
  "black_alder",
  "rowan",
  "canary_pine",
  "mediterranean_cypress",
  "oriental_evergreen",
  "sacred_bodhi_and_fig",
  "peaceful_willow"
] as const)("retains fitted %s canopy normals and colors in the actual CE prototype", species => {
  const variant = adoptedTree(species, "medium");
  const source = variant.create();
  const cache = createBvPrototypeCache();
  const lease = cache.acquire({ id: variant.id, create: variant.create })!;
  expect(lease.material.side).toBe(THREE.DoubleSide);
  for (const name of ["normal", "color"] as const) {
    const expected = Float32Array.from(source.pickables.flatMap(mesh => [...mesh.geometry.getAttribute(name).array]));
    const actual = lease.geometry.getAttribute(name).array;
    expect(actual.length).toBe(expected.length);
    // Baking transforms and renormalizes normals; Float32 round-off must not count as lost shading.
    const error = expected.reduce((max, value, index) => Math.max(max, Math.abs(value - actual[index])), 0);
    expect(error).toBeLessThan(1e-6);
  }
  const free = vi.spyOn(lease.geometry, "dispose");
  source.dispose();
  lease.release();
  lease.release();
  expect(free).toHaveBeenCalledOnce();
  expect(cache.size).toBe(0);
});

it.each(["low", "medium"] as const)("retains mangrove prop-root footprints at %s detail", quality => {
  const source = adoptedTree("red_mangrove", "ultra").create();
  const reduced = adoptedTree("red_mangrove", quality).create();
  const footprint = (model: typeof source) => {
    const vertices = model.pickables[0].geometry.getAttribute("position");
    const points: THREE.Vector2[] = [];
    for (let i = 0; i < vertices.count; i++)
      if (vertices.getY(i) < -0.3) points.push(new THREE.Vector2(vertices.getX(i), vertices.getZ(i)));
    return points;
  };
  try {
    const reference = footprint(source),
      actual = footprint(reduced);
    expect(reference.length).toBeGreaterThan(13);
    expect(actual.length).toBeGreaterThan(13);
    for (const point of reference) expect(Math.min(...actual.map(other => point.distanceTo(other)))).toBeLessThan(0.12);
  } finally {
    source.dispose();
    reduced.dispose();
  }
});
