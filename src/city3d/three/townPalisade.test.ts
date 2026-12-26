import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PLAIN_PALISADE, palisadeGeometry, WALKED_PALISADE } from "./townPalisade";

/** A straight run along x whose ground climbs 2 m, the field to the north (−z). */
const path = (top: number) => ({
  total: 30,
  breaks: [0, 30],
  at: (s: number) => ({ x: s, z: 0, nx: 0, nz: -1, base: s / 15, top: s / 15 + top })
});

describe("timber town curtains", () => {
  it("keeps the timbers within the wall's plan, footed in the ground on a slope", () => {
    for (const [profile, top] of [
      [PLAIN_PALISADE, 3.2],
      [WALKED_PALISADE, 4.5]
    ] as const) {
      const geometry = palisadeGeometry(path(top), 1.2, profile);
      const { min, max } = geometry.boundingBox!;
      expect(min.z).toBeGreaterThan(-1.3);
      expect(max.z).toBeLessThan(1.45);
      expect(min.y).toBeLessThan(0);
      expect(max.y).toBeGreaterThan(2 + top + profile.rise);
      geometry.dispose();
    }
  });

  it("winds every face to its normal, so nothing is drawn inside out", () => {
    const geometry = palisadeGeometry(path(4.5), 1.2, WALKED_PALISADE);
    const position = geometry.getAttribute("position"),
      normal = geometry.getAttribute("normal"),
      index = geometry.index!;
    const [a, b, c, n] = Array.from({ length: 4 }, () => new THREE.Vector3());
    let wrong = 0;
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(position, index.getX(i));
      b.fromBufferAttribute(position, index.getX(i + 1)).sub(a);
      c.fromBufferAttribute(position, index.getX(i + 2)).sub(a);
      n.fromBufferAttribute(normal, index.getX(i));
      if (b.cross(c).dot(n) <= 0) wrong++;
    }
    expect(wrong).toBe(0);
    geometry.dispose();
  });
});
