import { describe, expect, it } from "vitest";
import archiagu from "@/city-editor/data/fixtures/archiagu-20261010.json";
import buchefenb from "@/city-editor/data/fixtures/buchefenb-river-fork-wall-20261205.json";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorOpenLandmarks, windmillWayStrip } from "@/city-editor/generators/vector/landmark";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { Windmill } from "@/city-editor/types/vector/landmark";
import { raiseVectorOpenLandmarks } from "./landmarks";
import { generateVectorSkeleton } from "./pipeline";
import { riverBankPlaces } from "./tanneryRowSteps/banks";
import { suburbLand, vectorWindmillSiting } from "./windmillSiting";

function skeleton(share: unknown): VectorCityDocument {
  const { source, task } = meshlessHandoffRequest(JSON.stringify(share));
  return generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true }).document;
}
const toWater = (doc: VectorCityDocument, p: Point) =>
    Math.min(...allVectorWater(doc).map(w => nearestOnPolyline(p, [...w.outer, w.outer[0]]).dist)),
  /** A mill whose yard opens on the water. */
  byRiver = (doc: VectorCityDocument) => (m: Windmill) => toWater(doc, m.center) < 16;

describe("windmills by the roads and the rivers (docs/plan/ce-windmill-siting.md §6)", () => {
  // Buchefenb: two surveyed rivers, drawn as the short witnesses of their crossings only.
  const town = skeleton(buchefenb);

  it("finds the banks of a surveyed river beyond its crossings, and brings the carts to a mill there from a road", () => {
    const drawn = Object.values(town.paths)
        .filter(p => p.role === "river")
        .map(p => samplePath(p).map(s => s.point)),
      banks = riverBankPlaces(town, 8, () => true);
    expect(banks.filter(b => drawn.every(line => nearestOnPolyline(b.at, line).dist > 300)).length).toBeGreaterThan(20);
    for (const { at } of banks) expect(toWater(town, at)).toBeLessThan(1);
    const mills = town.environment!.landmarks!.windmills.filter(byRiver(town));
    expect(mills).toHaveLength(1);
    const way = mills[0].way!,
      strip = [{ outer: windmillWayStrip(way), holes: [] }],
      roads = Object.values(town.paths).filter(p => p.role === "road");
    expect(Math.min(...roads.map(r => regionGap(way[0], r)))).toBeLessThan(1.5);
    expect(way[1]).toEqual(mills[0].center);
    expect(regionsOverlap(strip, allVectorWater(town), 1e-3)).toBe(false);
    expect(validateVectorOpenLandmarks(town)).toEqual([]);
  });

  it("leaves the bank on a valley floor to the watermills", () => {
    // The same town with its ground rising away from the water.
    const size = 17,
      spacingMeters = town.frame.extentMeters / (size - 1),
      origin: Point = [-town.frame.extentMeters / 2, -town.frame.extentMeters / 2],
      hilly: VectorCityDocument = {
        ...town,
        environment: {
          ...town.environment!,
          landmarks: undefined,
          relief: {
            version: 1,
            source: "fmg",
            seed: 1,
            earthworks: [],
            parts: [
              {
                kind: "lattice",
                origin,
                spacingMeters,
                columns: size,
                rows: size,
                elevationsMeters: Array.from({ length: size * size }, (_, i) =>
                  Math.min(
                    40,
                    toWater(town, [
                      origin[0] + (i % size) * spacingMeters,
                      origin[1] + Math.floor(i / size) * spacingMeters
                    ]) / 6
                  )
                )
              }
            ]
          }
        }
      },
      { document } = raiseVectorOpenLandmarks(hilly, town.generation!.blocks),
      mills = document.environment!.landmarks!.windmills;
    expect(mills.length).toBeGreaterThan(0);
    expect(mills.filter(byRiver(hilly))).toEqual([]);
  });

  it("takes only the rows along the roads for low houses, and lets no mill stand right behind them in the wind", () => {
    const doc = skeleton(archiagu),
      rows = suburbLand(doc);
    // Three strips of plots; the yards of its works and the town itself are none.
    expect(rows).toHaveLength(3);
    const siting = vectorWindmillSiting(doc),
      onRoad = Object.values(doc.paths)
        .filter(p => p.role === "road")
        .flatMap(p => samplePath(p).map(s => s.point))
        .find(p => pointInPolygon(p, rows[0].outer))!,
      behind = (meters: number): Point => [
        onRoad[0] - Math.cos(siting.facing) * meters,
        onRoad[1] - Math.sin(siting.facing) * meters
      ];
    expect(siting.clearsWind(behind(20), "post", true)).toBe(false);
    for (const mill of doc.environment!.landmarks!.windmills)
      expect(siting.accepts(mill.center, mill.kind, true)).toBe(true);
  });
});

/** From a point to the edge of a road. */
function regionGap(p: Point, road: VectorCityDocument["paths"][string]): number {
  const { outer } = pathSurface(road);
  return nearestOnPolyline(p, [...outer, outer[0]]).dist;
}
