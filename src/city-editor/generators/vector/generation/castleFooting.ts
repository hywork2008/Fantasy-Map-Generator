/**
 * A castle standing on the ground as it lies (docs/plan/ce-meshless-natural-fort-terrain.md §5.2,
 * `castle.footing: "ground"`): only the court inside its gate is levelled. Each stretch of wall, tower and building
 * stands on the highest ground under it, and stone carries it down to the lowest; the curtain steps down the slope.
 */
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorEarthwork } from "@/city-editor/types/vector/relief";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { convexOverlap, distanceToRing, rect, within } from "./castleTierPlan";
import { FORT_FACILITY_CATALOG, type FortFacilityLayoutResult, type PlacedFortFacility } from "./fortFacilities";

type HeightAt = (p: Point) => number;

export const CASTLE_COURT_ID = `${CASTLE_FEATURE_ID}:court`;

/** The levelled court: a square of this side, by the castle's size, just inside the gate and through its passage. */
const COURT_SIDE_SHARE = 0.2;
const COURT_SIDE_METERS = [12, 24] as const;
const COURT_OUT_METERS = 3;
const COURT_WALL_CLEAR_METERS = 4;
/** The court is cut or filled no more than this; a steeper slope gets a smaller court. */
const COURT_MAX_WORK_METERS = 2.5;
const COURT_RUN_METERS = 5;
/** A stretch of curtain is stepped where the ground under it has fallen this much, and is no shorter than this. */
const WALL_STEP_METERS = 2.5;
const WALL_STRETCH_MIN_METERS = 5;
/** The curtain is level this far either side of a gate: the gatehouse stands on one stretch. */
const GATE_LEVEL_METERS = 6;
/** A tower's foot takes in the ground this far round it. */
const TOWER_REACH_METERS = 4;
/** A building is dug this far into the slope behind it, and its podium stands no higher than this in front. */
const BUILDING_CUT_METERS = 0.8;
const BUILDING_MAX_FALL_METERS = 6;
const BUILDING_GAP_METERS = 2.5;
const BUILDING_STEP_METERS = 3;
/** The way in from the gate, kept open across the court. */
const PASSAGE_HALF_METERS = 3.5;

const unit = (a: Point, b: Point): Point => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
};

/** The curtain's side the gate stands on, and the way in from it. */
function gateSide(ring: readonly Point[], gate: Point): { along: Point; inward: Point } {
  let best = Infinity,
    along: Point = [1, 0];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      d = pointSegmentDistance(gate, a, b);
    if (d < best) {
      best = d;
      along = unit(a, b);
    }
  });
  const left: Point = [-along[1], along[0]],
    inside = pointInPolygon([gate[0] + left[0], gate[1] + left[1]], ring as Point[]);
  return { along, inward: inside ? left : [-left[0], -left[1]] };
}

/** The court's floor inside the gate (§5.2, 2): the one piece of ground the castle levels within its walls. */
export function castleCourtEarthwork(
  ring: readonly Point[],
  gate: Point,
  areaM2: number,
  heightAt: HeightAt
): Extract<VectorEarthwork, { kind: "platform" }> {
  const { along, inward } = gateSide(ring, gate),
    at = (s: number, t: number): Point => [
      gate[0] + inward[0] * s + along[0] * t,
      gate[1] + inward[1] * s + along[1] * t
    ];
  let side = Math.max(COURT_SIDE_METERS[0], Math.min(COURT_SIDE_METERS[1], Math.sqrt(areaM2) * COURT_SIDE_SHARE)),
    outline: Point[] = [],
    level = heightAt(gate);
  for (; ; side -= 2) {
    const depth = side,
      half = side / 2;
    outline = [at(-COURT_OUT_METERS, -half), at(-COURT_OUT_METERS, half), at(depth, half), at(depth, -half)];
    const heights: number[] = [];
    for (let i = 0; i <= 4; i++)
      for (let j = 0; j <= 4; j++)
        heights.push(heightAt(at(((depth + COURT_OUT_METERS) * i) / 4 - COURT_OUT_METERS, side * (j / 4 - 0.5))));
    const low = Math.min(...heights),
      high = Math.max(...heights);
    level = (low + high) / 2;
    if (side <= COURT_SIDE_METERS[0]) break;
    if (
      high - low <= 2 * COURT_MAX_WORK_METERS &&
      outline
        .slice(2)
        .every(p => pointInPolygon(p, ring as Point[]) && distanceToRing(p, ring) >= COURT_WALL_CLEAR_METERS)
    )
      break;
  }
  return {
    kind: "platform",
    id: CASTLE_COURT_ID,
    ownerId: CASTLE_FEATURE_ID,
    outline,
    levelMeters: Math.round(level * 100) / 100,
    edge: "slope",
    runMeters: COURT_RUN_METERS
  };
}

