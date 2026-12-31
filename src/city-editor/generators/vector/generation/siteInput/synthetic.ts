import { azimuthToVec, nearestOnPolyline, segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { gentleRiverCourse } from "@/city-editor/generators/site/synthSite";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { smoothCourse } from "@/city-editor/generators/vector/generation/curvedRivers";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorSite } from "@/city-editor/types/vector/generation";
import { importedPath, siteDisk, surfaceHolds } from "./courses";
import { seal } from "./seal";

const RIVER_WIDTH = 16;

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Whether the open polyline stays farther than `gap` from the closed ring without crossing it. */
function riverClears(line: Point[], ring: Point[], gap: number): boolean {
  for (let i = 1; i < line.length; i++)
    for (let j = 0; j < ring.length; j++) {
      const a = ring[j],
        b = ring[(j + 1) % ring.length];
      if (
        segmentsIntersect(line[i - 1], line[i], a, b) ||
        segmentDistance(a, line[i - 1], line[i]) < gap ||
        segmentDistance(line[i], a, b) < gap ||
        segmentDistance(line[i - 1], a, b) < gap
      )
        return false;
    }
  return true;
}

/** The stretches, as distances from the centre, along which the segment to `p` runs within `reach` of a river's
 * course (its water and a margin for the road beside it). */
function wetStretches(course: Point[], p: Point, reach: number): [number, number][] {
  const l = Math.hypot(p[0], p[1]),
    out: [number, number][] = [];
  let from: number | undefined;
  for (let t = 0; t <= l; t += 2) {
    const wet = nearestOnPolyline([(p[0] / l) * t, (p[1] / l) * t], course).dist < reach;
    if (wet && from === undefined) from = t;
    if (!wet && from !== undefined) {
      out.push([from, t]);
      from = undefined;
    }
  }
  if (from !== undefined) out.push([from, l]);
  return out;
}

/** Requested approach bearings (`streets.manualBearings` of a standalone town) no approach of the site comes in from,
 * to within 15° at the map's edge. */
export function unavailableRoadBearings(doc: VectorCityDocument): number[] {
  const streets = (doc.context.requestedSettings as { streets?: { farNode?: string; manualBearings?: number[] } })
    ?.streets;
  // An FMG city keeps its own roads; a synthesized standalone site carries the placeholder burg 0 (FMG's burgs start
  // at 1).
  const fmgCity = doc.site?.kind === "fmg" && doc.site.id !== "fmg-burg:0";
  if (fmgCity || streets?.farNode !== "manualBearings") return [];
  const half = doc.frame.extentMeters / 2,
    ends = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .flatMap(p =>
        samplePath(p)
          .map(s => s.point)
          .filter(q => Math.max(Math.abs(q[0]), Math.abs(q[1])) > half * 0.9)
      )
      .map(q => ((Math.atan2(q[0], q[1]) * 180) / Math.PI + 360) % 360);
  return (streets.manualBearings ?? [])
    .filter(Number.isFinite)
    .map(b => ((b % 360) + 360) % 360)
    .filter(b => !ends.some(e => Math.abs(((e - b + 540) % 360) - 180) <= 15));
}

/** Largest turn of a requested approach bearing off the river's normal that still comes straight in to its bridge. */
const SQUARE_APPROACH_RADIANS = (8 * Math.PI) / 180;

/** Where the ray from `from` along `direction` leaves the square frame of half-size `half`. */
function rayToFrame(from: Point, direction: Point, half: number): Point {
  const l = Math.hypot(direction[0], direction[1]) || 1,
    d: Point = [direction[0] / l, direction[1] / l];
  let t = Infinity;
  for (const k of [0, 1]) if (Math.abs(d[k]) > 1e-12) t = Math.min(t, ((d[k] > 0 ? half : -half) - from[k]) / d[k]);
  return Number.isFinite(t) && t > 0 ? [from[0] + d[0] * t, from[1] + d[1] * t] : from;
}

/** A course carried on along its end tangents to the frame edge, so the river crosses the whole map. */
function courseToFrame(points: Point[], half: number): Point[] {
  if (points.length < 2) return points;
  const [a, b] = points,
    [y, z] = points.slice(-2),
    start = rayToFrame(a, [a[0] - b[0], a[1] - b[1]], half),
    end = rayToFrame(z, [z[0] - y[0], z[1] - y[1]], half),
    far = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.5;
  return [...(far(start, a) ? [start] : []), ...points, ...(far(end, z) ? [end] : [])];
}

