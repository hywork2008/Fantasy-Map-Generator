import * as THREE from "three";
import { expect, it } from "vitest";
import { blenderBridgeKit } from "@/buildings/bridges/blenderBridge";
import { createModularBridge, type ModularBridgeSpec } from "@/buildings/bridges/modularBridge";
import { adoptedVariant } from "@/city3d/adoption";

const spec: ModularBridgeSpec = { material: "stone", length: 36, width: 6, deckHeight: 8, waterHeight: 2 };
const ray = (model: ReturnType<typeof createModularBridge>, origin: THREE.Vector3, direction: THREE.Vector3) =>
  new THREE.Raycaster(origin, direction).intersectObjects(model.pickables, false);

it("is adopted by CE at both levels", () => {
  for (const level of ["low", "high"])
    expect(adoptedVariant("bridge.modular", level).id).toBe(`bridge.modular@${level}#claude-opus-5.5~blender`);
});

it.each(["low", "high"] as const)(
  "%s: stone arches open under the deck, the road at the deck's height, the ends where CE puts them",
  level => {
    const model = createModularBridge(spec, level, blenderBridgeKit(level));
    model.group.updateMatrixWorld(true);
    // Under the middle of a bay (x 0) the arch is open; at a pier (x 6) the river meets masonry.
    expect(ray(model, new THREE.Vector3(0, 5, 20), new THREE.Vector3(0, 0, -1))).toHaveLength(0);
    expect(ray(model, new THREE.Vector3(6, 5, 20), new THREE.Vector3(0, 0, -1)).length).toBeGreaterThan(0);
    const road = ray(model, new THREE.Vector3(0, 20, 0), new THREE.Vector3(0, -1, 0))[0];
    expect(road.point.y).toBeCloseTo(8, 1);
    const bounds = new THREE.Box3().setFromObject(model.group);
    expect(bounds.min.x).toBeCloseTo(-18, 1);
    expect(bounds.max.x).toBeCloseTo(18, 1);
    model.dispose();
  }
);

it("lays the timber parts to a sloping crossing with a lifting span", () => {
  const model = createModularBridge(
    {
      material: "timber",
      length: 60,
      width: 5,
      deckHeight: 6,
      endDeckHeight: 7,
      waterHeight: 2,
      movableOpeningMeters: 10
    },
    "high",
    blenderBridgeKit("high")
  );
  model.group.updateMatrixWorld(true);
  expect(ray(model, new THREE.Vector3(0, 4, 20), new THREE.Vector3(0, 0, -1))).toHaveLength(0);
  const hit = ray(model, new THREE.Vector3(-20, 20, 0), new THREE.Vector3(0, -1, 0))[0];
  expect(hit.point.y).toBeCloseTo(6 + (10 / 60) * 1, 1);
  model.dispose();
});
