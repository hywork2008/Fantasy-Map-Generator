import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { shape } from "./scene/sceneGeometry";
import { surfaceTiles } from "./surfaceTiles";
import { projectTerrainGeometry } from "./terrainGeometry";

/** A meadow 300 m long beside a bending river, with a vertex on its edge every 4 cm. */
const edge = Array.from({ length: 7501 }, (_, i): Point => [i / 25, 10 * Math.sin(i / 1250)]);
const meadow: VectorPolygon = {
  outer: [...edge, [300, 60], [0, 60]],
  holes: [
    [
      [100, 30],
      [100, 45],
      [120, 45],
      [120, 30]
    ]
  ]
};
/** A bank whose lip stands a metre over the land behind it. */
const groundAt = ([x, y]: Point) => {
  const out = y - 10 * Math.sin(x / 50);
  return Math.max(0, 1 - Math.max(0, out - 2) / 2);
};

describe("surfaces laid on the ground in tiles", () => {
  it("covers the same region, and leaves a simple outline whole", () => {
    const tiles = surfaceTiles(meadow);
    expect(tiles.length).toBeGreaterThan(20);
    expect(tiles.reduce((sum, tile) => sum + regionArea(tile), 0)).toBeCloseTo(regionArea(meadow), 0);
    const field: VectorPolygon = { outer: meadow.holes[0], holes: [] };
    expect(surfaceTiles(field)).toEqual([field]);
  });

  it("keeps a meadow with a finely cut river edge on the ground along the bank", () => {
    const source = new THREE.ShapeGeometry(surfaceTiles(meadow).map(tile => shape(tile, [0, 0])));
    source.rotateX(-Math.PI / 2);
    const drawn = projectTerrainGeometry(source, groundAt, 5),
      at = drawn.getAttribute("position");
    let worst = 0;
    for (let i = 0; i < at.count; i += 3) {
      const mean = (get: (k: number) => number) => (get(i) + get(i + 1) + get(i + 2)) / 3,
        x = mean(k => at.getX(k)),
        y = -mean(k => at.getZ(k));
      worst = Math.max(worst, Math.abs(mean(k => at.getY(k)) - groundAt([x, y])));
    }
    // Triangulated whole, its slivers pass the render budget and are left as chords through the bank.
    expect(worst).toBeLessThan(0.35);
    source.dispose();
    drawn.dispose();
  });
});
