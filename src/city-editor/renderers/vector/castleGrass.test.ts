import { expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { landUseSurfaces, MEADOW_ROLE } from "./groundUseSurfaces";

const box = (x0: number, y0: number, x1: number, y1: number): VectorPolygon => ({
  outer: [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1]
  ],
  holes: []
});

it("carries the grass before the town wall round the castle and along the way from its postern", () => {
  const width = { leftMeters: 1, rightMeters: 1, stations: [] },
    way = {
      id: "feature:castle:postern",
      role: "road",
      width,
      source: {
        kind: "curve",
        closed: false,
        segments: [{ id: "s", kind: "line", from: [-10, 0] as Point, to: [-90, 0] as Point }]
      }
    },
    // The castle stands on the town's west edge, a street block to the east of it.
    town = {
      ...createVectorDocument(),
      paths: { [way.id]: way },
      site: { center: [0, 0], domain: [box(-10, -100, 100, 100)], water: [] },
      generation: { blocks: [box(25, -100, 100, 100)] },
      environment: {
        features: {
          c: { id: "c", kind: "castle", boundary: box(-10, -10, 10, 10), pathIds: [], placementIds: [], pieces: [] }
        },
        hidden: [],
        landUse: {
          version: 1,
          landClass: "temperate",
          zones: [{ kind: "arable", regions: [box(-100, 3, -10, 100), box(-100, -100, -10, -3)], areaM2: 17460 }]
        }
      }
    } as unknown as VectorCityDocument,
    grass = landUseSurfaces(town).find(s => s.pieceRole === MEADOW_ROLE)!.polygons,
    at = (x: number, y: number) => containsRegion(grass, [x, y]);
  expect(at(18, 0)).toBe(true);
  expect(at(0, 30)).toBe(true);
  // The castle, the street block and the ground out of reach keep what they have.
  expect([at(0, 0), at(30, 0), at(0, 70)]).toEqual([false, false, false]);
  // The verges, not the way itself nor the land beyond them.
  expect([at(-50, 2), at(-50, -2), at(-50, 0), at(-50, 5)]).toEqual([true, true, false, false]);
});
