import { JP_MOATED_PROFILE } from "@/city-editor/generators/burgage/profiles";
import {
  type Frame,
  at as frameAt,
  quad as frameQuad,
  polygonOverlap,
  roadStray,
  segmentRingDistance,
  unevenWidths
} from "@/city-editor/generators/burgage/roadsideBlocks";
import { nearestOnPolyline, pointInPolygon, segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { reliefHeightFunction } from "@/city-editor/generators/vector/relief";
import type {
  BurgagePlot,
  RoadsideArm,
  RoadsideBlock,
  RoadsideVillagePlan
} from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorCastleGlacis } from "./castleGlacis";
import { bridgeTownMoat, isNaturalRiverPath, WET_MOAT_MAX_FALL_METERS } from "./townMoat";
import { TOWN_MOAT_ID } from "./townMoatIds";
import { villageArms } from "./villageArms";

/**
 * The moated village of `jp-moated-village` (docs/plan/ce-meshless-japanese-plot-patterns.md §5.2). The skeleton digs a
 * rectangular ring of water beside the main road and lays the lanes within it, two to four of them bridged over the
 * moat (`layMoatedVillage`); the town then divides the ground between the lanes into homesteads (`planMoatedVillage`).
 * The ring lies square to the road it stands by, so every bridge crosses it squarely, and no road of the site's runs
 * through it.
 */

/** The street from the main road through the front gate to the back of the village. */
const STREET_ID = "moated-street";
const LANE_PREFIX = "moated-lane:";
const STREET_METERS = 4;
const LANE_METERS = 3;
/** Plots keep this far off a street's own surface. */
const PLOT_GAP_METERS = 0.05;
/** The bank inside the moat, up to the plots' backs. */
export const MOAT_BANK_METERS = 4;
/** Between the moat and the road it stands beside, or anything else. */
const ROAD_GAP_METERS = 10;
const CLEARANCE_METERS = 3;
/** A lane out to the fields ends this far beyond the moat. */
const FIELD_LANE_METERS = 14;
/** The ring keeps this far inside the map's edge. */
const EDGE_METERS = 25;
/** Places along each road that are tried, and the most of a road searched. */
const PLACE_STEP_METERS = 15;
const PLACE_REACH_METERS = 700;
/** The road's direction by a place is taken over this far either way. */
const HEADING_METERS = 40;
/** A longer side at most this many times the shorter (Hotsu is nearly square, Kita-Sakate about 320 x 90 m). */
const MAX_RATIO = 3.5;
/** A shape away from the one the seed asks for costs as much as this much road, for each doubling of the ratio. */
const SHAPE_COST_METERS = 120;
/** Homesteads from which a village has a third way out, and a fourth (a hypothesis). */
const THIRD_GATE_PLOTS = 60;
const FOURTH_GATE_PLOTS = 150;
/** Shares of the homesteads asked for that are tried, from all of them down, where the land is short. */
const SIZES = [1, 0.8, 0.6, 0.4, 0.25];

interface Shape {
  /** Along the front, from the street's middle: the plots' ground runs from `-left` to `right`. */
  left: number;
  right: number;
  /** Away from the front. */
  depth: number;
  lanes: number[];
  plots: number;
}

/** Rows of homesteads back to back between lanes, for at least `need` of them. */
function shapesFor(need: number, seed: string): Shape[] {
  const { frontageMeters, depthMeters } = JP_MOATED_PROFILE,
    mean = JP_MOATED_PROFILE.meanFrontageMeters,
    shapes: Shape[] = [];
  for (let lanes = 1; lanes <= 12; lanes++) {
    const rng = makeRng(`${seed}:moated-village:${lanes}`),
      row = Math.max(2, Math.ceil(need / (2 * lanes))),
      onLeft = Math.min(row - 1, Math.max(1, Math.round(row * rng.range(0.35, 0.65)))),
      side = (n: number) => STREET_METERS / 2 + PLOT_GAP_METERS + Math.max(frontageMeters[0], n * mean),
      // Each lane's strip: the lane and a row on either side of it.
      strips = Array.from({ length: lanes }, () => LANE_METERS + 2 * PLOT_GAP_METERS + 2 * rng.range(...depthMeters)),
      starts = strips.map((_, i) => strips.slice(0, i).reduce((n, d) => n + d, 0));
    const shape = {
      left: side(onLeft),
      right: side(row - onLeft),
      depth: strips.reduce((n, d) => n + d, 0),
      lanes: strips.map((d, i) => starts[i] + d / 2),
      plots: row * 2 * lanes
    };
    if (ratioOf(shape) <= MAX_RATIO) shapes.push(shape);
  }
  return shapes;
}
const ratioOf = ({ left, right, depth }: Shape) => Math.max((left + right) / depth, depth / (left + right));

