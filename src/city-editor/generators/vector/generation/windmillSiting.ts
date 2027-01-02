import { WINDMILL_HUB_HEIGHT_METERS, WINDMILL_SAIL_RADIUS_METERS } from "@/buildings/mills/millDimensions";
import { windmillFacingRadians } from "@/city-editor/generators/aerialLandmarks";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { reliefHeightFunction } from "@/city-editor/generators/vector/relief";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { expectedVectorHouseStoreys, vectorHousingHeights } from "./housingHeights";
import { reachesBelowTown } from "./tanneryRowSteps/banks";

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
const UPWIND_COSINE = Math.cos(Math.PI / 3);
/** W2: how far downwind a tannery's stench is kept from a mill, and the sector's half-angle. Provisional. */
export const STENCH_REACH_METERS = 300;
const STENCH_HALF_ANGLE = Math.PI / 4;
/** W3: a mill keeps this far from a river below the town, whose banks are the tanners' (their yards and leats). Above
 * the town it may stand by the water. Provisional. */
const TANNERS_BANK_CLEARANCE_METERS = 120;
/** Heights of what takes the wind: a stone wall's walk (a wooden one's), a church in a precinct, a castle. */
const STONE_WALL_METERS = 8;
const WOODEN_WALL_METERS = 4.5;
const PRECINCT_METERS = 15;
const CASTLE_METERS = 15;
/** Storeys of the low houses along the roads out of the town. A hypothesis. */
const ROADSIDE_STOREYS = 1.5;
/** A house's storey and its roof above the eaves. */
const STOREY_METERS = 3.6;
const ROOF_METERS = 2;
/** A house by a road out of the town stands this far back from the road's edge: the middle of the house. */
const ROADSIDE_HOUSE_METERS = 5;
/** Behind one row of low houses the wind is back after this many times their height over the sails' foot. A hypothesis:
 * the biotope rule is for closed obstacles, and leaves a mill by a road no place where houses line it. */
const LEE_HEIGHTS = 10;
/** Farthest the land of one row of houses each side reaches from its road (`suburbs.ts` RIBBON_HALF_METERS, its corners
 * a little farther), and the least such land. */
const ROADSIDE_LAND_METERS = 40;
const ROADSIDE_LAND_MIN_M2 = 800;
/** Spacing of the points the ground upwind is looked at. */
const HILL_STEP_METERS = 50;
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

/** What takes the wind, at a point of its outline. */
interface Obstacle {
  at: Point;
  height: number;
}

function outline(ring: Point[], height: number, out: Obstacle[]) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE_METERS));
    for (let k = 0; k < n; k++)
      out.push({ at: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], height });
  }
}

const roadLines = (doc: VectorCityDocument) =>
  Object.values(doc.paths)
    .filter(p => p.role === "road")
    .map(p => ({
      line: samplePath(p).map(s => s.point),
      half: Math.max(p.width.leftMeters, p.width.rightMeters)
    }));

/** The plots in one row along the roads beyond the town: pieces of its land that nowhere reach far from a road. A part
 * of the town across its river, a crowded quarter at a gate and the yard of a works are none. */
