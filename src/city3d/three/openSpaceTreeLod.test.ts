import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { drawableTree, sceneVariants } from "@/city3d/adoption";
import { createTownOpenSpaces } from "./openSpaceMeshes";

function camera() {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
  camera.position.set(0, 6, 0);
  camera.lookAt(0, 6, -1);
  return camera;
}
function trees(group: THREE.Group) {
  const counts = new Map<string, number>();
  group.traverseVisible(object => {
    if (object instanceof THREE.InstancedMesh && object.count)
      counts.set(object.userData.treeQuality, (counts.get(object.userData.treeQuality) ?? 0) + object.count);
  });
  return counts;
}

it.each([
  "sacred_yew",
  "mediterranean_cypress",
  "oriental_evergreen",
  "sacred_bodhi_and_fig",
  "peaceful_willow"
] as const)("uses registered pixel LOD for %s without a biome-specific opt-in", species => {
  const model = createTownOpenSpaces({
    surfaces: [],
    sites: [{ model: species, point: [0, 500], height: 10, radius: 4, angle: 0 }]
  });
  try {
    const c = camera();
    model.update(c, 720);
    expect(trees(model.group).get("low")).toBe(1);
    c.zoom = 10;
    c.updateProjectionMatrix();
    model.update(c, 720);
    expect(trees(model.group).get("high")).toBe(1);
    expect(model.group.getObjectByName(`${species}-instances`)).toBeUndefined();
  } finally {
    model.dispose();
  }
});

it("keeps a churchyard tree's own proportions where no crown was planned, and no wider than its place", () => {
  const radiusOf = (species: "mediterranean_cypress" | "sacred_bodhi_and_fig") => {
    const model = createTownOpenSpaces({ surfaces: [], sites: [{ model: species, point: [0, 30], angle: 0 }] });
    model.update(camera(), 720);
    const matrix = new THREE.Matrix4();
    model.group.traverseVisible(object => {
      if (object instanceof THREE.InstancedMesh && object.count) object.getMatrixAt(0, matrix);
    });
    model.dispose();
    return new THREE.Vector3().setFromMatrixScale(matrix).x;
  };
  expect(radiusOf("mediterranean_cypress")).toBeCloseTo(1.16, 1);
  expect(radiusOf("sacred_bodhi_and_fig")).toBeCloseTo(4, 5);
});

it("draws four camera-distance tiers together, culls off-screen trees and switches on camera movement without rebuilding surfaces", () => {
  const model = createTownOpenSpaces({
    surfaces: [],
    sites: [30, 100, 300, 1000, -100].map(distance => ({
      model: "garden_parkland",
      point: [0, distance],
      radius: 4,
      angle: 0
    }))
  });
  const c = camera();
  model.update(c, 720);
  expect([...trees(model.group).entries()].sort()).toEqual([
    ["high", 1],
    ["low", 1],
    ["medium", 1],
    ["ultra", 1]
  ]);
  expect(sceneVariants(model.group)).toEqual(
    ["low", "medium", "high", "ultra"].map(quality => drawableTree("garden_parkland", quality).variant.id).sort()
  );
  const residentGroups = [...model.group.children];
  const resources = new Set<THREE.BufferGeometry | THREE.Material>();
  model.group.traverse(object => {
    if (object instanceof THREE.Mesh) {
      resources.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material])
        resources.add(material);
    }
  });
  const spies = [...resources].map(resource => vi.spyOn(resource, "dispose"));
  expect(model.update(c, 720)).toBe(false);
  c.zoom = 4;
  c.updateProjectionMatrix();
  model.update(c, 720);
  expect(trees(model.group).get("low")).toBe(1);
  c.position.z = 70;
  model.update(c, 720);
  expect(trees(model.group).get("ultra") ?? 0).toBe(0);
  expect(trees(model.group).get("medium")).toBe(2);
  expect(model.group.children).toEqual(residentGroups);
  c.lookAt(0, 6, c.position.z + 1);
  model.update(c, 720);
  expect([...trees(model.group).values()].reduce((a, b) => a + b, 0)).toBe(1);
  model.dispose();
  model.dispose();
  for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
});