interface Gate {
  /** The lane that leaves by it, or the street's far end. */
  lane?: number;
  end: "left" | "right" | "back";
}
interface Place {
  frame: Frame;
  shape: Shape;
  /** The road the street leaves, and where. */
  from: Point;
  gates: Gate[];
}

/** Digs the ring for `need` homesteads with its lanes and bridges; false, with the document unchanged, where the land
 * has no room for one. */
export function layMoatedVillage(doc: VectorCityDocument, need: number): boolean {
  const rng = makeRng(`${doc.recipe.seed}:moated-village`),
    water = Math.round(rng.range(...JP_MOATED_PROFILE.moatMeters) * 10) / 10,
    ratio = 2 ** rng.range(0, 1.2);
  let place: Place | undefined;
  for (const size of SIZES) {
    place = findPlace(doc, shapesFor(Math.max(4, Math.ceil(need * size)), doc.recipe.seed), water, ratio);
    if (place) break;
  }
  if (!place) return false;
  dig(doc, place, water);
  feedMoat(doc, water);
  return true;
}

/** The channel that fills the ring: this much of its width but no narrower than a bridge of the kit spans, and no longer
 * than this. */
const FEEDER_SHARE = 0.5;
const FEEDER_LEAST_METERS = 2.8;
const FEEDER_MOST_METERS = 320;
const FEEDER_STEP_METERS = 8;
const FEEDER_TRIES = 6000;
/** A road is bridged over it as square as this (the cosine), and this far from its bends and ends. */
const FEEDER_SLANT = 0.14;
const UNDER_METERS = 9;

/** Leads a river's water to the ring by the shortest straight way clear of roads and buildings. A ring too far from one
 * was filled by the fields' ditches and the rain. */