/**
 * Synthetic standalone site. Without `vary` the layout is the fixed reference
 * (east-west river, four cardinal roads). With `vary` the seed picks the river
 * bearing, offset and bend and the number and bearings of the approach roads.
 */
export function syntheticVectorInput(
  seed = "meshless",
  radius = 150,
  river = true,
  vary = false,
  /** Rings the varied river keeps clear of, e.g. the civic precinct. */
  keepClear: Point[][] = [],
  /** Half the frame in site radii; the approaches run out to just inside it and the river across it. A walled town
   * takes more, so its roadside can grow out along the approaches (gate-ribbon plan). */
  reach = 1.5,
  /** The varied river's channel: nearly straight, or a gentle meander as `synthSite` lays one
   * (docs/plan/ce-outskirts-workshop-sizes.md §8.21). */
  riverForm: "straight" | "gentle" = "straight",
  /** The map the site is drawn on, when wider than `reach` gives: the river and the approaches run out to its edge. */
  extentMeters = 0,
  /** Compass bearings (degrees clockwise from north) the approaches come in from, replacing the seeded ones (the mesh
   * editor's `streets.manualBearings`). An approach beyond the river crosses it as the seeded river approach does. */
  bearings?: readonly number[]
): VectorCityDocument {
  if (!(radius >= 30 && radius <= 3000 && Number.isFinite(radius))) throw new Error("site-frame");
  const doc = createVectorDocument(seed, Math.max(radius * 2 * reach, extentMeters)),
    half = doc.frame.extentMeters / 2,
    site: VectorSite = {
      kind: "synthetic",
      id: "synthetic-site",
      revision: 0,
      transform: { originMapUnits: [0, 0], metersPerMapUnit: 1, localAxes: "east-north" },
      center: [0, 0],
      domain: [siteDisk([0, 0], radius)],
      water: [],
      fixedPaths: [],
      crossings: []
    };
  const rng = makeRng(`synthetic-site:${seed}`),
    reference = {
      normal: [0, 1] as Point,
      side: 1,
      offset: radius * 0.3,
      points: [
        [-radius * reach, radius * 0.3],
        [radius * reach, radius * 0.3]
      ] as Point[]
    };
  let layout = reference;
  // A varied river is redrawn until it clears the reserved rings; the reference layout is the fallback.
  for (let attempt = 0; vary && attempt < 24; attempt++) {
    const bearing = rng.range(0, Math.PI),
      along: Point = [Math.cos(bearing), Math.sin(bearing)],
      normal: Point = [-along[1], along[0]],
      at = (u: number, v: number): Point => [along[0] * u + normal[0] * v, along[1] * u + normal[1] * v],
      side = rng() < 0.5 ? -1 : 1,
      offset = side * rng.range(0.2, 0.4) * radius,
      // The bend only bulges away from the centre and stays mild, so every in-town crossing
      // keeps within the bridge skew limits.
      bend = side * rng.range(0, 0.06) * radius,
      points =
        riverForm === "gentle"
          ? smoothCourse(
              gentleRiverCourse(rng, along, normal, offset, radius * reach, radius, 0.22 * radius),
              Array.from({ length: 21 }, () => RIVER_WIDTH)
            ).points
          : [at(-radius * reach, offset), at(0, offset + bend), at(radius * reach, offset)];
    // A meander bending tighter than its channel is wide would fold its water over itself (`width-fold`): a small site
    // (a fort's) draws its gentle meander at the site's scale, so a draw whose channel does not hold is drawn again.
    if (
      !river ||
      (keepClear.every(ring => riverClears(points, ring, RIVER_WIDTH / 2 + 12)) &&
        surfaceHolds(importedPath("input-river", "river", courseToFrame(points, half), RIVER_WIDTH)))
    ) {
      layout = { normal, side, offset, points };
      break;
    }
  }
  const { normal, side, offset } = layout;
  // Laid inside the reach, then carried on to the map's edge: a river never stops short in the open country.
  const riverPoints = courseToFrame(layout.points, half);
  if (river) doc.paths["input-river"] = importedPath("input-river", "river", riverPoints, RIVER_WIDTH);
  // Beyond the river: across its line from the centre (a gentle meander's own course, not its axis).
  const crossesCourse = (p: Point) =>
    riverPoints.slice(1).some((b, k) => segmentsIntersect([0, 0], p, riverPoints[k], b));
  const beyondRiver = (p: Point) =>
    river &&
    (riverForm === "gentle" ? crossesCourse(p) : Math.sign(p[0] * normal[0] + p[1] * normal[1] - offset) === side);
  // The approach across the river, along its normal so its bridge stays square to the flow; `skewDegrees` turns it
  // off the normal. A meandering river is crossed where it comes nearest the centre: the approach from there runs out
  // along the course's normal, so its bridge is square to the flow, and the town's bank beyond it is widest.
  const across = (skewDegrees: number): Point => {
    const skew = skewDegrees * (Math.PI / 180),
      n: Point = [side * normal[0], side * normal[1]];
    let d: Point = [n[0] * Math.cos(skew) - n[1] * Math.sin(skew), n[0] * Math.sin(skew) + n[1] * Math.cos(skew)];
    if (riverForm === "gentle") {
      const near = nearestOnPolyline([0, 0], riverPoints).point,
        l = Math.hypot(near[0], near[1]);
      if (l > 1e-6) d = [near[0] / l, near[1] / l];
    }
    return d;
  };
  /** Where each approach ends (`p`, on its bearing from the centre) and, when it does not come straight in along that
   * bearing, the map-edge point it comes from. */
  let roads: { p: Point; from?: Point }[];
  if (bearings?.length) {
    const out = radius * (reach - 0.1),
      d = river ? across(0) : undefined;
    // An approach from beyond the river comes in from its bearing and turns to the square crossing: no bridge is laid
    // askew to the flow.
    roads = bearings.map(b => {
      const [x, y] = azimuthToVec(b),
        p: Point = [x * out, y * out];
      if (!d || !beyondRiver(p) || Math.acos(Math.min(1, x * d[0] + y * d[1])) <= SQUARE_APPROACH_RADIANS) return { p };
      return { p: [d[0] * out, d[1] * out], from: rayToFrame(p, p, half) };
    });
  } else if (vary) {
    const count = rng.int(3, 6),
      start = rng.range(0, 2 * Math.PI),
      out = radius * (reach - 0.1);
    roads = [];
    // Approaches on the town side of the river enter from any bearing.
    for (let i = 0; i < count; i++) {
      const angle = start + ((i + rng.range(-0.25, 0.25)) / count) * 2 * Math.PI,
        p: Point = [Math.cos(angle) * out, Math.sin(angle) * out];
      if (!beyondRiver(p)) roads.push({ p });
    }
    // One approach crosses the river close to its normal so its bridge stays square to the flow.
    if (river) {
      const d = across(rng.range(-8, 8));
      roads.push({ p: [d[0] * out, d[1] * out] });
    }
  } else
    roads = (
      [
        [radius * (reach - 0.1), 0],
        [0, -radius * (reach - 0.1)],
        [-radius * (reach - 0.1), 0],
        [0, radius * (reach - 0.1)]
      ] as Point[]
    ).map(p => ({ p }));
  for (const [i, { p, from }] of roads.entries()) {
    const out = Math.hypot(p[0], p[1]) / radius,
      // An approach across a meandering river starts past its last crossing of the ray, so the road itself stays dry
      // and the skeleton lays the bridge (as it does across a straight river).
      cut = river && riverForm === "gentle" ? wetStretches(riverPoints, p, RIVER_WIDTH / 2 + 8) : [],
      past = cut.length ? cut.at(-1)![1] : undefined,
      reachOut = Math.max(0.85, past === undefined ? 0 : (past + 6) / radius),
      endpoint: Point = [(p[0] / out) * reachOut, (p[1] / out) * reachOut],
      id = `input-road:${i}`;
    // A river that meanders out towards the site's edge on this bearing leaves too little dry land beyond it to start
    // an approach: none here.
    if (past !== undefined && (past + 6) / radius > 0.75) continue;
    // Nor where the bearing crosses a meander twice: the way in would need a second, oblique bridge.
    if (cut.length > 1) continue;
    // The approach comes in from the map's edge, unless that longer way would meet the river.
    const edge = from ?? rayToFrame(p, p, half),
      wet = (q: Point) =>
        river && riverPoints.slice(1).some((b, k) => segmentsIntersect(q, endpoint, riverPoints[k], b));
    if (from && wet(from)) continue;
    doc.paths[id] = importedPath(id, "road", [!wet(edge) || wet(p) ? edge : p, endpoint], 5);
  }
  site.fixedPaths = Object.values(doc.paths).map(p => structuredClone(p));
  return seal(doc, site);
}
