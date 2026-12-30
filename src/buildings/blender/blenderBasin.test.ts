import * as THREE from "three";
import { expect, it } from "vitest";
import { adoptedVariant } from "@/city3d/adoption";

it("adopts the Blender public basin within the earlier 3.4 m and 2.5 m, standing on the ground", () => {
  const variant = adoptedVariant("well.publicBasin", "default");
  expect(variant.id).toBe("well.publicBasin@default#claude-opus-5.5~blender");
  const model = variant.create();
  const box = new THREE.Box3().setFromObject(model.group, true);
  expect(box.min.y).toBeCloseTo(0, 3);
  expect(box.max.y).toBeLessThanOrEqual(2.5);
  expect(box.max.x - box.min.x).toBeLessThanOrEqual(3.4);
  expect(box.max.z - box.min.z).toBeLessThanOrEqual(3.4);
  model.dispose();
});
