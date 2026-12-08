import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { meshProjection } from "@/buildings/meshProjection";
import {
  ARTILLERY_TOWER,
  createArtilleryTower,
  DRUM_CENTRE,
  DRUM_RADIUS,
  GUN_PLATFORM,
  MACHICOLATION_GAP,
  type TowerDefence
} from "./opusArtilleryTower";

function hits(meshes: THREE.Mesh[], origin: number[], direction: number[], distance: number) {
  return new THREE.Raycaster(
    new THREE.Vector3(...origin),
    new THREE.Vector3(...direction),
    0,
    distance
  ).intersectObjects(meshes);
}

describe("D-shaped artillery tower", () => {
  it("is credited to Claude Opus 5.5", () => {
    expect(ARTILLERY_TOWER.author).toBe("Claude Opus 5.5");
    expect(ARTILLERY_TOWER.task).toBe("W06");
  });

  for (const defence of ["guns", "archers"] as TowerDefence[])
    it(`${defence} stays finite, grounded, within its envelope, and releases resources once`, () => {
      const model = createArtilleryTower("legacy", defence);
      try {
        model.group.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(model.group);
        const size = bounds.getSize(new THREE.Vector3());
        expect(bounds.min.y).toBeCloseTo(0, 3);
        expect(size.x).toBeLessThanOrEqual(ARTILLERY_TOWER.size[0]);
        expect(size.z).toBeLessThanOrEqual(ARTILLERY_TOWER.size[1]);
        expect(bounds.max.y).toBeLessThanOrEqual(ARTILLERY_TOWER.size[2]);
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

  it("presents a semicircular field face that projects beyond the curtain", () => {
    const model = createArtilleryTower();
    model.group.updateMatrixWorld(true);
    try {
      const faceAt = (x: number) => hits(model.pickables, [x, 6, 30], [0, 0, -1], 40)[0].point.z;
      for (const x of [0, 2, 4]) expect(faceAt(x)).toBeCloseTo(DRUM_CENTRE + Math.sqrt(DRUM_RADIUS ** 2 - x * x), 1);
      expect(faceAt(0) - faceAt(8)).toBeGreaterThan(6);
      const flanking = model.pickables.filter(mesh => mesh.name === "flanking-gunport");
      expect(flanking.length).toBeGreaterThan(0);
      for (const mesh of flanking) {
        expect(Math.abs(Math.abs(mesh.position.x) - DRUM_RADIUS)).toBeLessThan(0.05);
        expect(mesh.position.z).toBeGreaterThan(1);
        expect(mesh.position.z).toBeLessThan(DRUM_CENTRE);
      }
    } finally {
      model.dispose();
    }
  });

  it("keeps the wall-walk through the tower and the axial embrasure clear for the gun", () => {
    const model = createArtilleryTower();
    model.group.updateMatrixWorld(true);
    try {
      expect(hits(model.pickables, [11.5, 9.2, -0.05], [-1, 0, 0], 23)).toHaveLength(0);
      const shot = hits(model.pickables, [0, GUN_PLATFORM + 1, 30], [0, 0, -1], 40)[0];
      expect(shot.point.z).toBeLessThan(DRUM_CENTRE + DRUM_RADIUS - 1.6);
      expect(shot.object.name).not.toMatch(/parapet|merlon/);
    } finally {
      model.dispose();
    }
  });

  it("offers archers instead of guns: no cannon, loops for gunports, and an open machicolation slot", () => {
    expect(ARTILLERY_TOWER.views?.map(view => view.name)).toEqual(["Archers · machicolations"]);
    const guns = createArtilleryTower("legacy", "guns");
    const model = ARTILLERY_TOWER.views![0].create();
    model.group.updateMatrixWorld(true);
    try {
      const names = new Set(model.pickables.map(mesh => mesh.name));
      expect(names.has("gunport")).toBe(false);
      expect(names.has("flanking-gunport")).toBe(false);
      expect(names.has("arrow-loop")).toBe(true);
      expect(names.has("flanking-loop")).toBe(true);
      // No cannon parts: every mesh comes from the tower's own kit.
      expect(model.pickables.every(mesh => mesh.parent === model.group)).toBe(true);
      expect(guns.pickables.some(mesh => mesh.parent !== guns.group)).toBe(true);
      // Between two corbels the slot is open from the talus to the sky; on a corbel it is not.
      const slot = DRUM_RADIUS + MACHICOLATION_GAP / 2;
      const between = Math.PI / 14;
      const up = (phi: number) =>
        hits(model.pickables, [slot * Math.sin(phi), 3, DRUM_CENTRE + slot * Math.cos(phi)], [0, 1, 0], 30);
      expect(up(between)).toHaveLength(0);
      expect(up(between / 2)[0]?.object.name).toBe("corbel");
    } finally {
      model.dispose();
      guns.dispose();
    }
  });
});
