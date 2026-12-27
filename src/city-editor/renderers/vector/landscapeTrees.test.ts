import * as THREE from "three";
import { expect, it } from "vitest";
import { createVectorLandscapeTrees } from "./landscapeTrees";

it("draws backyard trees by distance at their saved place and size, relative to the scene's origin", () => {
  const tree = (id: string, y: number) => ({
      id,
      ownerId: "cell",
      point: [100, y] as [number, number],
      radiusMeters: 2.5,
      heightMeters: 5,
      angleRadians: 0,
      species: "domestic_apple" as const,
      elevationMeters: 12
    }),
    trees = createVectorLandscapeTrees([tree("near", 212), tree("far", 900)], [100, 200], 10),
    camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
  camera.position.set(0, 5, 0);
  camera.lookAt(0, 5, -1);
  trees.update(camera, 720);
  const drawn = new Map<string, THREE.Matrix4>();
  trees.group.traverseVisible(object => {
    if (!(object instanceof THREE.InstancedMesh) || !object.count) return;
    const matrix = new THREE.Matrix4();
    object.getMatrixAt(0, matrix);
    drawn.set(object.userData.treeQuality, matrix);
  });
  expect([...drawn.keys()].sort()).toEqual(["low", "ultra"]);
  const near = drawn.get("ultra")!;
  const place = new THREE.Vector3().setFromMatrixPosition(near),
    scale = new THREE.Vector3().setFromMatrixScale(near);
  expect(place.x).toBeCloseTo(0);
  expect(place.y).toBeCloseTo(2.05);
  expect(place.z).toBeCloseTo(-12);
  // Prototypes have a crown of radius 1 and stand ten metres high.
  expect(scale.x).toBeCloseTo(2.5);
  expect(scale.y).toBeCloseTo(0.5);
  trees.dispose();
});