function feedMoat(doc: VectorCityDocument, water: number): void {
  const ring = samplePath(doc.paths[TOWN_MOAT_ID]).map(s => s.point),
    width = Math.max(FEEDER_LEAST_METERS, water * FEEDER_SHARE),
    paths = Object.values(doc.paths),
    roads = paths
      .filter(p => p.role === "road")
      .map(p => ({
        id: p.id,
        line: samplePath(p).map(s => s.point),
        gap: Math.max(p.width.leftMeters, p.width.rightMeters) + width / 2 + CLEARANCE_METERS
      })),
    /** The road a channel passes under, square to it and clear of its ends and its other bridges; none where it meets
     * no road, and `false` where it runs into one any other way. */
    under = (from: Point, to: Point): string | false | undefined => {
      let found: string | undefined;
      for (const { id, line, gap } of roads)
        for (let i = 1; i < line.length; i++) {
          const [a, b] = [line[i - 1], line[i]];
          if (!segmentsIntersect(from, to, a, b)) {
            if ([a, b].some(p => nearestOnPolyline(p, [from, to]).dist < gap)) return false;
            continue;
          }
          const [u, v] = [
              [to[0] - from[0], to[1] - from[1]],
              [b[0] - a[0], b[1] - a[1]]
            ],
            slant = Math.abs(u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...(u as Point)) * Math.hypot(...(v as Point)));
          if (found || slant > FEEDER_SLANT || [a, b].some(p => nearestOnPolyline(p, [from, to]).dist < UNDER_METERS))
            return false;
          found = id;
        }
      return found;
    },
    barred = [
      ...featureReservations(doc),
      ...Object.values(doc.regions).filter(r => r.kind !== "district"),
      ...Object.values(doc.placements).map(p => p.site)
    ].map(r => r.outer),
    stepped = (line: readonly Point[]): Point[] => {
      const { at, total } = alongLine(line);
      return Array.from({ length: Math.floor(total / FEEDER_STEP_METERS) + 1 }, (_, i) => at(i * FEEDER_STEP_METERS));
    },
    starts = stepped(ring);
  const ways = paths.filter(isNaturalRiverPath).flatMap(river => {
    const half = Math.min(river.width.leftMeters, river.width.rightMeters);
    return stepped(samplePath(river).map(s => s.point)).flatMap(to =>
      starts.flatMap(from => {
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        return length < FEEDER_MOST_METERS + half && length > half + water ? [{ from, to, length, half }] : [];
      })
    );
  });
  const way = ways
    .sort((a, b) => a.length - b.length)
    .slice(0, FEEDER_TRIES)
    .find(({ from, to }) => {
      const line = stepped([from, to]).slice(1);
      return (
        under(from, to) !== false &&
        line.every(
          p =>
            !pointInPolygon(p, ring) &&
            barred.every(
              b => !pointInPolygon(p, b) && nearestOnPolyline(p, [...b, b[0]]).dist > width / 2 + CLEARANCE_METERS
            )
        )
      );
    });
  if (!way) return;
  const { from, to, length, half } = way,
    reach = length - half + 1.5,
    id = `${TOWN_MOAT_ID}:feeder`;
  doc.paths[id] = {
    id,
    role: "river",
    revision: 0,
    origin: "automatic",
    editPolicy: "editable",
    source: curveSource(
      [from, [from[0] + ((to[0] - from[0]) * reach) / length, from[1] + ((to[1] - from[1]) * reach) / length]],
      "polyline",
      false
    ),
    width: { leftMeters: width / 2, rightMeters: width / 2, stations: [] }
  };
  const road = under(from, to);
  if (!road) return;
  try {
    bridgeTownMoat(doc, road, "timber");
  } catch {
    // No bridge fits there: the ring goes without.
    delete doc.paths[id];
  }
}

