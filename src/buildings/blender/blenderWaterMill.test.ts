import * as THREE from "three";
import { expect, it } from "vitest";
import { createBlenderWaterMill } from "@/buildings/mills/blenderWaterMill";
import { LOW_BANK_WATER_MILLS } from "@/buildings/mills/waterMill";
import { adoptedVariant } from "@/city3d/adoption";

it.each(LOW_BANK_WATER_MILLS.map(spec => spec.id))("adopts the Blender %s", id => {
  expect(adoptedVariant(`object.${id}`, "default").id).toBe(`object.${id}@default#claude-opus-5.5~blender`);
});

it("fits the wheel, race and sluice to the bank, the wheel and the flow CE gives", () => {
  const spec = LOW_BANK_WATER_MILLS.find(item => item.flow === -1 && item.bankDrop > 0.5)!;
  const model = createBlenderWaterMill(spec, {
    bankDrop: 1.1,
    immersion: 0.35,
    wheelRadius: 2.2,
    wheelWidth: 1.5,
    wheelCenter: { x: 0.8, z: 4.6 }
  });
  model.group.updateMatrixWorld(true);
  const named = (name: string) => model.group.getObjectByName(name)!;
  const [house, wheel, shaft, sluice] = ["mill-house", "waterwheel-assembly", "wheel-axle", "low-sluice-gate"].map(
    named
  );
  const box = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object, true);
  // The wheel: 2.2 m radius, 1.5 m wide, its foot 0.35 m into the water 1.1 m below the bank.
  const w = box(wheel);
  expect(w.max.y - w.min.y).toBeCloseTo(4.4, 1);
  expect(w.min.y).toBeCloseTo(-1.1 - 0.35, 1);
  expect((w.min.x + w.max.x) / 2).toBeCloseTo(0.8, 2);
  expect(w.max.z - w.min.z).toBeLessThan(1.8);
  // The shaft reaches into the mill's river wall; the sluice stands upstream (the flow runs toward -x).
  expect(box(shaft).min.z).toBeLessThan(box(house).max.z);
  expect((box(sluice).min.x + box(sluice).max.x) / 2).toBeGreaterThan(0.8 + 2.2);
  expect(box(house).min.y).toBeCloseTo(0, 3);
  model.dispose();
});