interface Stretch {
  a: Point;
  b: Point;
  level: number;
}

/** A closed wall on the ground: its stretches and the level each stands at. */
export interface WallFooting {
  levelAt: (p: Point) => number;
  /** The level of a tower on the wall: over every stretch that meets it. */
  towerLevelAt: (p: Point) => number;
}

/** Where each stretch of the closed wall `ring` stands (§5.2, 3). `gates` stand at `gateLevel` where given. */
export function footWall(
  ring: readonly Point[],
  gates: readonly { point: Point; level?: number }[],
  heightAt: HeightAt
): WallFooting {
  const stretches: Stretch[] = [];
  ring.forEach((from, i) => {
    const to = ring[(i + 1) % ring.length],
      length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length < 1e-6) return;
    const u = unit(from, to),
      at = (s: number): Point => [from[0] + u[0] * s, from[1] + u[1] * s],
      zones = gates
        .filter(g => pointSegmentDistance(g.point, from, to) < 0.5)
        .map(g => {
          const s = (g.point[0] - from[0]) * u[0] + (g.point[1] - from[1]) * u[1];
          return {
            from: Math.max(0, s - GATE_LEVEL_METERS),
            to: Math.min(length, s + GATE_LEVEL_METERS),
            level: g.level ?? heightAt(g.point)
          };
        })
        .sort((p, q) => p.from - q.from),
      lay = (s0: number, s1: number) => {
        if (s1 - s0 < 0.05) return;
        // As many equal stretches as the ground's fall along them asks for.
        const heights: number[] = [],
          k = Math.max(1, Math.ceil(s1 - s0));
        for (let j = 0; j <= k; j++) heights.push(heightAt(at(s0 + ((s1 - s0) * j) / k)));
        const most = Math.max(1, Math.floor((s1 - s0) / WALL_STRETCH_MIN_METERS)),
          count = Math.min(
            most,
            Math.max(1, Math.ceil((Math.max(...heights) - Math.min(...heights)) / WALL_STEP_METERS))
          );
        for (let j = 0; j < count; j++) {
          const lo = Math.floor((k * j) / count),
            hi = Math.ceil((k * (j + 1)) / count);
          stretches.push({
            a: at(s0 + ((s1 - s0) * j) / count),
            b: at(s0 + ((s1 - s0) * (j + 1)) / count),
            level: Math.max(...heights.slice(lo, hi + 1))
          });
        }
      };
    let done = 0;
    for (const zone of zones) {
      lay(done, zone.from);
      stretches.push({ a: at(zone.from), b: at(zone.to), level: zone.level });
      done = zone.to;
    }
    lay(done, length);
  });
  const nearest = (p: Point) => {
    let best = stretches[0],
      least = Infinity;
    for (const s of stretches) {
      const d = pointSegmentDistance(p, s.a, s.b);
      if (d < least - 1e-9) {
        least = d;
        best = s;
      }
    }
    return best;
  };
  return {
    levelAt: p => nearest(p).level,
    towerLevelAt: p =>
      Math.max(
        nearest(p).level,
        ...stretches.filter(s => pointSegmentDistance(p, s.a, s.b) <= TOWER_REACH_METERS).map(s => s.level)
      )
  };
}

/** Where a building would rather stand: `height` wants the high ground, `gate` the gate's side, `wall` the curtain. */
function wants(id: string): { height: number; gate: number; wall: number } {
  if (id.startsWith("fort.keep-tower.")) return { height: 1.6, gate: 0, wall: 0.1 };
  if (id === "fort.officers-hall" || id === "fort.chapel") return { height: 0.8, gate: 0, wall: 0.2 };
  if (id === "fort.stables" || id === "fort.guard-post" || id === "fort.armory-smithy")
    return { height: 0, gate: 0.8, wall: 0.4 };
  if (id === "fort.well-cistern") return { height: 0, gate: 0.3, wall: 0 };
  return { height: 0, gate: 0.1, wall: 0.7 };
}

