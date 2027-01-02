import { convexHull } from "@/city-editor/generators/geom";
import type { Rng } from "@/city-editor/generators/prng";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { gallowsCommons, gallowsTreeless } from "@/city-editor/generators/vector/landmark";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { unpinched } from "./forest";

/**
 * The ground round the gallows (docs/plan/ce-gallows-waste.md): a yard of untended grass, and a rough common about it
 * that runs out to the road. The yard's size is that of a surveyed place of execution, some 400 m²; the common's
 * reaches are hypotheses.
 */
const YARD_METERS = 20;
/** How far the common runs along the road each way from the gallows. */
const ALONG_METERS = [30, 45] as const;
/** How far it reaches behind them, and how wide it still is there, each way. */
const BEHIND_METERS = [20, 28] as const;
const BACK_HALF_METERS = [22, 34] as const;
/** How far from the gallows the land of houses should begin. */
const CLEAR_METERS = 40;
/** How far from the gallows a windmill stands, on either side of the road, where it has a choice. */
export const GALLOWS_TO_MILL_METERS = 80;
/** Pieces of the common smaller than this, cut off by a road or water, are left to the land beside them. */
const LEAST_COMMON_M2 = 20;

/** The corners of a square round the gallows, square to the road, the side on the road first. */
function square(center: Point, foot: Point, half: number): Point[] {
  const length = Math.hypot(center[0] - foot[0], center[1] - foot[1]) || 1,
    [ux, uy] = [((center[0] - foot[0]) / length) * half, ((center[1] - foot[1]) / length) * half];
  return [
    [center[0] - ux + uy, center[1] - uy - ux],
    [center[0] - ux - uy, center[1] - uy + ux],
    [center[0] + ux - uy, center[1] + uy + ux],
    [center[0] + ux + uy, center[1] + uy - ux]
  ];
}

/** The corners of the yard, the side on the road first. */
export const gallowsYard = (center: Point, foot: Point) => square(center, foot, YARD_METERS / 2);
/** The ground that should be clear of the town's land, across the road too. */
export const gallowsSurroundings = (center: Point, foot: Point) => square(center, foot, CLEAR_METERS);

/** The stretch of a road within `back` and `on` metres of a point on it, along the road. */
function stretch(road: readonly Point[], foot: Point, back: number, on: number): Point[] {
  let travelled = 0,
    best = { gap: Infinity, at: 0 };
  const legs = road.slice(1).map((b, i) => {
    const a = road[i],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]),
      t = length
        ? Math.max(
            0,
            Math.min(1, ((foot[0] - a[0]) * (b[0] - a[0]) + (foot[1] - a[1]) * (b[1] - a[1])) / (length * length))
          )
        : 0,
      gap = Math.hypot(a[0] + (b[0] - a[0]) * t - foot[0], a[1] + (b[1] - a[1]) * t - foot[1]),
      leg = { a, b, from: travelled, length };
    if (gap < best.gap) best = { gap, at: travelled + length * t };
    travelled += length;
    return leg;
  });
  const [from, to] = [best.at - back, best.at + on];
  return legs.flatMap(({ a, b, from: start, length }) => {
    const [s, e] = [Math.max(from, start), Math.min(to, start + length)],
      place = (d: number): Point => {
        const t = (d - start) / length;
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      };
    return length && s <= e ? [place(s), place(e)] : [];
  });
}

/** The outline of the common: from the road, for some way either side of the gallows, to an uneven back behind them. */
export function gallowsCommon(center: Point, foot: Point, roads: readonly Point[][], rng: Rng): Point[] {
  const length = Math.hypot(center[0] - foot[0], center[1] - foot[1]) || 1,
    out: Point = [(center[0] - foot[0]) / length, (center[1] - foot[1]) / length],
    at = (along: number, behind: number): Point => [
      center[0] + out[0] * behind - out[1] * along,
      center[1] + out[1] * behind + out[0] * along
    ],
    [back, on] = [rng.range(...ALONG_METERS), rng.range(...ALONG_METERS)],
    // The road the foot stands on is the one that comes nearest to it.
    gapTo = (road: readonly Point[]) => {
      const [near] = stretch(road, foot, 0, 0);
      return near ? Math.hypot(near[0] - foot[0], near[1] - foot[1]) : Infinity;
    },
    road = roads.reduce<readonly Point[]>((a, b) => (gapTo(b) < gapTo(a) ? b : a), []);
  return convexHull([
    ...stretch(road, foot, back, on),
    ...gallowsYard(center, foot),
    at(-rng.range(...BACK_HALF_METERS), rng.range(...BEHIND_METERS)),
    at(rng.range(...BACK_HALF_METERS), rng.range(...BEHIND_METERS))
  ]);
}

/**
 * The commons of the gallows as far as the open country goes, their yards in one with them. What is taken from
 * the fields and woods is the whole `outline`, across the road too: cut along the very edge of the road, their own
 * outline would touch itself there, and the common be taken for a piece of them.
 */
export function gallowsWaste(
  doc: VectorCityDocument,
  countryside: VectorPolygon[]
): Record<"common" | "outline" | "treeless", VectorPolygon[]> {
  const gallows = doc.environment?.landmarks?.gallows ?? [],
    simple = (regions: VectorPolygon[], least: number) =>
      regions
        .flatMap(unpinched)
        .filter(
          r => regionArea(r) >= least && simpleContour(r.outer, true) && r.holes.every(h => simpleContour(h, true))
        ),
    // Kept from everything else, the yards are no part of the open country.
    yards = gallows.flatMap(g => (g.yard ? [{ outer: g.yard, holes: [] }] : [])),
    outline = gallowsCommons(doc);
  return {
    treeless: gallowsTreeless(doc),
    common: outline.length
      ? simple(
          regionBoolean([...regionBoolean(countryside, outline, "intersection"), ...yards], [], "union"),
          LEAST_COMMON_M2
        )
      : [],
    outline
  };
}
