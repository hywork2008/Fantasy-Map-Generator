/**
 * The scattered castle's outposts as they are drawn (docs/plan/ce-meshless-fort-scattered-castle.md §6, §7): each
 * saved floor's walls, gates, tower and guardhouse laid again from the way up and the ground, in plan coordinates for
 * the 2D view, and as one castle kit's parts each for the 3D view. A gate's wing walls step down the ground beside the
 * road; a ward's wall rings its floor, open where the road comes in and goes out. An outpost the road no longer crosses
 * (its way up edited by hand) keeps its walls but loses its gates, and is reported (`castle-outpost-orphan`) until the
 * castle is laid anew.
 */
import type { CastleKitInput, KitMaterial, KitPoint } from "@/buildings/fortresses/castleKit";
import { bufferPolygon, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { CASTLE_FEATURE_ID } from "./castleIds";
import {
  CASTLE_OUTPOST_ID_PREFIX,
  type CastleOutpost,
  type CastleOutpostKind,
  type CastleOutpostSearchInput,
  castleOutpostGateWings,
  castleOutpostStation,
  castleOutpostsFromEarthworks,
  isCastleOutpostId
} from "./castleOutposts";
import { castleOutpostSearchInput } from "./castleWorks";

/** The main castle's curtain the outposts' walls follow (§7.1): its material, its height and its thickness. */
export interface CastleOutpostWallSpec {
  material: KitMaterial;
  heightMeters: number;
  thicknessMeters: number;
}

/** An outpost's walls are this share of the main castle's curtain, in height and thickness (§7.1). */
export const CASTLE_OUTPOST_WALL_SHARE = 0.7;
/** The main castle's curtain when none is drawn: a stone wall as `castleAssemblyInput` raises one. */
const DEFAULT_WALL: CastleOutpostWallSpec = { material: "stone", heightMeters: 9, thicknessMeters: 2.9 };
/** A gate's passage: the way up's width (`APPROACH_HALF_WIDTH_METERS` either side). */
const GATE_WIDTH_METERS = 4;
/** A wing wall steps down the ground where it falls more than this along one stretch. */
const WING_STEP_METERS = 1.2;
/** Under every wall a little foundation, so it meets the ground between the points it is read at. */
const FOOTING_METERS = 0.5;
/** A watch tower on its base (§2.1, §4.3). */
const WATCH_TOWER = { radiusMeters: 3, heightMeters: 11 };
/** A ward's guardhouse (§2.1): its length and depth tried largest first, its height, its clearance from the road. */
const GUARDHOUSE = {
  sizes: [
    [8, 5],
    [7, 4],
    [6, 3.5]
  ] as const,
  heightMeters: 4.5,
  roadClearMeters: 0.5
};
/** The road over an outpost's floor is read this finely (§6). */
const ROUTE_STEP_METERS = 0.5;

/** One outpost's works in plan coordinates (§7). Levels are the ground's, metres. */
export interface CastleOutpostWorks {
  id: string;
  k: number;
  kind: CastleOutpostKind;
  levelMeters: number;
  /** The road no longer crosses its floor (§6): its gates are left out. */
  orphan: boolean;
  /** A point on the castle's side: the walls' battlements face away from it. */
  inside: Point;
  /** A ward's court: its floor inside its wall. */
  court?: Point[];
  /** Each stretch of wall on its own foot: a wing's steps, a ward's two runs between its gates. */
  /**
   * Each stretch of wall on its own foot: a wing's steps, a ward's two runs between its gates. `skirtsMeters[i]` is how
   * far the ground falls below its foot under `line[i]`–`line[i + 1]` (§7.1: the wall's skirt reaches down to it).
   */
  walls: { line: Point[]; closed: boolean; baseMeters: number; skirtsMeters: number[] }[];
  /** `along` is the wall's direction at the gate. */
  gates: { at: Point; along: Point; widthMeters: number; skirtMeters: number }[];
  towers: { at: Point; radiusMeters: number; heightMeters: number }[];
  /** A ward's guardhouse: a rectangle, its first side along its length. */
  buildings: Point[][];
}

/** Whether the road crosses `outline` (§6): a point of it, read every half metre, inside. */
export function routeCrossesOutpost(route: readonly Point[], outline: Point[]): boolean {
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / ROUTE_STEP_METERS));
    for (let k = 0; k <= n; k++)
      if (pointInPolygon([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], outline)) return true;
  }
  return false;
}

