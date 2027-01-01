import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { packPoints } from "@/city-editor/generators/vector/fabric/pack";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorFabricCell } from "@/city-editor/types/vector/fabric";
import { type HedgeStyle, plotHedges } from "./plotHedges";

const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1]
];
const NO_LINES = { widths: [], offsets: [], coords: [] };

/** A block of plots, each with a house and its front on the south side. */
function block(id: string, plots: Point[][], houses: Point[][]): VectorFabricCell {
  const origin: Point = [0, 0],
    starts = (rings: Point[][]) => rings.map((_, i) => rings.slice(0, i).reduce((n, r) => n + r.length, 0));
  return {
    id,
    hash: id,
    districtId: "d",
    origin,
    ring: [],
    lanes: NO_LINES,
    attachments: [],
    mouths: [],
    houses: {
      offsets: starts(houses),
      coords: packPoints(houses.flat(), origin),
      storeys: houses.map(() => 1),
      dwellings: houses.map(() => 1),
      entrances: [],
      draws: houses.map(() => 0)
    },
    detached: [],
    plots: {
      offsets: starts(plots),
      coords: packPoints(plots.flat(), origin),
      fronts: packPoints(
        plots.flatMap(r => [r[0], r[1]]),
        origin
      )
    }
  };
}

/** Whether a hedge stands on a point: within half its width of a piece's line. */
const hedged = (style: HedgeStyle, cells: VectorFabricCell[], sites: Point[][] = []) => {
  const models = plotHedges(cells, style, sites),
    half = style === "bank" ? 0.8 : 0.35;
  return ([x, y]: Point) =>
    models.filter(({ along }) => {
      const [[ax, ay], [bx, by]] = along!,
        l = Math.hypot(bx - ax, by - ay),
        [ux, uy] = [(bx - ax) / l, (by - ay) / l],
        s = (x - ax) * ux + (y - ay) * uy;
      return s >= -0.001 && s <= l + 0.001 && Math.abs((x - ax) * uy - (y - ay) * ux) <= half;
    }).length;
};

const west = box(0, 0, 30, 40),
  east = box(30, 0, 60, 40),
  houses = [box(8, 20, 20, 28), box(38, 20, 50, 28)];

describe("hedges round Japanese plots (docs/plan/ce-japanese-town-models.md §6)", () => {
  it("rounds each compound within its ground, shares one between two, and opens the middle of each front", () => {
    const cell = block("c", [west, east], houses),
      at = hedged("bank", [cell]);
    for (const p of [
      [0.8, 20],
      [0.2, 0.2],
      [30, 20],
      [29.4, 20],
      [30, 39.5],
      [59.2, 39.2],
      [5, 0.8]
    ] as Point[])
      expect(at(p), String(p)).toBeGreaterThan(0);
    // One hedge along the line they share; none in the gates, outside the plots or in the yards.
    expect(at([30, 20.03])).toBe(1);
    for (const p of [
      [15, 0.8],
      [45, 0.8],
      [-0.1, 20],
      [10, -0.1],
      [3, 20]
    ] as Point[])
      expect(at(p), String(p)).toBe(0);
  });

  it("leaves a homestead's front open, and a facility's ground and houses clear", () => {
    const site = box(20, 30, 40, 50),
      // The plot behind belongs to another block.
      cells = [
        block("a", [west], [box(0.4, 10, 6, 16)]),
        block("b", [[...west.map(([x, y]): Point => [30 - x, 80 - y])]], [box(10, 60, 18, 66)])
      ],
      at = hedged("plain", cells, [site]);
    expect(at([10, 40.03])).toBe(1);
    expect(at([29.6, 10])).toBe(1);
    expect(at([15, 0.2])).toBe(0);
    expect(at([0.35, 13])).toBe(0);
    expect(at([0.35, 30])).toBe(1);
    for (const { along } of plotHedges(cells, "plain", [site]))
      for (const p of along!) expect(pointInPolygon(p, site), String(p)).toBe(false);
  });
});
