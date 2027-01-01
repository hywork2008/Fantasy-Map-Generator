/**
 * A fort's roads on natural ground (docs/plan/ce-meshless-natural-fort-terrain.md §6): the castle's approach, the
 * highway it joins and the further roads that leave the map. Each road's height is settled once, on its `road-grade`
 * earthwork, and only its bed and banks are shaped to it.
 */
import { pointInPolygon } from "@/city-editor/generators/geom";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { pointSegmentDistance, samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { invalidateVectorTerrain, vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { desiredApproachStraightMeters } from "./fortApproach";
import {
  cellAt,
  edgeCells,
  FORT_ROAD_GRADE,
  FORT_WAY_GRADE,
  type FortCrossing,
  type FortLand,
  floodWays,
  highwayLine,
  pointOf,
  solveRoadProfile,
  traceWay
} from "./fortLand";
import { layBridgeLegs, type PlannedSiteBridge, placeSiteBridges } from "./syntheticCrossings";

const APPROACH_ID = `${CASTLE_FEATURE_ID}:approach`;
/** A road's height is settled this often along it, or less often on one longer than its earthwork holds. */
const STATION_METERS = 4;
const MOST_STATIONS = 500;
/** The most a road is cut into the ground or raised on it (§6.2, 2), and before a gate, on its works' own fill. */
const CUT_METERS = 2.5;
const FILL_METERS = 2;
const GATE_FILL_METERS = 3.5;
/** `buildVectorFeature`'s approach. */
const APPROACH_WIDTH_METERS = 4;
/** The bed is this much wider than the road, and eases to the ground over its banks. */
const VERGE_METERS = 1.5;
const BANK_METERS = 4;
/** Level ground through the gate and over its drawbridge, then the bridge's own fall to its outer end. */
const GATE_LEVEL_METERS = 6;
const GATE_BRIDGE_GRADE = 0.075;
/** The grades aimed at: a little within the limits, which are read over ten metres. */
const WITHIN = 0.93;
/** A further road keeps this far off the approach, but for the ground about its foot. */
const ROAD_APART_METERS = 14;
const FOOT_CLEAR_METERS = 24;
/** Roads leave a fort's highway toward sides at least this far apart, seen from the approach's foot. */
const EXIT_APART_RADIANS = (100 * Math.PI) / 180;
/** An FMG road leaves the map this near where it did there, at most. */
const EXIT_SLIDE_METERS = 220;

type Station = { point: Point; at: number };

/** A road's stations: every few metres and at each of `corners` (its bridges' heads). */
function stationsOf(path: VectorPath, corners: readonly Point[] = []): Station[] {
  return stationsAlong(
    samplePath(path).map(s => ({ point: s.point, at: s.distance })),
    corners
  );
}
function stationsAlong(samples: readonly Station[], corners: readonly Point[] = []): Station[] {
  const length = samples.at(-1)!.at,
    step = Math.max(STATION_METERS, length / (MOST_STATIONS - corners.length)),
    count = Math.max(1, Math.round(length / step)),
    wanted = [
      ...Array.from({ length: count + 1 }, (_, i) => (length * i) / count),
      ...corners.map(c => along(samples, c))
    ].sort((a, b) => a - b);
  const out: Station[] = [];
  let k = 1;
  for (const at of wanted) {
    if (out.length && at - out.at(-1)!.at < 0.05) continue;
    while (k < samples.length - 1 && samples[k].at < at) k++;
    const a = samples[k - 1],
      b = samples[k],
      t = b.at > a.at ? Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at))) : 0;
    out.push({ point: [a.point[0] + (b.point[0] - a.point[0]) * t, a.point[1] + (b.point[1] - a.point[1]) * t], at });
  }
  return out;
}

/** How far along a line the point nearest `p` lies. */
function along(line: readonly Station[], p: Point): number {
  let best = Infinity,
    at = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      dx = b.point[0] - a.point[0],
      dy = b.point[1] - a.point[1],
      l = dx * dx + dy * dy,
      t = l ? Math.max(0, Math.min(1, ((p[0] - a.point[0]) * dx + (p[1] - a.point[1]) * dy) / l)) : 0,
      d = Math.hypot(p[0] - a.point[0] - dx * t, p[1] - a.point[1] - dy * t);
    if (d < best) {
      best = d;
      at = a.at + (b.at - a.at) * t;
    }
  }
  return at;
}