function findPlace(doc: VectorCityDocument, shapes: readonly Shape[], water: number, ratio: number): Place | undefined {
  const roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({
        points: samplePath(p).map(s => s.point),
        half: Math.max(p.width.leftMeters, p.width.rightMeters)
      })),
    boxed = (ring: Point[]) => {
      const xs = ring.map(p => p[0]),
        ys = ring.map(p => p[1]);
      return { ring, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const };
    },
    barred = [
      ...featureReservations(doc),
      ...vectorCastleGlacis(doc),
      ...Object.values(doc.regions).filter(r => r.kind !== "district"),
      ...Object.values(doc.placements).map(p => p.site),
      ...allVectorWater(doc)
    ].map(r => boxed(r.outer)),
    half = doc.frame.extentMeters / 2 - EDGE_METERS,
    relief = doc.environment?.relief,
    heightAt = relief?.parts.length ? reliefHeightFunction(relief) : undefined,
    free = (ring: Point[]) => {
      if (ring.some(p => Math.max(Math.abs(p[0]), Math.abs(p[1])) > half)) return false;
      const { box } = boxed(ring);
      return (
        barred.every(
          b =>
            b.box[2] < box[0] ||
            b.box[0] > box[2] ||
            b.box[3] < box[1] ||
            b.box[1] > box[3] ||
            !polygonOverlap(ring, b.ring)
        ) && roads.every(r => r.points.slice(1).every((p, i) => segmentRingDistance(r.points[i], p, ring) >= r.half))
      );
    },
    moat = MOAT_BANK_METERS + water,
    outside = moat + CLEARANCE_METERS,
    places: { arm: Point[]; p: Point; u: Point; s: number; shape: Shape; cost: number }[] = [];
  for (const arm of villageArms(doc)) {
    const points = arm.points as Point[],
      { at, total } = alongLine(points);
    for (let s = PLACE_STEP_METERS; s <= Math.min(total, PLACE_REACH_METERS); s += PLACE_STEP_METERS) {
      const a = at(s - HEADING_METERS),
        b = at(s + HEADING_METERS),
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1) continue;
      for (const shape of shapes)
        places.push({
          arm: points,
          p: at(s),
          u: [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
          s,
          shape,
          cost: s + SHAPE_COST_METERS * Math.abs(Math.log2(ratioOf(shape) / ratio))
        });
    }
  }
  places.sort((a, b) => a.cost - b.cost);
  for (const { arm, p, u, shape } of places)
    for (const side of [1, -1]) {
      const v: Point = [-u[1] * side, u[0] * side],
        beside: Frame = { origin: p, u, v },
        stray = roadStray(beside, arm, -shape.left - outside, shape.right + outside),
        // The plots' ground starts here, from the road's own line.
        front = stray + STREET_METERS / 2 + ROAD_GAP_METERS + moat,
        frame: Frame = { origin: frameAt(beside, 0, front), u, v };
      if (!free(frameQuad(frame, -shape.left - outside, shape.right + outside, -outside, shape.depth + outside)))
        continue;
      const from = crossing(frame, arm);
      if (!from) continue;
      if (heightAt) {
        const heights = ringOf(frame, shape, MOAT_BANK_METERS + water / 2)
          .flatMap((q, i, ring) => {
            const r = ring[(i + 1) % ring.length];
            return [0, 0.25, 0.5, 0.75].map((k): Point => [q[0] + (r[0] - q[0]) * k, q[1] + (r[1] - q[1]) * k]);
          })
          .map(heightAt);
        if (Math.max(...heights) - Math.min(...heights) > WET_MOAT_MAX_FALL_METERS) continue;
      }
      const out = moat + FIELD_LANE_METERS,
        lane = STREET_METERS / 2 + CLEARANCE_METERS,
        open = ({ end, lane: k = 0 }: Gate) => {
          const y = shape.lanes[k];
          return free(
            end === "back"
              ? frameQuad(frame, -lane, lane, shape.depth + moat, shape.depth + out)
              : end === "left"
                ? frameQuad(frame, -shape.left - out, -shape.left - moat, y - lane, y + lane)
                : frameQuad(frame, shape.right + moat, shape.right + out, y - lane, y + lane)
          );
        },
        last = shape.lanes.length - 1,
        middle = Math.floor(last / 2),
        wanted = shape.plots >= FOURTH_GATE_PLOTS ? 3 : shape.plots >= THIRD_GATE_PLOTS ? 2 : 1,
        gates = ([{ end: "back" }, { end: "right", lane: last - middle }, { end: "left", lane: middle }] as Gate[])
          .filter(open)
          .slice(0, wanted);
      // A village of one way out has no second bridge to the fields.
      if (gates.length) return { frame, shape, from, gates };
    }
  return undefined;
}

/** The point `s` along a line, held to its ends. */
function alongLine(points: readonly Point[]) {
  const runs = points.map((p, i) => (i ? Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0)),
    total = runs.reduce((n, d) => n + d, 0),
    at = (s: number): Point => {
      let left = Math.max(0, Math.min(total, s));
      for (let i = 1; i < points.length; i++) {
        if (left <= runs[i] && runs[i] > 0) {
          const k = left / runs[i],
            [a, b] = [points[i - 1], points[i]];
          return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        }
        left -= runs[i];
      }
      return points.at(-1)!;
    };
  return { at, total };
}

/** Where the street, run straight out of the front gate, meets the road. */
function crossing(f: Frame, road: readonly Point[]): Point | undefined {
  const local = road.map(p => toFrame(f, p));
  let best: number | undefined;
  for (let i = 1; i < local.length; i++) {
    const [s0, t0] = local[i - 1],
      [s1, t1] = local[i];
    if (s0 * s1 > 0 || s0 === s1) continue;
    const t = t0 + ((t1 - t0) * -s0) / (s1 - s0);
    if (t < 0 && (best === undefined || t > best)) best = t;
  }
  return best === undefined || best < -60 ? undefined : frameAt(f, 0, best);
}