export function suburbLand(doc: VectorCityDocument): VectorPolygon[] {
  const land = doc.site?.domain ?? [],
    areas = land.map(regionArea),
    town = areas.indexOf(Math.max(...areas)),
    roads = roadLines(doc);
  return land.filter(
    ({ outer }, i) =>
      i !== town &&
      areas[i] >= ROADSIDE_LAND_MIN_M2 &&
      outer.every(p => roads.some(({ line }) => nearestOnPolyline(p, line).dist <= ROADSIDE_LAND_METERS))
  );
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
    obstacles: Obstacle[] = [],
    // The houses in a row along the roads, apart from the town: low, and open gardens behind them.
    suburbs: Obstacle[] = [];
  for (const wall of Object.values(doc.paths).filter(p => p.role === "wall")) {
    const line = samplePath(wall).map(s => s.point),
      height = wall.width.leftMeters + wall.width.rightMeters >= 2 ? STONE_WALL_METERS : WOODEN_WALL_METERS;
    for (const s of line) obstacles.push({ at: s, height });
  }
  const beyond = suburbLand(doc);
  for (const part of doc.site?.domain ?? []) if (!beyond.includes(part)) outline(part.outer, house, obstacles);
  if (beyond.length) {
    const { historicalPeriod, requestedSettings } = doc.context,
      low =
        Math.min(
          ROADSIDE_STOREYS,
          expectedVectorHouseStoreys(historicalPeriod, requestedSettings, doc.site?.descriptor?.civilization?.tradition)
        ) *
          STOREY_METERS +
        ROOF_METERS;
    for (const { line, half } of roadLines(doc))
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let at = 0; at < length; at += SAMPLE_METERS)
          for (const off of [half + ROADSIDE_HOUSE_METERS, -half - ROADSIDE_HOUSE_METERS]) {
            const p: Point = [
              a[0] + ((b[0] - a[0]) * at - (b[1] - a[1]) * off) / length,
              a[1] + ((b[1] - a[1]) * at + (b[0] - a[0]) * off) / length
            ];
            if (beyond.some(({ outer }) => pointInPolygon(p, outer))) suburbs.push({ at: p, height: low });
          }
      }
  }
  for (const m of Object.values(doc.environment?.monasteries ?? {})) outline(m.precinct, PRECINCT_METERS, obstacles);
  for (const f of Object.values(doc.environment?.features ?? {}))
    if (f.kind === "castle") outline(f.boundary.outer, CASTLE_METERS, obstacles);
  for (const o of [...obstacles, ...suburbs]) o.height += ground(o.at);
  const sources = stench.map(ring => ring.map((p): Point => [p[0], p[1]]));
  /** W1: whether nothing upwind within the biotope stands above the line the mill's sails need; `bySuburb`: past the
   * lee of the houses along the roads is enough. */
  const clearsWind = (center: Point, kind: "post" | "tower", bySuburb = false) => {
    const foot = SAIL_FOOT_METERS[kind] + ground(center);
    const clears = ({ at, height }: Obstacle, lee = false) => {
      if (height <= foot) return true;
      const dx = at[0] - center[0],
        dy = at[1] - center[1],
        x = Math.hypot(dx, dy);
      // Out of reach, or not upwind.
      if (x > BIOTOPE_REACH_METERS || dx * upwind[0] + dy * upwind[1] < x * UPWIND_COSINE) return true;
      if (lee) return x >= (height - foot) * LEE_HEIGHTS;
      return x > BIOTOPE_INNER_METERS && height <= foot + x * BIOTOPE_RISE_PER_METER;
    };
    return obstacles.every(o => clears(o)) && suburbs.every(o => clears(o, bySuburb));
  };
  /** How far the ground upwind rises above the same line, in metres: a hillside takes the wind as a wall does. */
  const hillUpwind = (center: Point, kind: "post" | "tower") => {
    if (!doc.environment?.relief) return 0;
    const foot = SAIL_FOOT_METERS[kind] + ground(center);
    let over = 0;
    for (const turn of [-60, -30, 0, 30, 60]) {
      const angle = facing + (turn * Math.PI) / 180;
      for (let x = HILL_STEP_METERS; x <= BIOTOPE_REACH_METERS; x += HILL_STEP_METERS)
        over = Math.max(
          over,
          ground([center[0] + Math.cos(angle) * x, center[1] + Math.sin(angle) * x]) - foot - x * BIOTOPE_RISE_PER_METER
        );
    }
    return over;
  };
  /** W2: whether the point stands clear of every tannery's stench downwind of it. */
  const clearsStench = (center: Point) => sources.every(ring => ring.every(p => !inStench(p, center, facing)));
  /** W3: off the river below the town, whose banks the tanners' row and its leat take. */
  const below = reachesBelowTown(doc),
    clearsBanks = (center: Point) =>
      below.every(
        ({ points, halfMeters }) => nearestOnPolyline(center, points).dist - halfMeters > TANNERS_BANK_CLEARANCE_METERS
      );
  return {
    facing,
    ground,
    clearsWind,
    hillUpwind,
    clearsStench,
    clearsBanks,
    accepts: (c: Point, k: "post" | "tower", bySuburb = false) =>
      clearsBanks(c) && clearsStench(c) && clearsWind(c, k, bySuburb)
  };
}