const roadbedId = (pathId: string) => `${pathId}:roadbed`;

/** Lays a road's bed at `heights` over `stations`, in the pieces its bridges leave. */
function layRoadbed(
  doc: VectorCityDocument,
  path: VectorPath,
  stations: readonly Station[],
  ground: readonly number[],
  heights: readonly number[],
  decks: readonly [number, number][],
  ownerId?: string
) {
  const relief = doc.environment!.relief!,
    r2 = (v: number) => Math.round(v * 100) / 100,
    pieces: number[][] = [[]];
  stations.forEach((s, i) => {
    const under = decks.find(([a, b]) => s.at > a + 0.02 && s.at < b - 0.02);
    if (under) return;
    // The far head of a bridge starts a piece of its own.
    if (decks.some(([, b]) => Math.abs(s.at - b) <= 0.02) && pieces.at(-1)!.length) pieces.push([]);
    pieces.at(-1)!.push(i);
  });
  pieces
    .filter(piece => piece.length >= 2)
    .forEach((piece, k) => {
      const off = piece.map(i => heights[i] - ground[i]);
      relief.earthworks.push({
        kind: "road-grade",
        id: k ? `${roadbedId(path.id)}:${k}` : roadbedId(path.id),
        ...(ownerId ? { ownerId } : {}),
        pathId: path.id,
        line: piece.map(i => [r2(stations[i].point[0]), r2(stations[i].point[1])] as Point),
        elevationsMeters: piece.map(i => r2(heights[i])),
        widthMeters: path.width.leftMeters + path.width.rightMeters + VERGE_METERS,
        bankWidthMeters: BANK_METERS,
        // On a slope the bed's outer edge stands further off the ground than its middle.
        maxFillMeters: Math.min(15, Math.ceil(Math.max(0, ...off) + 2.5)),
        maxCutMeters: Math.min(15, Math.ceil(Math.max(0, ...off.map(v => -v)) + 2.5))
      });
    });
  invalidateVectorTerrain(doc);
}

/**
 * Leaves a road's bed open between `ends`, where a dry bridge carries it at `levels`. Returns whether the bed ran
 * through both of them.
 */
export function openRoadbed(
  doc: VectorCityDocument,
  pathId: string,
  ends: readonly [Point, Point],
  levels: readonly [number, number]
): boolean {
  const relief = doc.environment!.relief!,
    index = relief.earthworks.findIndex(w => w.kind === "road-grade" && w.id === roadbedId(pathId)),
    bed = relief.earthworks[index];
  if (bed?.kind !== "road-grade") return false;
  const stations = measured(bed.line),
    heads = ends
      .map((point, i) => ({ point, level: levels[i], at: along(stations, point) }))
      .sort((a, b) => a.at - b.at),
    piece = (id: string, head: (typeof heads)[number], keep: (at: number) => boolean, first: boolean) => {
      const kept = stations.flatMap((s, i) => (keep(s.at) ? [{ point: s.point, level: bed.elevationsMeters[i] }] : []));
      kept.splice(first ? 0 : kept.length, 0, head);
      return kept.length < 2
        ? []
        : [{ ...bed, id, line: kept.map(k => k.point), elevationsMeters: kept.map(k => k.level) }];
    },
    pieces = [
      ...piece(bed.id, heads[0], at => at < heads[0].at - 0.05, false),
      ...piece(`${bed.id}:1`, heads[1], at => at > heads[1].at + 0.05, true)
    ];
  if (!pieces.length || heads[1].at - heads[0].at < 0.5) return false;
  relief.earthworks = [...relief.earthworks.slice(0, index), ...pieces, ...relief.earthworks.slice(index + 1)];
  invalidateVectorTerrain(doc);
  return true;
}

/** What a road's bed is allowed, in turn: the design's own limits, then what holds a road where they cannot. */
const ALLOWANCES = [
  { grade: 1, work: 1, down: true },
  { grade: 1, work: 1.6, down: true },
  { grade: 1.07, work: 2, down: true },
  { grade: 1.35, work: 1.8, down: true },
  { grade: 2, work: 2.5, down: false }
];

/** The path up to a hill castle, for people and pack horses: up to a grade of a third
 * and a little (docs/plan/ce-meshless-japanese-hill-castles.md §4.4). */
