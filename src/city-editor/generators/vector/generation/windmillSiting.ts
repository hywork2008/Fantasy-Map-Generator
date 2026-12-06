import { WINDMILL_HUB_HEIGHT_METERS, WINDMILL_SAIL_RADIUS_METERS } from "@/buildings/mills/millDimensions";
import { windmillFacingRadians } from "@/city-editor/generators/aerialLandmarks";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { reliefHeightFunction } from "@/city-editor/generators/vector/relief";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorHousingHeights } from "./housingHeights";

/**
 * Where a windmill may stand (docs/plan/ce-windmill-siting.md, P9i-3): nothing upwind that takes its wind (W1, after
 * the Dutch mill-biotope rule), not downwind of a tannery (W2). Meshless only: the mesh editor keeps its own rule.
 */

/** Lowest point of a vertical sail above the mill's ground: the MV models' hub height less the sail radius. */
export const SAIL_FOOT_METERS = {
  post: WINDMILL_HUB_HEIGHT_METERS.post - WINDMILL_SAIL_RADIUS_METERS.post,
  tower: WINDMILL_HUB_HEIGHT_METERS.tower - WINDMILL_SAIL_RADIUS_METERS.tower
} as const;
/** W1: the biotope's inner ring, its outer reach, and the rise allowed per metre beyond the inner ring. */
const BIOTOPE_INNER_METERS = 100;
const BIOTOPE_REACH_METERS = 400;
const BIOTOPE_RISE_PER_METER = 1 / 30;
/** W1: half-angle of the upwind sector of the prevailing wind that is kept clear. */
const UPWIND_HALF_ANGLE = Math.PI / 3;
/** W2: how far downwind a tannery's stench is kept from a mill, and the sector's half-angle. Provisional. */
export const STENCH_REACH_METERS = 300;
const STENCH_HALF_ANGLE = Math.PI / 4;
/** W3: a mill keeps this far from a river's water: the banks are the water trades' (tanneries, their leats, bleaching
 * fields), and a windmill wants rising ground, not the valley floor. Provisional. */
const RIVER_BANK_CLEARANCE_METERS = 120;
/** Heights of what takes the wind: a stone wall's walk (a wooden one's), a church in a precinct, a castle. */
const STONE_WALL_METERS = 8;
const WOODEN_WALL_METERS = 4.5;
const PRECINCT_METERS = 15;
const CASTLE_METERS = 15;
/** A house's storey and its roof above the eaves. */
const STOREY_METERS = 3.6;
const ROOF_METERS = 2;
/** Spacing of the points an obstacle's outline is sampled at. */
const SAMPLE_METERS = 4;

/** The direction the town's mills face into the wind, radians CCW from east: the FMG prevailing wind, else the seeded
 * facing the mill placement draws first. */
export function vectorWindFacing(doc: VectorCityDocument): number {
  const blowToward = doc.site?.descriptor?.climate?.prevailingWindDeg;
  return typeof blowToward === "number" && Number.isFinite(blowToward)
    ? windmillFacingRadians(blowToward)
    : makeRng(`${doc.recipe.seed}:windmill`).range(0, Math.PI * 2);
}

/** W2: whether `target` lies in the stench carried downwind from `source` when the mills face `facing`. */
export function inStench(source: Point, target: Point, facing: number): boolean {
  const d: Point = [target[0] - source[0], target[1] - source[1]];
  return (
    Math.hypot(...d) <= STENCH_REACH_METERS &&
    angleBetween(d, [-Math.cos(facing), -Math.sin(facing)]) <= STENCH_HALF_ANGLE
  );
}

const angleBetween = (a: Point, b: Point) =>
  Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) || 1))));

function outline(ring: Point[], height: number, out: { at: Point; height: number }[]) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE_METERS));
    for (let k = 0; k < n; k++)
      out.push({ at: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], height });
  }
}

/**
 * W1 and W2 for the mills of a town. `stench` are the outlines of the works whose smell a mill keeps away from
 * (tanneries). The town's land stands for its houses, which are not laid yet when the mills are placed.
 */
export function vectorWindmillSiting(doc: VectorCityDocument, stench: Point[][] = []) {
  const facing = vectorWindFacing(doc),
    upwind: Point = [Math.cos(facing), Math.sin(facing)],
    ground = doc.environment?.relief ? reliefHeightFunction(doc.environment.relief) : () => 0,
    house = vectorHousingHeights(doc).expectedStoreys * STOREY_METERS + ROOF_METERS,
    obstacles: { at: Point; height: number }[] = [];
  for (const wall of Object.values(doc.paths).filter(p => p.role === "wall")) {
    const line = samplePath(wall).map(s => s.point),
      height = wall.width.leftMeters + wall.width.rightMeters >= 2 ? STONE_WALL_METERS : WOODEN_WALL_METERS;
    for (const s of line) obstacles.push({ at: s, height });
  }
  for (const part of doc.site?.domain ?? []) outline(part.outer, house, obstacles);
  for (const m of Object.values(doc.environment?.monasteries ?? {})) outline(m.precinct, PRECINCT_METERS, obstacles);
  for (const f of Object.values(doc.environment?.features ?? {}))
    if (f.kind === "castle") outline(f.boundary.outer, CASTLE_METERS, obstacles);
  for (const o of obstacles) o.height += ground(o.at);
  const sources = stench.map(ring => ring.map((p): Point => [p[0], p[1]]));
  /** W1: whether nothing upwind within the biotope stands above the line the mill's sails need. */
  const clearsWind = (center: Point, kind: "post" | "tower") => {
    const foot = SAIL_FOOT_METERS[kind] + ground(center);
    return obstacles.every(({ at, height }) => {
      const d: Point = [at[0] - center[0], at[1] - center[1]],
        x = Math.hypot(...d);
      if (x > BIOTOPE_REACH_METERS || angleBetween(d, upwind) > UPWIND_HALF_ANGLE) return true;
      return height <= foot + (x <= BIOTOPE_INNER_METERS ? 0 : x * BIOTOPE_RISE_PER_METER);
    });
  };
  /** W2: whether the point stands clear of every tannery's stench downwind of it. */
  const clearsStench = (center: Point) => sources.every(ring => ring.every(p => !inStench(p, center, facing)));
  /** W3: off the river banks, which the trades that need the water take (the tanners' row and its leat). */
  const rivers = Object.values(doc.paths)
      .filter(p => p.role === "river" && !p.id.includes("moat"))
      .map(p => ({ line: samplePath(p).map(q => q.point), half: Math.max(p.width.leftMeters, p.width.rightMeters) })),
    clearsBanks = (center: Point) =>
      rivers.every(
        r => r.line.length < 2 || nearestOnPolyline(center, r.line).dist - r.half > RIVER_BANK_CLEARANCE_METERS
      );
  return {
    facing,
    ground,
    clearsWind,
    clearsStench,
    clearsBanks,
    accepts: (c: Point, k: "post" | "tower") => clearsBanks(c) && clearsStench(c) && clearsWind(c, k)
  };
}
