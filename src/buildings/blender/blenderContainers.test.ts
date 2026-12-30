import * as THREE from "three";
import { expect, it } from "vitest";
import { adoptedVariant } from "@/city3d/adoption";

it.each([
  ["container.barrel-closed", [0.76, 1.02, 0.76]],
  ["container.crate-closed", [0.92, 0.72, 0.68]]
] as const)("adopts the Blender %s at the earlier size", (family, size) => {
  const variant = adoptedVariant(family, "default");
  expect(variant.id).toBe(`${family}@default#claude-opus-5.5~blender`);
  const model = variant.create();
  const box = new THREE.Box3().setFromObject(model.group, true);
  const got = box.getSize(new THREE.Vector3()).toArray();
  for (const [i, v] of got.entries()) expect(Math.abs(v - size[i])).toBeLessThan(0.03);
  expect(box.min.y).toBeCloseTo(0, 3);
  model.dispose();
});