const TRAIL_ALLOWANCES = [
  { grade: 1, work: 1, down: true },
  { grade: 1.6, work: 1.2, down: true },
  { grade: 2.5, work: 1.4, down: true },
  { grade: 2.5, work: 1.8, down: false },
  { grade: 3.2, work: 2.5, down: false }
];

const approachProfile = (
  stations: readonly Station[],
  ground: readonly number[],
  held: ReadonlyMap<number, number>,
  works: number,
  allow: (typeof ALLOWANCES)[number]
) =>
  solveRoadProfile({
    stations,
    ground,
    held,
    down: allow.down,
    grade: i =>
      stations[i].at < GATE_LEVEL_METERS
        ? 0.02 * allow.grade
        : (stations[i].at < works ? GATE_BRIDGE_GRADE : FORT_WAY_GRADE * WITHIN) * allow.grade,
    cutMeters: i => (stations[i].at < works + 8 ? GATE_FILL_METERS : CUT_METERS) * allow.work,
    fillMeters: i => (stations[i].at < works + 8 ? GATE_FILL_METERS : FILL_METERS) * allow.work
  });

/** How far a road runs straight from its start. */
function straightRun(stations: readonly Station[]): number {
  const [a, b] = stations;
  for (const s of stations.slice(2)) {
    const off =
      Math.abs(
        (b.point[0] - a.point[0]) * (s.point[1] - a.point[1]) - (b.point[1] - a.point[1]) * (s.point[0] - a.point[0])
      ) / Math.hypot(b.point[0] - a.point[0], b.point[1] - a.point[1]);
    if (off > 0.3) return s.at - STATION_METERS;
  }
  return stations.at(-1)!.at;
}

const measured = (line: readonly Point[]): Station[] => {
  let at = 0;
  return line.map((point, i) => {
    if (i) at += Math.hypot(point[0] - line[i - 1][0], point[1] - line[i - 1][1]);
    return { point, at };
  });
};

/** Whether an approach along `line`, gate first, keeps the design's limits on ground not built on yet. */
export function approachHolds(
  heightAt: (p: Point) => number,
  line: readonly Point[],
  gateLevelMeters: number,
  trail = false
): boolean {
  const stations = stationsAlong(measured(line)),
    ground = stations.map(s => heightAt(s.point)),
    straight = Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]);
  return (trail ? TRAIL_ALLOWANCES.slice(0, 3) : ALLOWANCES.slice(0, 1)).some(
    allow => !!approachProfile(stations, ground, new Map([[0, gateLevelMeters]]), Math.min(straight, 36), allow)
  );
}

/** Whether a highway along `line` does; one with bridges is settled with them. */
export function highwayHolds(
  heightAt: (p: Point) => number,
  line: readonly Point[],
  crossings: readonly FortCrossing[]
): boolean {
  if (crossings.length) return true;
  const stations = stationsAlong(measured(line));
  return !!solveRoadProfile({
    stations,
    ground: stations.map(s => heightAt(s.point)),
    grade: () => FORT_ROAD_GRADE * WITHIN,
    cutMeters: () => CUT_METERS,
    fillMeters: () => FILL_METERS
  });
}

/**
 * The castle's approach graded from its gate down (§6): level through the gate, no steeper than its bridge over the
 * works before it, then as the slope allows, never climbing. Laid again with the castle's works on a restyle.
 * Returns whether it keeps the design's limits.
 */
