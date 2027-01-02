import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { leperHospitalYard } from "@/city-editor/generators/vector/landmark";
import type { Point } from "@/city-editor/types/primitives";
import { createBvPrototypeCache } from "@/city3d/three/bvInstances";
import { createFacilityLayer } from "@/city3d/three/facilityMeshes";
import { vectorOpenLandmarkSurfaces } from "./landmark";

describe("the leper hospital drawn (docs/plan/ce-meshless-european-waysides.md §5)", () => {
  it("lays its model on its yard in 3D, and the same buildings on the map", () => {
    const hospital = { id: "leper-hospital:0", name: "Leper hospital", center: [40, 25] as Point, angle: 0.7 },
      yard = leperHospitalYard(hospital),
      cache = createBvPrototypeCache(),
      layer = createFacilityLayer({ leperHospitals: [{ ...hospital, yard }], arid: false }, cache, "low");
    expect(layer.accepted.map(site => site.id)).toEqual([hospital.id]);
    // The alms box stands before the gate: the model's front, +z, is the yard's front edge.
    const front = new THREE.Vector3(0, 0, 12).applyMatrix4(layer.accepted[0].matrix);
    expect(front.x).toBeCloseTo((yard[0][0] + yard[1][0]) / 2, 5);
    expect(-front.z).toBeCloseTo((yard[0][1] + yard[1][1]) / 2, 5);
    const placed = layer.accepted[0].matrix.clone();
    layer.dispose();
    const surfaces = vectorOpenLandmarkSurfaces({ windmills: [], gallows: [], leperHospitals: [hospital] });
    expect(surfaces.map(s => s.pieceRole)).toEqual([
      "leper-hospital-yard",
      "leper-hospital-house",
      "leper-hospital-farm",
      "leper-hospital-chapel"
    ]);
    const box = (ring: readonly Point[]) => {
      const inverse = placed.clone().invert(),
        at = ring.map(([x, y]) => new THREE.Vector3(x, 0, -y).applyMatrix4(inverse));
      return new THREE.Box3().setFromPoints(at);
    };
    const chapel = box(surfaces[3].polygons[0].outer);
    expect(chapel.min.x).toBeCloseTo(7.35, 5);
    expect(chapel.max.z).toBeCloseTo(8.55, 5);
  });
});
