import * as THREE from "three";
import { expect, it } from "vitest";
import { POST_MILL } from "@/buildings/mills/postMill";
import { TOWER_MILL } from "@/buildings/mills/towerMill";
import { adoptedVariant } from "@/city3d/adoption";

it.each([
  ["object.postMill", POST_MILL],
  ["object.towerMill", TOWER_MILL]
] as const)("adopts the Blender %s, its sails turning clear of the ground and the body", (family, spec) => {
  const variant = adoptedVariant(family, "default");
  expect(variant.id).toBe(`${family}@default#claude-opus-5.5~blender`);
  const model = variant.create();
  const rotor = model.group.getObjectByName("sail-assembly")!;
  expect(rotor.position.y).toBe(spec.hubHeight);
  const body = model.group.children[0];
  for (let angle = 0; angle < Math.PI / 2; angle += Math.PI / 12) {
    rotor.rotation.z = angle;
    model.group.updateMatrixWorld(true);
    const all = new THREE.Box3().setFromObject(model.group, true);
    const sweep = new THREE.Box3().setFromObject(rotor, true);
    expect(all.min.y).toBeCloseTo(0, 3);
    expect(all.max.y).toBeLessThanOrEqual(spec.height);
    expect(all.max.x - all.min.x).toBeLessThanOrEqual(spec.width);
    expect(all.max.z - all.min.z).toBeLessThanOrEqual(spec.depth);
    expect(sweep.min.y).toBeGreaterThan(0.5);
    // The sails turn in front of the body: nothing of the body stands in their plane.
    expect(sweep.min.z).toBeGreaterThan(new THREE.Box3().setFromObject(body, true).max.z - 0.4);
  }
  model.dispose();
});
