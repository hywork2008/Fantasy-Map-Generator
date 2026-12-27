import * as THREE from "three";
import { expect, it } from "vitest";
import { createOpaqueCanvas } from "@/city3d/three/opaqueCanvas";
import { createCityLayers } from "./cityLayers";

it("keeps the triangle over the view out of the shadows and their bounds", () => {
  const scene = new THREE.Scene(),
    ground = new THREE.Mesh(new THREE.CircleGeometry(20, 8), new THREE.MeshLambertMaterial()),
    house = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshLambertMaterial()),
    canvas = createOpaqueCanvas();
  house.position.set(100, 1, 100);
  scene.add(ground, canvas.mesh, house);
  const bounds = createCityLayers(scene, ground, () => {}).castShadows();
  expect(house.castShadow).toBe(true);
  expect(canvas.mesh.castShadow).toBe(false);
  expect(bounds.min.toArray()).toEqual([99, 0, 99]);
  canvas.dispose();
});
