import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { projectTerrainGeometry } from "./terrainGeometry";

describe("projectTerrainGeometry", () => {
  it("projects a surface too large to refine at every cut at the lattice spacing instead of failing", () => {
    // A field 1 km across whose ground steps every 2 m: refining every step would pass the render budget.
    const field = new THREE.PlaneGeometry(1000, 1000, 50, 50);
    field.rotateX(-Math.PI / 2);
    const geometry = projectTerrainGeometry(
      field,
      p => (Math.floor(p[0] / 2) % 2) * 2 + (Math.floor(p[1] / 2) % 2) * 2,
      8
    );
    const count = geometry.getAttribute("position").count;
    expect(count).toBeGreaterThan(0);
    expect(count * 3).toBeLessThanOrEqual(1800000);
    field.dispose();
    geometry.dispose();
  });
});