const toFrame = (f: Frame, p: Point): Point => {
  const x = p[0] - f.origin[0],
    y = p[1] - f.origin[1];
  return [x * f.u[0] + y * f.u[1], x * f.v[0] + y * f.v[1]];
};
/** The ring `out` beyond the plots' ground. */
const ringOf = (f: Frame, { left, right, depth }: Shape, out: number) =>
  frameQuad(f, -left - out, right + out, -out, depth + out);

function dig(doc: VectorCityDocument, { frame, shape, from, gates }: Place, water: number): void {
  const path = (id: string, role: "road" | "river", points: Point[], width: number, closed = false) => {
      doc.paths[id] = {
        id,
        role,
        revision: 0,
        origin: "automatic",
        editPolicy: "editable",
        source: curveSource(points, "polyline", closed),
        width: { leftMeters: width / 2, rightMeters: width / 2, stations: [] }
      };
    },
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    out = MOAT_BANK_METERS + water + FIELD_LANE_METERS,
    end = gates.some(g => g.end === "back") ? shape.depth + out : shape.lanes.at(-1)!,
    top = toFrame(frame, from)[1],
    gateAt = (lane: number, side: Gate["end"]) => gates.some(g => g.lane === lane && g.end === side);
  path(TOWN_MOAT_ID, "river", ringOf(frame, shape, MOAT_BANK_METERS + water / 2), water, true);
  path(STREET_ID, "road", [from, frameAt(frame, 0, end)], STREET_METERS);
  const road = roads
    .map(p => ({
      p,
      dist: nearestOnPolyline(
        from,
        samplePath(p).map(s => s.point)
      ).dist
    }))
    .reduce((a, b) => (b.dist < a.dist ? b : a)).p;
  joinVectorGenerationAnchors(doc, [
    nearestRoadAnchor(road, from),
    { pathId: STREET_ID, segmentId: "segment:0", t: 0 }
  ]);
  shape.lanes.forEach((y, i) => {
    const id = `${LANE_PREFIX}${i}`,
      s0 = -shape.left - (gateAt(i, "left") ? out : 0),
      s1 = shape.right + (gateAt(i, "right") ? out : 0);
    path(id, "road", [frameAt(frame, s0, y), frameAt(frame, s1, y)], LANE_METERS);
    joinVectorGenerationAnchors(doc, [
      { pathId: STREET_ID, segmentId: "segment:0", t: Math.min(1, (y - top) / (end - top)) },
      { pathId: id, segmentId: "segment:0", t: -s0 / (s1 - s0) }
    ]);
  });
  for (const id of [STREET_ID, ...shape.lanes.map((_, i) => `${LANE_PREFIX}${i}`)]) bridgeTownMoat(doc, id, "timber");
  rebuildRoadGraph(doc);
}

export interface MoatedVillagePlan {
  plan: RoadsideVillagePlan;
  arms: RoadsideArm[];
  /** The ground within the moat: the plots, the lanes and the bank. */
  within: Point[];
}

