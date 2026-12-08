import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { meshProjection } from "@/buildings/meshProjection";
import { createFlankingTower, FLANKING_TOWER, MACHICOLATION_GAP, TOWER_EAVE, TOWER_FRONT } from "./opusFlankingTower";

function hits(meshes: THREE.Mesh[], origin: number[], direction: number[], distance: number) {
  return new THREE.Raycaster(
    new THREE.Vector3(...origin),
    new THREE.Vector3(...direction),
    0,
    distance
  ).intersectObjects(meshes);
}

describe("machicolated flanking tower", () => {
  it("is credited to Claude Opus 5.5", () => {
    expect(FLANKING_TOWER.author).toBe("Claude Opus 5.5");
    expect(FLANKING_TOWER.task).toBe("W05");
  });

  for (const profile of ["legacy", "mediterranean"] as const) {
    it(`${profile} stays finite, grounded, within its envelope, and releases resources once`, () => {
      const model = createFlankingTower(profile);
      try {
        model.group.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(model.group);
        const size = bounds.getSize(new THREE.Vector3());
        expect(bounds.min.y).toBeCloseTo(0, 3);
        expect(size.x).toBeLessThanOrEqual(FLANKING_TOWER.size[0]);
        expect(size.z).toBeLessThanOrEqual(FLANKING_TOWER.size[1]);
        expect(bounds.max.y).toBeLessThanOrEqual(FLANKING_TOWER.size[2]);
        for (const mesh of model.pickables) {
          expect(Array.from(mesh.geometry.getAttribute("position").array).every(Number.isFinite)).toBe(true);
          const normals = mesh.geometry.getAttribute("normal");
          if (normals) expect(Array.from(normals.array).every(Number.isFinite)).toBe(true);
        }
        for (const view of ["top", "side"] as const) expect(meshProjection(model, view)).not.toMatch(/NaN|Infinity/);
        const resources = new Set(model.pickables.flatMap(mesh => [mesh.geometry, ...[mesh.material].flat()]));
        const spies = [...resources].map(resource => vi.spyOn(resource, "dispose"));
        model.dispose();
        for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
      } catch (error) {
        model.dispose();
        throw error;
      }
    });
  }

  it("projects beyond the curtain so its flank loops sweep the foot of the wall", () => {
    const model = createFlankingTower();
    model.group.updateMatrixWorld(true);
    try {
      // The tower face stands well proud of the curtain's field face (z = 1).
      const front = hits(model.pickables, [0, 6, 20], [0, 0, -1], 30)[0];
      const curtain = hits(model.pickables, [7, 4, 20], [0, 0, -1], 30)[0];
      expect(front.point.z - curtain.point.z).toBeGreaterThan(5);
      const loops = model.pickables.filter(mesh => mesh.name === "flanking-loop");
      expect(loops.length).toBeGreaterThan(0);
      for (const mesh of loops) {
        expect(Math.abs(Math.abs(mesh.position.x) - 3.5)).toBeLessThan(0.1);
        expect(mesh.position.z).toBeGreaterThan(1.5);
      }
      // Nothing stands in the field of fire along the curtain face.
      for (const sign of [-1, 1]) expect(hits(model.pickables, [sign * 3.7, 3, 2.1], [sign, 0, 0], 5)).toHaveLength(0);
    } finally {
      model.dispose();
    }
  });

  it("leaves a machicolation slot open between the corbels and covers the platform with a roof", () => {
    const model = createFlankingTower();
    model.group.updateMatrixWorld(true);
    try {
      const slot = TOWER_FRONT + MACHICOLATION_GAP / 2;
      const up = hits(model.pickables, [-0.65, 2.5, slot], [0, 1, 0], 30)[0];
      expect(up.object.name).toBe("tower-roof");
      expect(up.point.y).toBeGreaterThan(TOWER_EAVE - 0.01);
      expect(hits(model.pickables, [0, 2.5, slot], [0, 1, 0], 30)[0].object.name).toBe("corbel");
      for (const sign of [-1, 1]) {
        const flank = hits(model.pickables, [sign * 3.67, 2.5, 3.25], [0, 1, 0], 30)[0];
        expect(flank.object.name).toBe("tower-roof");
      }
    } finally {
      model.dispose();
    }
  });

  it("keeps the wall-walk continuous through the tower and the gorge open below it", () => {
    const model = createFlankingTower();
    model.group.updateMatrixWorld(true);
    try {
      expect(hits(model.pickables, [9.5, 9.2, -0.05], [-1, 0, 0], 19)).toHaveLength(0);
      for (const y of [2, 5.8]) {
        const back = hits(model.pickables, [0, y, -4], [0, 0, 1], 12)[0];
        expect(back.point.z).toBeGreaterThan(4.8);
      }
      const shut = hits(model.pickables, [0, 10, -4], [0, 0, 1], 12)[0];
      expect(shut.point.z).toBeLessThan(-0.7);
    } finally {
      model.dispose();
    }
  });
});