/**
 * `line` cut into stretches whose ground rises or falls no more than `WING_STEP_METERS` along each, every stretch on its
 * lowest ground (§7.1: a wing wall's foot steps with the ground), so no stretch stands above the ground anywhere. Two
 * neighbouring stretches share their meeting point.
 */
export function steppedWallRuns(
  line: readonly Point[],
  ground: (p: Point) => number
): { line: Point[]; base: number }[] {
  const heights = line.map(ground),
    runs: { line: Point[]; base: number }[] = [];
  let start = 0;
  while (start < line.length - 1) {
    let end = start + 1,
      low = Math.min(heights[start], heights[end]),
      high = Math.max(heights[start], heights[end]);
    while (end + 1 < line.length) {
      const h = heights[end + 1];
      if (Math.max(high, h) - Math.min(low, h) > WING_STEP_METERS) break;
      low = Math.min(low, h);
      high = Math.max(high, h);
      end++;
    }
    runs.push({ line: line.slice(start, end + 1).map(p => [p[0], p[1]] as Point), base: low });
    start = end;
  }
  return runs;
}

/** Where `route` crosses the closed `ring`: along the ring from its first point, along the route, and the ring's edge. */
function ringCrossings(
  route: readonly Point[],
  ring: readonly Point[]
): { onRing: number; onRoute: number; at: Point; along: Point }[] {
  const out: { onRing: number; onRoute: number; at: Point; along: Point }[] = [];
  let ringWalked = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      ex = b[0] - a[0],
      ey = b[1] - a[1],
      edge = Math.hypot(ex, ey);
    if (edge < 1e-9) continue;
    let routeWalked = 0;
    for (let j = 1; j < route.length; j++) {
      const p = route[j - 1],
        q = route[j],
        rx = q[0] - p[0],
        ry = q[1] - p[1],
        leg = Math.hypot(rx, ry),
        den = ex * ry - ey * rx;
      if (leg > 1e-9 && Math.abs(den) > 1e-12) {
        const t = ((p[0] - a[0]) * ry - (p[1] - a[1]) * rx) / den,
          u = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / den;
        if (t >= 0 && t < 1 && u >= 0 && u <= 1)
          out.push({
            onRing: ringWalked + t * edge,
            onRoute: routeWalked + u * leg,
            at: [a[0] + ex * t, a[1] + ey * t],
            along: [ex / edge, ey / edge]
          });
      }
      routeWalked += leg;
    }
    ringWalked += edge;
  }
  return out;
}

/** The stretch of the closed `ring` from `from` to `to` along it (wrapping past its first point). */
function ringArc(ring: readonly Point[], from: number, to: number): Point[] {
  const starts: number[] = [];
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const b = ring[(i + 1) % ring.length];
    starts.push(total);
    total += Math.hypot(b[0] - ring[i][0], b[1] - ring[i][1]);
  }
  const wrap = (s: number) => ((s % total) + total) % total,
    at = (s: number): Point => {
      const w = wrap(s);
      let i = starts.length - 1;
      while (i > 0 && starts[i] > w) i--;
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        t = (w - starts[i]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    },
    span = wrap(to - from),
    // The ring's corners the arc passes, in order along it.
    corners = ring
      .map((p, i) => ({ p: [p[0], p[1]] as Point, past: wrap(starts[i] - from) }))
      .filter(c => c.past > 1e-6 && c.past < span - 1e-6)
      .sort((a, b) => a.past - b.past)
      .map(c => c.p);
  return [at(from), ...corners, at(to)];
}

/** `ring` without corners nearer than `meters` to the last kept one: a strip's notches where its stations bunch. */
function sparseRing(ring: readonly Point[], meters: number): Point[] {
  const out: Point[] = [];
  for (const p of ring) {
    const last = out.at(-1);
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= meters) out.push([p[0], p[1]]);
  }
  while (out.length > 3 && Math.hypot(out[0][0] - out.at(-1)![0], out[0][1] - out.at(-1)![1]) < meters) out.pop();
  return out;
}

/**
 * A ward's wall line (§7.1): its floor's edge `inset` in, so the wall stands on the floor and not half over the drop
 * beyond it. A floor bent round a hairpin, or notched where the road's stations bunch, folds the mitred inset: then the
 * notches are dropped, then the corners moved along their bisectors. Only a floor too narrow for any keeps its wall on
 * its edge (N4-4).
 */