/** The homesteads of the ring the skeleton dug, read off its moat and lanes; undefined where it has none. */
export function planMoatedVillage(doc: VectorCityDocument, need: number): MoatedVillagePlan | undefined {
  const street = straight(doc, STREET_ID),
    moat = doc.paths[TOWN_MOAT_ID];
  if (!street || !moat) return undefined;
  const length = Math.hypot(street[1][0] - street[0][0], street[1][1] - street[0][1]),
    v: Point = [(street[1][0] - street[0][0]) / length, (street[1][1] - street[0][1]) / length],
    f: Frame = { origin: street[0], u: [v[1], -v[0]], v },
    ring = samplePath(moat).map(s => toFrame(f, s.point)),
    bank = Math.max(moat.width.leftMeters, moat.width.rightMeters),
    [s0, t0, s1, t1] = [
      Math.min(...ring.map(p => p[0])) + bank,
      Math.min(...ring.map(p => p[1])) + bank,
      Math.max(...ring.map(p => p[0])) - bank,
      Math.max(...ring.map(p => p[1])) - bank
    ],
    inner = {
      s0: s0 + MOAT_BANK_METERS,
      t0: t0 + MOAT_BANK_METERS,
      s1: s1 - MOAT_BANK_METERS,
      t1: t1 - MOAT_BANK_METERS
    },
    lanes = Object.keys(doc.paths)
      .filter(id => id.startsWith(LANE_PREFIX))
      .flatMap(id => {
        const line = straight(doc, id);
        return line ? [{ id, line, t: (toFrame(f, line[0])[1] + toFrame(f, line[1])[1]) / 2 }] : [];
      })
      .sort((a, b) => a.t - b.t),
    blocks: RoadsideBlock[] = [],
    offStreet = STREET_METERS / 2 + PLOT_GAP_METERS,
    offLane = LANE_METERS / 2 + PLOT_GAP_METERS;
  lanes.forEach(({ id, t }, i) => {
    const rows = [
      { side: "left" as const, front: t - offLane, back: i ? (lanes[i - 1].t + t) / 2 : inner.t0 },
      { side: "right" as const, front: t + offLane, back: i < lanes.length - 1 ? (lanes[i + 1].t + t) / 2 : inner.t1 }
    ];
    for (const { side, front, back } of rows)
      for (const [k, [from, to]] of (
        [
          [-offStreet, inner.s0],
          [offStreet, inner.s1]
        ] as const
      ).entries()) {
        const blockId = `${id}:${side}:t1:${k}`,
          run = Math.abs(to - from),
          rng = makeRng(`${doc.recipe.seed}:${blockId}`),
          widths = unevenWidths(
            run,
            JP_MOATED_PROFILE.frontageMeters,
            rng,
            Math.max(1, Math.round(run / JP_MOATED_PROFILE.meanFrontageMeters))
          );
        if (!widths) continue;
        const way = Math.sign(to - from),
          plots: BurgagePlot[] = [];
        let s = from;
        widths.forEach(({ width }, n) => {
          const next = n === widths.length - 1 ? to : s + way * width,
            plotId = `${blockId}:p${n}`,
            [a, b] = [Math.min(s, next), Math.max(s, next)];
          plots.push({
            id: plotId,
            ring: frameQuad(f, a, b, Math.min(front, back), Math.max(front, back)),
            front: [frameAt(f, a, front), frameAt(f, b, front)],
            frontageMeters: b - a,
            depthMeters: Math.abs(back - front),
            kind: "plot",
            parent: plotId,
            undivided: true
          });
          s = next;
        });
        const [a, b] = [Math.min(from, to), Math.max(from, to)];
        blocks.push({
          id: blockId,
          armId: id,
          side,
          tier: 1,
          ring: frameQuad(f, a, b, Math.min(front, back), Math.max(front, back)),
          front: [frameAt(f, a, front), frameAt(f, b, front)],
          depthMeters: Math.abs(back - front),
          plots
        });
      }
  });
  const plots = blocks.reduce((n, b) => n + b.plots.length, 0),
    shortfall = Math.max(0, need - plots);
  return {
    plan: {
      blocks,
      lanes: [],
      plots,
      dwellings: Math.min(need, plots),
      shortfall,
      reasons: shortfall ? ["village-capacity"] : [],
      greens: []
    },
    arms: lanes.map(({ id, line }) => ({ id, points: line })),
    within: frameQuad(f, s0, s1, t0, t1)
  };
}

/** The ends of a road that still runs straight. */
function straight(doc: VectorCityDocument, id: string): [Point, Point] | undefined {
  const path = doc.paths[id];
  if (path?.source.kind !== "curve") return undefined;
  const points = samplePath(path).map(s => s.point),
    ends: [Point, Point] = [points[0], points.at(-1)!];
  return points.every(p => nearestOnPolyline(p, ends).dist < 0.5) ? ends : undefined;
}
