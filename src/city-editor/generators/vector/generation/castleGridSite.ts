/** The castle's ground in a Japanese castle town on level ground: a block of the town's own grid beside its centre. */

import { segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { TARGET_AREA } from "./castleProfile";
import { castleSiting } from "./castleSite";
import { CASTLE_TOWN_ACROSS_COST, CASTLE_TOWN_GRID, gridTownCells } from "./gridTown";

/** From the middle of the streets round it: what the town's blocks keep off reserved ground (`CLEARANCE_METERS`), and a
 * little. */
const STREET_TO_PRECINCT_METERS = 6.5;
/** A river this near guards the castle's back. */
const RIVER_BACK_METERS = 170;
/** The blocks tried, either side of the centre's four. */
const REACH_BLOCKS = 3;
/** Whether the town's castle stands on its grid: nothing asked for of its siting, and no hill to take it. */
export function castleTakesBlock(doc: VectorCityDocument, { castle, wall, settlement }: VectorGenerationSettings) {
  return (
    !!castle &&
    settlement !== "fort" &&
    wall === "none" &&
    doc.context.requestedSettings?.plotFabric === "jp-castle-town" &&
    !doc.environment?.relief &&
    doc.site?.kind !== "fmg" &&
    castle.position === "auto" &&
    castle.relationship === undefined &&
    castle.placementMode === undefined &&
    (castle.siteTerrain ?? "natural") === "natural"
  );
}

/**
 * From the 1560s a lord's castle, his men's compounds and the townspeople's streets were one plan (Kiyosu, Komaki,
 * Azuchi): the precinct fills half a block, or a whole one where it is large, next to the four the roads meet in, its
 * back to a river where one runs by.
 */
export function gridCastleSite(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  /** The roads the town keeps: its grid lies by the longest. */
  roads: readonly VectorPath[],
  avoid: VectorPolygon[] = []
): VectorPolygon | undefined {
  const { hub, sizes } = castleSiting(doc, settings),
    size = sizes[0],
    halves: readonly (0 | 1 | undefined)[] = size === "large" ? [undefined] : [0, 1],
    { cell } = gridTownCells(
      { hub, roads: roads.map(r => samplePath(r).map(s => s.point)), seed: doc.recipe.seed },
      CASTLE_TOWN_GRID
    ),
    water = allVectorWater(doc),
    banks = water.flatMap(w => w.outer),
    blocked = [
      ...water,
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...roads.map(pathSurface),
      ...avoid
    ],
    // The castle stands on the town's own bank.
    beyondWater = (p: Point) =>
      water.some(w => w.outer.some((a, n) => segmentsIntersect(hub, p, a, w.outer[(n + 1) % w.outer.length]))),
    half = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2 - 20;
  let best: { ring: Point[]; cost: number } | undefined;
  for (let i = -REACH_BLOCKS; i < REACH_BLOCKS; i++)
    for (let k = -REACH_BLOCKS; k < REACH_BLOCKS; k++) {
      if (Math.max(Math.abs(i + 0.5), Math.abs(k + 0.5)) < 1) continue;
      for (const part of halves) {
        const ground = cell(i, k, part),
          ring = precinct(ground, TARGET_AREA[size]);
        if (!ring || ring.some(p => Math.max(Math.abs(p[0]), Math.abs(p[1])) > half)) continue;
        const [a, b, c] = ground,
          centre: Point = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2],
          u: Point = [(b[0] - a[0]) / distance(a, b), (b[1] - a[1]) / distance(a, b)],
          across = (centre[0] - hub[0]) * u[0] + (centre[1] - hub[1]) * u[1],
          along = (centre[1] - hub[1]) * u[0] - (centre[0] - hub[0]) * u[1],
          backed = banks.some(p => distance(p, centre) < RIVER_BACK_METERS),
          cost =
            Math.hypot(across * CASTLE_TOWN_ACROSS_COST, along) *
            (0.85 + 0.3 * makeRng(`${settings.seed}:castle:block:${i},${k}`)()) *
            (backed ? 0.75 : 1);
        if ((best && cost >= best.cost) || beyondWater(centre)) continue;
        if (regionsOverlap([{ outer: ring, holes: [] }], blocked, 1e-5)) continue;
        best = { ring, cost };
      }
    }
  return best && { outer: best.ring, holes: [] };
}

/** An oblong of about `area` in the middle of a block's ground. */
function precinct(ground: Point[], area: number): Point[] | undefined {
  const [a, b, , d] = ground,
    wide = distance(a, b),
    deep = distance(a, d),
    room = [wide, deep].map(n => n - 2 * STREET_TO_PRECINCT_METERS),
    h = Math.min(room[1], Math.max(Math.sqrt(area), area / room[0])),
    w = Math.min(room[0], area / h);
  if (Math.min(w, h) < 40) return undefined;
  const at = (s: number, t: number): Point => [
    a[0] + ((b[0] - a[0]) / wide) * (wide / 2 + s) + ((d[0] - a[0]) / deep) * (deep / 2 + t),
    a[1] + ((b[1] - a[1]) / wide) * (wide / 2 + s) + ((d[1] - a[1]) / deep) * (deep / 2 + t)
  ];
  return [at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)];
}