export function gradeNaturalApproach(
  doc: VectorCityDocument,
  settings: Pick<VectorGenerationSettings, "castle">,
  gate: Point,
  gateLevelMeters: number
): boolean {
  const path = doc.paths[APPROACH_ID],
    relief = doc.environment?.relief;
  if (!path || !relief) return true;
  const line = stationsOf(path);
  // Gate first.
  const stations =
      Math.hypot(line[0].point[0] - gate[0], line[0].point[1] - gate[1]) <=
      Math.hypot(line.at(-1)!.point[0] - gate[0], line.at(-1)!.point[1] - gate[1])
        ? line
        : [...line].reverse().map(s => ({ point: s.point, at: line.at(-1)!.at - s.at })),
    heightAt = vectorTerrain(doc).heightAt,
    ground = stations.map(s => heightAt(s.point)),
    resolved = settings.castle?.resolvedApproach,
    straight = straightRun(stations),
    works =
      resolved && resolved !== "none" ? Math.min(straight, desiredApproachStraightMeters(resolved)) : GATE_LEVEL_METERS,
    // A foot a highway already lies at is met there.
    foot = relief.earthworks.some(w => w.kind === "road-grade" && w.pathId !== undefined && w.pathId !== path.id)
      ? vectorTerrain(doc).roadLevelAt(stations.at(-1)!.point)
      : null,
    held = new Map([[0, gateLevelMeters], ...(foot === null ? [] : [[stations.length - 1, foot] as const])]);
  const trail = settings.castle?.footing === "ridge";
  for (const [k, allow] of (trail ? TRAIL_ALLOWANCES : ALLOWANCES).entries()) {
    const heights = approachProfile(stations, ground, held, works, allow);
    if (!heights) continue;
    layRoadbed(doc, path, stations, ground, heights, [], CASTLE_FEATURE_ID);
    return k <= (trail ? 3 : 2);
  }
  return false;
}

/** A highway graded (§6): level with the road it leaves, over its bridges' heads, to the map's edge. */
function gradeHighway(doc: VectorCityDocument, pathId: string, startLevel: number | null): boolean {
  const path = doc.paths[pathId],
    bridges = Object.values(doc.connections.bridges).filter(b => b.roadPathId === pathId),
    heads = bridges.map(b => [evaluateAnchor(path, b.from), evaluateAnchor(path, b.to)] as const),
    stations = stationsOf(path, heads.flat()),
    terrain = vectorTerrain(doc),
    ground = stations.map(s => terrain.heightAt(s.point)),
    held = new Map<number, number>(),
    indexAt = (p: Point) => {
      const at = along(stations, p);
      return stations.reduce((b, s, i) => (Math.abs(s.at - at) < Math.abs(stations[b].at - at) ? i : b), 0);
    },
    decks: [number, number][] = [];
  if (startLevel !== null) held.set(0, startLevel);
  bridges.forEach((b, k) => {
    const [i, j] = heads[k].map(indexAt).sort((x, y) => x - y),
      water = b.riverAnchor && terrain.waterAt(evaluateAnchor(doc.paths[b.riverAnchor.pathId], b.riverAnchor)),
      level = Math.max(ground[i], ground[j], (water ?? -Infinity) + 0.5);
    for (let m = i; m <= j; m++) held.set(m, level);
    decks.push([stations[i].at, stations[j].at]);
  });
  for (const [k, allow] of ALLOWANCES.entries()) {
    const heights = solveRoadProfile({
      stations,
      ground,
      held,
      grade: () => FORT_ROAD_GRADE * WITHIN * allow.grade,
      cutMeters: () => CUT_METERS * allow.work,
      fillMeters: () => FILL_METERS * allow.work
    });
    if (!heights) continue;
    layRoadbed(doc, path, stations, ground, heights, decks);
    return k <= 2;
  }
  return false;
}

export interface FortRoadsPlan {
  land: FortLand;
  /** The first highway, already on the document; the castle's approach joins its start. */
  firstId: string;
  /** The FMG roads' ends on the map's edge still to be reached; none for a fort of its own. */
  exits?: readonly { id: string; point: Point }[];
  crossings: readonly FortCrossing[];
  /** The bridges already planned on the first highway. */
  bridges: PlannedSiteBridge[];
  roadWidthMeters: number;
  /** Ground no road takes: the castle's precinct. */
  precinct: readonly Point[];
}

function highwayPath(id: string, line: Point[], widthMeters: number): VectorPath {
  return {
    id,
    revision: 0,
    role: "road",
    origin: "automatic",
    editPolicy: "editable",
    source: curveSource(line, "polyline", false),
    width: { leftMeters: widthMeters / 2, rightMeters: widthMeters / 2, stations: [] }
  };
}

/** An approach's line, its tight bends thinned until its sides nowhere fold; undefined where none will do. */
export function unfoldedApproach(line: Point[]): Point[] | undefined {
  const path = unfolded("approach", line, APPROACH_WIDTH_METERS);
  return path?.source.kind === "curve"
    ? [path.source.segments[0].from, ...path.source.segments.map(s => s.to)]
    : undefined;
}

