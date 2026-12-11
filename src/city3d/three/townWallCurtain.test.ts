import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  ARTILLERY_CURTAIN,
  type CurtainPath,
  curtainGeometry,
  curtainStations,
  HIGH_MEDIEVAL_CURTAIN,
  LATE_MEDIEVAL_CURTAIN,
  LATE_ROMAN_CURTAIN,
  ROMAN_CURTAIN
} from "./townWallCurtain";

const TILE = 2;

/** A run along a quarter circle of radius 60 m (or a straight line), the field on the given side. */
function path(kind: "straight" | "arc", field: 1 | -1, slope = 0): CurtainPath {
  const total = kind === "arc" ? (Math.PI / 2) * 60 : 40;
  return {
    total,
    breaks: kind === "arc" ? [total / 3, (2 * total) / 3] : [],
    at(s) {
      const base = slope * s;
      if (kind === "straight") return { x: s, z: 0, nx: 0, nz: field, base, top: base + 8 };
      const t = s / 60;
      return {
        x: 60 * Math.cos(t),
        z: 60 * Math.sin(t),
        nx: field * Math.cos(t),
        nz: field * Math.sin(t),
        base,
        top: base + 8
      };
    }
  };
}

/** Every triangle's winding agrees with its stored normal, so no face is drawn inside out. */
function windingAgrees(geometry: THREE.BufferGeometry): boolean {
  const position = geometry.getAttribute("position"),
    normal = geometry.getAttribute("normal"),
    index = geometry.index!;
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    n = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1));
    c.fromBufferAttribute(position, index.getX(i + 2));
    const face = b.sub(a).cross(c.sub(a));
    if (face.lengthSq() < 1e-12) continue;
    n.fromBufferAttribute(normal, index.getX(i));
    if (face.dot(n) <= 0) return false;
  }
  return true;
}

describe("town wall curtain sweep", () => {
  it("keeps every station within two metres and stops at the centre line's vertices", () => {
    const run = path("arc", 1);
    const stations = curtainStations(run);
    expect(stations[0]).toBe(0);
    expect(stations.at(-1)).toBe(run.total);
    for (const mark of run.breaks) expect(stations).toContain(mark);
    for (let i = 1; i < stations.length; i++) expect(stations[i] - stations[i - 1]).toBeLessThanOrEqual(2 + 1e-9);
  });

  it("faces outward on either side of the line, straight or curved", () => {
    for (const kind of ["straight", "arc"] as const)
      for (const field of [1, -1] as const) {
        for (const profile of [
          LATE_MEDIEVAL_CURTAIN,
          ROMAN_CURTAIN,
          LATE_ROMAN_CURTAIN,
          HIGH_MEDIEVAL_CURTAIN,
          ARTILLERY_CURTAIN
        ]) {
          const geometry = curtainGeometry(path(kind, field), 1.3, profile, TILE);
          expect(windingAgrees(geometry), `${profile.material} ${kind} ${field}`).toBe(true);
          const values = geometry.getAttribute("position").array as Float32Array;
          expect(values.every(Number.isFinite)).toBe(true);
        }
      }
  });

  it("maps the masonry by line length and world height, so courses run level and unbroken", () => {
    const run = path("straight", 1, 0.05);
    const geometry = curtainGeometry(run, 1.3, LATE_MEDIEVAL_CURTAIN, TILE, false);
    const position = geometry.getAttribute("position"),
      normal = geometry.getAttribute("normal"),
      uv = geometry.getAttribute("uv");
    let checked = 0;
    for (let i = 0; i < position.count; i++) {
      // The field face below the walk: normal toward +z, u = x / tile (the line runs along x), v = y / tile.
      if (normal.getZ(i) < 0.99 || position.getY(i) > run.at(position.getX(i)).top - 0.01) continue;
      expect(uv.getX(i)).toBeCloseTo(position.getX(i) / TILE, 5);
      expect(uv.getY(i)).toBeCloseTo(position.getY(i) / TILE, 5);
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("sets merlons out evenly along the parapet and leaves a bare walk without one", () => {
    const run = path("straight", 1);
    const crenellated = curtainGeometry(run, 1.3, LATE_MEDIEVAL_CURTAIN, TILE);
    const bare = curtainGeometry(run, 1.3, LATE_MEDIEVAL_CURTAIN, TILE, false);
    const top = (geometry: THREE.BufferGeometry) => {
      geometry.computeBoundingBox();
      return geometry.boundingBox!.max.y;
    };
    const p = LATE_MEDIEVAL_CURTAIN;
    expect(top(crenellated)).toBeCloseTo(8 + p.breast + p.merlon, 5);
    expect(top(bare)).toBeCloseTo(8, 5);
    expect(crenellated.index!.count).toBeGreaterThan(bare.index!.count * 3);
  });

  it("builds the Roman curtain as a plain vertical face with a flush parapet", () => {
    const geometry = curtainGeometry(path("straight", 1), 1.2, ROMAN_CURTAIN, TILE);
    geometry.computeBoundingBox();
    // No batter and no overhang: the field face stays at the half width all the way up.
    expect(geometry.boundingBox!.max.z).toBeCloseTo(1.2, 5);
    expect(geometry.boundingBox!.max.y).toBeCloseTo(8 + ROMAN_CURTAIN.breast + ROMAN_CURTAIN.merlon, 5);
  });
});