function wardWallRing(outline: Point[], inset: number): Point[] {
  for (const ring of [outline, sparseRing(outline, 1)]) {
    if (ring.length < 3) continue;
    try {
      return offsetRing(ring, -inset);
    } catch {
      const bent = bufferPolygon(
        ring,
        ring.map(() => inset)
      );
      if (bent.length >= 3 && simpleContour(bent, true) && bent.every(p => pointInPolygon(p, outline))) return bent;
    }
  }
  return outline;
}

/** A rectangle centred on `c`, `length` along `u` and `depth` across it, its first side along its length. */
function rectangle(c: Point, u: Point, length: number, depth: number): Point[] {
  const n: Point = [-u[1], u[0]],
    l = length / 2,
    d = depth / 2;
  return [
    [c[0] - u[0] * l - n[0] * d, c[1] - u[1] * l - n[1] * d],
    [c[0] + u[0] * l - n[0] * d, c[1] + u[1] * l - n[1] * d],
    [c[0] + u[0] * l + n[0] * d, c[1] + u[1] * l + n[1] * d],
    [c[0] - u[0] * l + n[0] * d, c[1] - u[1] * l + n[1] * d]
  ];
}

const nearRoute = (route: readonly Point[], p: Point, within: number) => {
  for (let i = 1; i < route.length; i++) if (pointSegmentDistance(p, route[i - 1], route[i]) < within) return true;
  return false;
};

/**
 * A ward's guardhouse (§2.1): beside the road at the middle of the ward, on whichever side its floor has room, inside
 * the wall and clear of the road. Nothing where neither side has.
 */
function guardhouse(
  ring: Point[],
  route: readonly Point[],
  station: { point: Point; along: Point },
  roadHalfWidth: number
): Point[] | undefined {
  const { point, along } = station,
    n: Point = [-along[1], along[0]];
  for (const [length, depth] of GUARDHOUSE.sizes)
    for (const side of [1, -1]) {
      const reach = roadHalfWidth + GUARDHOUSE.roadClearMeters + depth / 2,
        c: Point = [point[0] + n[0] * side * reach, point[1] + n[1] * side * reach],
        house = rectangle(c, along, length, depth),
        edges = house.flatMap((p, i) => {
          const q = house[(i + 1) % house.length];
          return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Point];
        });
      if (
        edges.every(p => pointInPolygon(p, ring)) &&
        !edges.some(p => nearRoute(route, p, roadHalfWidth + GUARDHOUSE.roadClearMeters - 1e-6))
      )
        return house;
    }
  return undefined;
}

/**
 * One outpost's works (§7) laid again from the way up (`input.route`, down from the main castle's gate) and the finished
 * ground (`input.ground`). A gate's wings reach as `castleOutpostGateWings` finds them; where it finds none the gate
 * stands alone.
 */
export function castleOutpostWorks(
  outpost: CastleOutpost,
  input: Pick<CastleOutpostSearchInput, "route" | "ground" | "blocked" | "obstacles" | "roads">,
  options: { wallThicknessMeters: number; roadHalfWidthMeters?: number }
): CastleOutpostWorks {
  const works = layOutpostWorks(outpost, input, options);
  // A ward's wall stands half its thickness in from its floor's edge, where the ground read between the floor and the
  // drop below it falls short of the floor's level; a wing's foot is its stretch's lowest ground read every metre.
  for (const wall of works.walls) wall.skirtsMeters = wallSkirts(wall, input.ground);
  return works;
}

/** How far the ground falls below `wall`'s foot under each of its stretches, read every quarter metre. */
function wallSkirts(
  wall: Pick<CastleOutpostWorks["walls"][number], "line" | "closed" | "baseMeters">,
  ground: (p: Point) => number
): number[] {
  const count = wall.closed ? wall.line.length : wall.line.length - 1,
    out: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = wall.line[i],
      b = wall.line[(i + 1) % wall.line.length],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 4));
    let low = Infinity;
    for (let k = 0; k <= n; k++)
      low = Math.min(low, ground([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]));
    out.push(Math.max(0, wall.baseMeters - low));
  }
  return out;
}