/** A highway whose sides nowhere fold over each other: a tight bend's points thinned until they do not. */
export function unfolded(id: string, line: Point[], widthMeters: number): VectorPath | undefined {
  for (const tolerance of [0, 1, 2, 4]) {
    const path = highwayPath(id, tolerance ? simplifyFreehand(line, tolerance) : line, widthMeters);
    try {
      pathSurface(path);
      return path;
    } catch {
      // the next, plainer one
    }
  }
  return undefined;
}

/** Bridges for a road's crossings: their straight legs laid square to the river, all the bridges set again. */
export function bridgeRoad(
  doc: VectorCityDocument,
  roadId: string,
  crossings: readonly FortCrossing[],
  planned: PlannedSiteBridge[]
) {
  if (!crossings.length) return;
  planned.push(
    ...layBridgeLegs(
      doc,
      crossings.map(c => ({ roadId, riverId: c.riverId, point: c.at, halfWater: c.halfWaterMeters }))
    )
  );
  placeSiteBridges(doc, planned);
}

/**
 * The rest of a fort's roads, once its castle and approach stand: a fort of its own lies on a highway that runs on to
 * another side of the map, an FMG burg's roads leave it where they do there. Every highway is then graded. Returns the
 * FMG roads no way was found for, and whether every road keeps the design's limits.
 */
