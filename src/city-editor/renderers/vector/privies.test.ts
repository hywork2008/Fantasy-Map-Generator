import { describe, expect, it } from "vitest";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { packPoints } from "@/city-editor/generators/vector/fabric/pack";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorFabricCell } from "@/city-editor/types/vector/fabric";
import { cellPrivies, offRoads } from "./privies";

const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1]
];
const NO_LINES = { widths: [], offsets: [], coords: [] };

/** Plots side by side with their fronts on the south side, each with its buildings. */
function block(plots: { ring: Point[]; houses: [Point[], number][] }[]): VectorFabricCell {
  const origin: Point = [0, 0],
    starts = (rings: Point[][]) => rings.map((_, i) => rings.slice(0, i).reduce((n, r) => n + r.length, 0)),
    rings = plots.map(p => p.ring),
    houses = plots.flatMap(p => p.houses);
  return {
    id: "c",
    hash: "c",
    districtId: "d",
    origin,
    ring: [],
    lanes: NO_LINES,
    attachments: [],
    mouths: [],
    houses: {
      offsets: starts(houses.map(h => h[0])),
      coords: packPoints(
        houses.flatMap(h => h[0]),
        origin
      ),
      storeys: houses.map(() => 1),
      dwellings: houses.map(h => h[1]),
      entrances: [],
      draws: houses.map(() => 0)
    },
    detached: [],
    plots: {
      offsets: starts(rings),
      coords: packPoints(rings.flat(), origin),
      fronts: packPoints(
        rings.flatMap(r => [r[0], r[1]]),
        origin
      )
    }
  };
}

const laid = (cell: VectorFabricCell, fabric: PlotFabric, sites: Point[][] = []) =>
  cellPrivies(cell, fabric, "lateMedieval", sites);

describe("the privies of a Japanese town", () => {
  const plots = Array.from({ length: 30 }, (_, i) => ({
      ring: box(i * 6, 0, i * 6 + 6, 30),
      houses: [[box(i * 6 + 0.3, 0.3, i * 6 + 5.7, 9), 1]] as [Point[], number][]
    })),
    town = block(plots);

  it("stand in the yards behind most houses on plots of their own, clear of house and edge, and the same each time", () => {
    const { models, rings } = laid(town, "jp-strip-town");
    expect(models.length).toBeGreaterThan(14);
    expect(models.length).toBeLessThan(30);
    for (const ring of rings) {
      const { ring: plot, houses } = plots.find(p => pointInPolygon(ring[0], p.ring))!,
        house = houses[0][0];
      for (const p of ring) {
        expect(nearestOnPolyline(p, [...plot, plot[0]]).dist).toBeGreaterThan(0.43);
        expect(pointInPolygon(p, plot)).toBe(true);
        expect(nearestOnPolyline(p, [...house, house[0]]).dist).toBeGreaterThan(0.39);
        expect(p[1]).toBeGreaterThan(9);
      }
    }
    expect(laid(town, "jp-strip-town")).toEqual({ models, rings });
  });

  it("are shared by the tenants of long houses, and stay off a facility's ground", () => {
    const tenants = block([
      {
        ring: box(0, 0, 7, 40),
        houses: [
          [box(0.3, 0.3, 6.7, 9), 1],
          [box(0.25, 11.5, 4.5, 22), 4],
          [box(0.25, 24, 4.5, 35), 4]
        ]
      }
    ]);
    const shared = laid(tenants, "jp-strip-town").models;
    expect(shared.map(m => m.part)).toEqual(["jp.shared-privy.s3"]);
    expect(laid(tenants, "jp-strip-town", [box(-1, 9, 8, 41)]).models).toEqual([]);
  });

  it("are shared by the neighbours of narrow houses, and each compound has its own", () => {
    const row = (width: number) =>
      block(
        Array.from({ length: 20 }, (_, i) => ({
          ring: box(i * width, 0, (i + 1) * width, 30),
          houses: [[box(i * width + 0.3, 0.3, (i + 1) * width - 0.3, 9), 1]] as [Point[], number][]
        }))
      );
    const parts = (width: number) => laid(row(width), "jp-castle-town").models.map(m => m.part);
    expect(parts(4.5)).toEqual(Array(2).fill("jp.shared-privy.s2"));
    expect(parts(16)).toEqual(Array(20).fill("jp.privy.earthen"));
  });

  it("give way to a road across the yard", () => {
    const privies = laid(town, "jp-strip-town"),
      across = { outer: box(-5, 9, 100, 31), holes: [] };
    expect(offRoads(privies, [across]).rings.every(r => r[0][0] > 98)).toBe(true);
    expect(offRoads(privies, []).models).toEqual(privies.models);
  });
});