function layOutpostWorks(
  outpost: CastleOutpost,
  input: Pick<CastleOutpostSearchInput, "route" | "ground" | "blocked" | "obstacles" | "roads">,
  options: { wallThicknessMeters: number; roadHalfWidthMeters?: number }
): CastleOutpostWorks {
  const { route, ground } = input,
    level = outpost.levelMeters,
    roadHalf = options.roadHalfWidthMeters ?? GATE_WIDTH_METERS / 2,
    thickness = options.wallThicknessMeters,
    station = castleOutpostStation(outpost, route),
    centre = polygonCentroid(outpost.outline),
    orphan = outpost.kind !== "tower" && !routeCrossesOutpost(route, outpost.outline),
    // Up the way up, towards the main castle: the outposts face down it.
    inside: Point = station
      ? [station.point[0] - station.along[0] * 20, station.point[1] - station.along[1] * 20]
      : centre,
    works: CastleOutpostWorks = {
      id: outpost.id,
      k: outpost.k,
      kind: outpost.kind,
      levelMeters: level,
      orphan,
      inside,
      walls: [],
      gates: [],
      towers: [],
      buildings: []
    };
  const skirtUnder = (points: Point[]) => Math.max(0, level - Math.min(...points.map(ground)));
  if (outpost.kind === "tower") {
    works.towers.push({ at: centre, ...WATCH_TOWER });
    return works;
  }
  if (outpost.kind === "gate") {
    const wings = castleOutpostGateWings(outpost, input);
    if (wings && "wings" in wings)
      for (const wing of wings.wings)
        for (const run of steppedWallRuns(wing, ground))
          works.walls.push({ line: run.line, closed: false, baseMeters: run.base, skirtsMeters: [] });
    if (!orphan && station) {
      const across: Point = [-station.along[1], station.along[0]],
        pier = GATE_WIDTH_METERS / 2 + 2.2,
        depth = thickness / 2 + 1.5;
      works.gates.push({
        at: station.point,
        along: across,
        widthMeters: GATE_WIDTH_METERS,
        skirtMeters: skirtUnder(
          [-1, 1].flatMap(s =>
            [-1, 1].map(
              t =>
                [
                  station.point[0] + across[0] * s * pier + station.along[0] * t * depth,
                  station.point[1] + across[1] * s * pier + station.along[1] * t * depth
                ] as Point
            )
          )
        )
      });
    }
    return works;
  }
  // A ward: its wall on its floor's edge, half its thickness in, so it stands on the floor.
  const ring = wardWallRing(outpost.outline, thickness / 2);
  works.inside = centre;
  works.court = ring;
  const crossings = orphan ? [] : ringCrossings(route, ring).sort((a, b) => a.onRoute - b.onRoute),
    ends = crossings.length >= 2 ? [crossings[0], crossings.at(-1)!] : [];
  if (ends.length === 2 && Math.abs(ends[0].onRing - ends[1].onRing) > GATE_WIDTH_METERS) {
    const [a, b] = [...ends].sort((p, q) => p.onRing - q.onRing),
      gap = GATE_WIDTH_METERS / 2;
    for (const [from, to] of [
      [a.onRing + gap, b.onRing - gap],
      [b.onRing + gap, a.onRing - gap]
    ])
      works.walls.push({ line: ringArc(ring, from, to), closed: false, baseMeters: level, skirtsMeters: [] });
    for (const end of ends)
      works.gates.push({ at: end.at, along: end.along, widthMeters: GATE_WIDTH_METERS, skirtMeters: 0 });
  } else
    works.walls.push({ line: ring.map(p => [p[0], p[1]] as Point), closed: true, baseMeters: level, skirtsMeters: [] });
  const inner = route.filter(p => pointInPolygon(p, ring)),
    middle = station && pointInPolygon(station.point, ring) ? station : undefined;
  if (middle || inner.length) {
    const house = guardhouse(ring, route, middle ?? { point: inner[0], along: station?.along ?? [1, 0] }, roadHalf);
    if (house) works.buildings.push(house);
  }
  return works;
}

/** Plan to the kit's ground: `[x, -y]`, as the main castle's (`vectorCastleAssembly`). */
const toGround = (p: Point): KitPoint => [p[0], -p[1]];