export function layFortRoads(doc: VectorCityDocument, plan: FortRoadsPlan): { missing: string[]; easy: boolean } {
  const { land, firstId } = plan,
    approach = doc.paths[APPROACH_ID],
    approachLine = approach ? samplePath(approach).map(s => s.point) : [],
    start = samplePath(doc.paths[firstId])[0].point,
    blocked = new Uint8Array(land.n * land.n),
    laid: string[] = [],
    missing: string[] = [];
  for (let i = 0; i < blocked.length; i++) {
    const p = pointOf(land, i);
    if (pointInPolygon(p, plan.precinct as Point[])) blocked[i] = 1;
    else if (Math.hypot(p[0] - start[0], p[1] - start[1]) > FOOT_CLEAR_METERS)
      for (let k = 1; k < approachLine.length && !blocked[i]; k++)
        if (pointSegmentDistance(p, approachLine[k - 1], approachLine[k]) < ROAD_APART_METERS) blocked[i] = 1;
  }
  // The first highway's height first: the others leave it where it stands.
  const easy = gradeHighway(doc, firstId, vectorTerrain(doc).roadLevelAt(start));
  const bearing = (p: Point) => Math.atan2(p[1] - start[1], p[0] - start[0]),
    lay = (id: string, price: (p: Point) => number): boolean => {
      // It may leave any highway laid so far, the nearer the approach's foot the better.
      const sources = new Map<number, { cost: number; parent: string }>();
      for (const parent of [firstId, ...laid]) {
        const bridges = Object.values(doc.connections.bridges).filter(b => b.roadPathId === parent);
        for (const s of samplePath(doc.paths[parent])) {
          if (bridges.some(b => Math.hypot(...sub(evaluateAnchor(doc.paths[parent], b.from), s.point)) < 40)) continue;
          const cell = cellAt(land, s.point),
            even = cell - ((cell % land.n) % 2) - (Math.floor(cell / land.n) % 2) * land.n,
            cost = 0.4 * Math.hypot(s.point[0] - start[0], s.point[1] - start[1]);
          if (!(cost >= (sources.get(even)?.cost ?? Infinity))) sources.set(even, { cost, parent });
        }
      }
      const flood = floodWays(land, {
        sources: [...sources].map(([cell, s]) => ({ cell, cost: s.cost })),
        blocked,
        crossings: plan.crossings
      });
      let best = Infinity,
        at = -1;
      for (const cell of edgeCells(land)) {
        const cost = flood.cost[cell] + price(pointOf(land, cell));
        if (cost < best) {
          best = cost;
          at = cell;
        }
      }
      if (at < 0) return false;
      const cells = traceWay(flood, at).cells.reverse(),
        parent = sources.get(cells[0])?.parent ?? firstId,
        anchor = nearestRoadAnchor(doc.paths[parent], pointOf(land, cells[0])),
        { line, crossings } = highwayLine(
          land,
          vectorTerrain(doc).heightAt,
          evaluateAnchor(doc.paths[parent], anchor),
          cells.slice(1),
          {
            crossings: plan.crossings,
            blocked
          }
        );
      if (line.length < 2) return false;
      const path = unfolded(id, line, plan.roadWidthMeters);
      if (!path) return false;
      doc.paths[id] = path;
      bridgeRoad(doc, id, crossings, plan.bridges);
      // A road that cannot keep the limits is not drawn (§6.1).
      if (!gradeHighway(doc, id, vectorTerrain(doc).roadLevelAt(samplePath(doc.paths[id])[0].point))) {
        for (const [key, bridge] of Object.entries(doc.connections.bridges))
          if (bridge.roadPathId === id) delete doc.connections.bridges[key];
        plan.bridges.splice(0, plan.bridges.length, ...plan.bridges.filter(b => b.roadId !== id));
        delete doc.paths[id];
        doc.environment!.relief!.earthworks = doc.environment!.relief!.earthworks.filter(
          w => !(w.kind === "road-grade" && w.pathId === id)
        );
        invalidateVectorTerrain(doc);
        return false;
      }
      joinVectorGenerationAnchors(doc, [anchor, { pathId: id, segmentId: "segment:0", t: 0 }]);
      laid.push(id);
      return true;
    };
  if (plan.exits)
    for (const exit of plan.exits) {
      const found = lay(exit.id, p => {
        const slide = Math.hypot(p[0] - exit.point[0], p[1] - exit.point[1]);
        return slide > EXIT_SLIDE_METERS ? Infinity : 1.5 * slide;
      });
      if (!found) missing.push(exit.id);
    }
  else {
    const first = bearing(samplePath(doc.paths[firstId]).at(-1)!.point);
    lay(`${firstId}:on`, p => {
      const apart = Math.abs(((bearing(p) - first + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      return apart < EXIT_APART_RADIANS ? Infinity : 0;
    });
  }
  rebuildRoadGraph(doc);
  return { missing, easy };
}

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];

/** Rivers a road may cross on a bridge, square to them (`AGENTS.md`, rivers and bridges): every so far along each. */
export function riverCrossings(doc: VectorCityDocument): FortCrossing[] {
  const out: FortCrossing[] = [],
    { heightAt, waterAt } = vectorTerrain(doc);
  for (const river of Object.values(doc.paths)) {
    if (river.role !== "river") continue;
    const samples = samplePath(river),
      half = Math.max(
        river.width.leftMeters,
        river.width.rightMeters,
        ...river.width.stations.map(s => Math.max(s.leftMeters, s.rightMeters))
      );
    if (half > CROSSING_MOST_HALF_METERS) continue;
    let last = -Infinity;
    for (let i = 1; i < samples.length; i++) {
      const s = samples[i];
      if (s.distance - last < CROSSING_STEP_METERS) continue;
      const before = samples[i - 1].point,
        d = Math.hypot(s.point[0] - before[0], s.point[1] - before[1]);
      if (d < 1e-6) continue;
      last = s.distance;
      const normal: Point = [-(s.point[1] - before[1]) / d, (s.point[0] - before[0]) / d],
        reach = half + CROSSING_BANK_METERS,
        ends = [-1, 1].map(side =>
          heightAt([s.point[0] + normal[0] * reach * side, s.point[1] + normal[1] * reach * side])
        ),
        water = waterAt(s.point) ?? Math.min(...ends);
      // Banks a level deck can join, not far over the water.
      if (
        Math.abs(ends[0] - ends[1]) > CROSSING_STEP_MOST_METERS ||
        Math.max(...ends) - water > CROSSING_HIGH_MOST_METERS
      )
        continue;
      out.push({
        riverId: river.id,
        at: s.point,
        halfWaterMeters: half,
        from: [s.point[0] - normal[0] * reach, s.point[1] - normal[1] * reach],
        to: [s.point[0] + normal[0] * reach, s.point[1] + normal[1] * reach]
      });
    }
  }
  return out;
}
const CROSSING_STEP_METERS = 24;
const CROSSING_BANK_METERS = 16;
const CROSSING_STEP_MOST_METERS = 2.5;
const CROSSING_HIGH_MOST_METERS = 9;
/** A river wider than this is not bridged by a fort's road. */
const CROSSING_MOST_HALF_METERS = 40;