/**
 * The buildings a flat ward's layout chose, set on the ground (§5.2, 3): along the curtain or the slope's contour,
 * where the ground under each falls least, on floors of their own. What finds no such ground is left out, the
 * garrison it would have housed counted to the camp.
 */
export function facilitiesOnGround(
  layout: FortFacilityLayoutResult,
  ring: Point[],
  gate: Point,
  court: readonly Point[] | undefined,
  baseMeters: number,
  heightAt: HeightAt,
  insetMeters: number
): FortFacilityLayoutResult {
  const { inward, along } = gateSide(ring, gate),
    xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    step = BUILDING_STEP_METERS,
    columns = Math.ceil((Math.max(...xs) - x0) / step) + 2,
    rows = Math.ceil((Math.max(...ys) - y0) / step) + 2,
    z = new Float64Array(columns * rows);
  for (let r = 0; r < rows; r++)
    for (let q = 0; q < columns; q++) z[r * columns + q] = heightAt([x0 + q * step, y0 + r * step]);
  // The ground between the lattice's points: many places are tried for each building.
  const ground = (p: Point) => {
    const x = Math.max(0, Math.min(columns - 1.001, (p[0] - x0) / step)),
      y = Math.max(0, Math.min(rows - 1.001, (p[1] - y0) / step)),
      q = Math.floor(x),
      r = Math.floor(y),
      s = x - q,
      t = y - r,
      i = r * columns + q;
    return (z[i] * (1 - s) + z[i + 1] * s) * (1 - t) + (z[i + columns] * (1 - s) + z[i + columns + 1] * s) * t;
  };
  const spots: { p: Point; wall: number; angles: number[]; z: number }[] = [];
  for (let r = 0; r < rows; r++)
    for (let q = 0; q < columns; q++) {
      const p: Point = [x0 + q * step, y0 + r * step];
      if (!pointInPolygon(p, ring)) continue;
      let wall = Infinity,
        side = 0;
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length],
          d = pointSegmentDistance(p, a, b);
        if (d < wall) {
          wall = d;
          side = Math.atan2(b[1] - a[1], b[0] - a[0]);
        }
      });
      const gx = ground([p[0] + 4, p[1]]) - ground([p[0] - 4, p[1]]),
        gy = ground([p[0], p[1] + 4]) - ground([p[0], p[1] - 4]),
        contour = Math.atan2(gx, -gy);
      spots.push({ p, wall, angles: Math.hypot(gx, gy) > 0.6 ? [side, contour] : [side], z: ground(p) });
    }
  const lowest = Math.min(...spots.map(s => s.z)),
    tall = Math.max(1, Math.max(...spots.map(s => s.z)) - lowest),
    reach = Math.max(...spots.map(s => Math.hypot(s.p[0] - gate[0], s.p[1] - gate[1])), 1),
    middle = court ? polygonCentroid(court as Point[]) : polygonCentroid(ring),
    // The court and the way in from the gate stay open.
    clear: Point[][] = [
      ...(court ? [court as Point[]] : []),
      [
        [gate[0] - along[0] * PASSAGE_HALF_METERS, gate[1] - along[1] * PASSAGE_HALF_METERS],
        [gate[0] + along[0] * PASSAGE_HALF_METERS, gate[1] + along[1] * PASSAGE_HALF_METERS],
        [
          gate[0] + along[0] * PASSAGE_HALF_METERS + inward[0] * 14,
          gate[1] + along[1] * PASSAGE_HALF_METERS + inward[1] * 14
        ],
        [
          gate[0] - along[0] * PASSAGE_HALF_METERS + inward[0] * 14,
          gate[1] - along[1] * PASSAGE_HALF_METERS + inward[1] * 14
        ]
      ]
    ],
    /** The lowest and highest ground under a footprint: its corners, its sides' middles and its own. */
    under = (footprint: readonly Point[]) => {
      let low = Infinity,
        high = -Infinity;
      const read = (p: Point) => {
        const h = ground(p);
        low = Math.min(low, h);
        high = Math.max(high, h);
      };
      footprint.forEach((a, i) => {
        const b = footprint[(i + 1) % footprint.length];
        read(a);
        read([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      });
      read(polygonCentroid(footprint as Point[]));
      return { low, high };
    },
    placed = new Map<string, PlacedFortFacility>(),
    movable = layout.facilities.filter(f => FORT_FACILITY_CATALOG[f.fortFacilityId].category !== "approach"),
    first = (f: PlacedFortFacility) => (f.fortFacilityId.startsWith("fort.keep-tower.") ? 1 : 0),
    order = [...movable].sort(
      (a, b) => first(b) - first(a) || b.widthMeters * b.depthMeters - a.widthMeters * a.depthMeters
    );
  /** Every place a building of one kind may stand, the best first: the ground is read once for all of that kind. */
  const placesFor = (f: PlacedFortFacility) => {
    const want = wants(f.fortFacilityId),
      least = insetMeters + Math.min(f.widthMeters, f.depthMeters) / 2,
      tries: { score: number; footprint: Point[]; low: number; high: number; p: Point }[] = [];
    for (const spot of spots) {
      if (spot.wall < least) continue;
      for (const angle of spot.angles)
        for (const turn of [0, Math.PI / 2]) {
          // The back wall is the footprint's first side: its front looks to the court.
          const front: Point = [-Math.sin(angle + turn), Math.cos(angle + turn)],
            facing = (middle[0] - spot.p[0]) * front[0] + (middle[1] - spot.p[1]) * front[1] >= 0,
            footprint = rect(spot.p, angle + turn + (facing ? 0 : Math.PI), f.widthMeters, f.depthMeters),
            { low, high } = under(footprint);
          if (high - low > BUILDING_MAX_FALL_METERS) continue;
          tries.push({
            footprint,
            low,
            high,
            p: spot.p,
            score:
              (high - low) * 0.22 +
              (want.height * (tall - (spot.z - lowest))) / tall +
              (want.gate * Math.hypot(spot.p[0] - gate[0], spot.p[1] - gate[1])) / reach +
              want.wall * Math.min(1, (spot.wall - least) / 25)
          });
        }
    }
    return tries.sort((a, b) => a.score - b.score);
  };
  // What is taken stays taken: a kind's search goes on from where its last building was set.
  const places = new Map<string, { tries: ReturnType<typeof placesFor>; next: number }>();
  for (const f of order) {
    const kind = `${f.fortFacilityId}:${f.widthMeters}:${f.depthMeters}`,
      search = places.get(kind) ?? { tries: placesFor(f), next: 0 };
    places.set(kind, search);
    let found: (typeof search.tries)[number] | undefined;
    for (; search.next < search.tries.length && !found; search.next++) {
      const t = search.tries[search.next],
        c = polygonCentroid(t.footprint),
        a = Math.atan2(t.footprint[1][1] - t.footprint[0][1], t.footprint[1][0] - t.footprint[0][0]),
        padded = rect(c, a, f.widthMeters + 2 * BUILDING_GAP_METERS, f.depthMeters + 2 * BUILDING_GAP_METERS);
      if (!clear.some(o => convexOverlap(padded, o)) && within(t.footprint, ring, insetMeters)) found = t;
    }
    if (!found) continue;
    clear.push(found.footprint);
    const floor = Math.max(found.low, found.high - BUILDING_CUT_METERS),
      [a, b] = found.footprint,
      centre = polygonCentroid(found.footprint);
    let highSide: Point | undefined;
    if (f.highSide) {
      let least = Infinity;
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length],
          l = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2,
          t = l
            ? Math.max(0, Math.min(1, ((centre[0] - p[0]) * (q[0] - p[0]) + (centre[1] - p[1]) * (q[1] - p[1])) / l))
            : 0,
          at: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t],
          d = Math.hypot(at[0] - centre[0], at[1] - centre[1]);
        if (d < least) {
          least = d;
          highSide = at;
        }
      });
    }
    placed.set(f.id, {
      ...f,
      center: centre,
      facingRadians: Math.atan2(b[1] - a[1], b[0] - a[0]),
      footprint: found.footprint,
      elevationMeters: Math.round((floor - baseMeters) * 100) / 100,
      foundationSkirtMeters: Math.max(f.foundationSkirtMeters, floor - found.low + 1.5),
      ...(highSide ? { highSide } : {})
    });
  }
  const dropped = movable.filter(f => !placed.has(f.id)),
    lost = dropped.reduce((n, f) => n + f.capacity, 0),
    result: FortFacilityLayoutResult = {
      ...layout,
      facilities: layout.facilities.flatMap(f => (movable.includes(f) ? (placed.get(f.id) ?? []) : [f])),
      castleHoused: layout.castleHoused - lost,
      overflowPopulation: layout.overflowPopulation + lost,
      circulation: [],
      ...(dropped.length ? { unplacedOnTiers: dropped.map(f => f.fortFacilityId) } : {})
    };
  delete result.trainingYard;
  return result;
}