/**
 * One outpost's works as the castle kit's parts (§7.1), its own kit apart from the main castle's (id
 * `feature:castle:outpost:<k>`), on its floor at `baseMeters`. Walls are `CASTLE_OUTPOST_WALL_SHARE` of the main
 * castle's curtain, of its material.
 */
export function castleOutpostKit(
  works: CastleOutpostWorks,
  wall: CastleOutpostWallSpec
): { input: CastleKitInput; baseMeters: number } {
  const base = works.levelMeters,
    height = wall.heightMeters * CASTLE_OUTPOST_WALL_SHARE,
    thickness = wall.thicknessMeters * CASTLE_OUTPOST_WALL_SHARE;
  return {
    baseMeters: base,
    input: {
      id: `${CASTLE_OUTPOST_ID_PREFIX}${works.k}`,
      inside: toGround(works.inside),
      walls: works.walls.map(w => ({
        line: w.line.map(toGround),
        closed: w.closed,
        thicknessMeters: thickness,
        heightMeters: height,
        material: wall.material,
        skirtMeters: Math.max(0, ...w.skirtsMeters) + FOOTING_METERS,
        segmentSkirtMeters: w.skirtsMeters.map(d => d + FOOTING_METERS),
        ...(Math.abs(w.baseMeters - base) > 1e-6 ? { baseMeters: w.baseMeters - base } : {})
      })),
      towers: works.towers.map(t => ({
        kind: "watch" as const,
        at: toGround(t.at),
        radiusMeters: t.radiusMeters,
        heightMeters: t.heightMeters,
        skirtMeters: FOOTING_METERS
      })),
      bastions: [],
      buildings: works.buildings.map(outline => ({
        kind: "service" as const,
        outline: outline.map(toGround),
        heightMeters: GUARDHOUSE.heightMeters,
        roof: "gable" as const,
        skirtMeters: FOOTING_METERS
      })),
      gates: works.gates.map(g => ({
        at: toGround(g.at),
        wallAngle: Math.atan2(-g.along[1], g.along[0]),
        widthMeters: g.widthMeters,
        wallHeightMeters: height,
        wallThicknessMeters: thickness,
        material: wall.material,
        ...(g.skirtMeters > 0 ? { skirtMeters: g.skirtMeters + FOOTING_METERS } : {})
      })),
      outworks: []
    }
  };
}

/**
 * The castle's outposts as they are drawn (§7): each one's works and its kit. `wall` is the main castle's curtain as its
 * kit raises it. None for a castle without outposts or without a way up.
 */
export function vectorCastleOutposts(
  doc: VectorCityDocument,
  wall: CastleOutpostWallSpec = DEFAULT_WALL
): { works: CastleOutpostWorks; kit: { input: CastleKitInput; baseMeters: number } }[] {
  const earthworks = doc.environment?.relief?.earthworks ?? [];
  if (!earthworks.some(w => isCastleOutpostId(w.id))) return [];
  const input = castleOutpostSearchInput(doc);
  if (!input) return [];
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
    roadHalfWidthMeters = approach
      ? Math.max(approach.width.leftMeters, approach.width.rightMeters)
      : GATE_WIDTH_METERS / 2,
    ground = vectorTerrain(doc).heightAt;
  return castleOutpostsFromEarthworks(earthworks, input.route).map(outpost => {
    const works = castleOutpostWorks(
      outpost,
      { ...input, ground },
      {
        wallThicknessMeters: wall.thicknessMeters * CASTLE_OUTPOST_WALL_SHARE,
        roadHalfWidthMeters
      }
    );
    return { works, kit: castleOutpostKit(works, wall) };
  });
}

/**
 * The castle's outposts the way up no longer crosses (§6: its way up edited by hand), each a warning
 * `castle-outpost-orphan` until the castle is laid anew, which takes them away.
 */
export function castleOutpostWarnings(
  doc: VectorCityDocument
): { code: "castle-outpost-orphan"; entityId: string; severity: "warning" }[] {
  const earthworks = doc.environment?.relief?.earthworks ?? [];
  if (!earthworks.some(w => isCastleOutpostId(w.id))) return [];
  const route = castleOutpostSearchInput(doc)?.route ?? [];
  return castleOutpostsFromEarthworks(earthworks, route)
    .filter(o => o.kind !== "tower" && !routeCrossesOutpost(route, o.outline))
    .map(o => ({ code: "castle-outpost-orphan", entityId: o.id, severity: "warning" }));
}
