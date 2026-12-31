import { closeCorridor } from "@/city-editor/generators/generation/skeleton/vector";
import { azimuthToVec, nearestOnPolyline, segmentsIntersect, sideOfPolyline } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { gentleRiverCourse } from "@/city-editor/generators/site/synthSite";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { connectVectorAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { containsRegion, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { fmgRelief } from "@/city-editor/generators/vector/relief";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath, VectorSegment } from "@/city-editor/types/vector/document";
import type { VectorPolygon, VectorSite } from "@/city-editor/types/vector/generation";
import { FIXED_SITE_CROSSING_BUDGETS, validFixedBurgCrossings } from "@/services/fixedBurgCrossingContract";
import {
  bridgeSkewDegrees,
  bridgeSkewTierForPeriod,
  bridgeStructureForRouteGroup,
  resolveBridgeSkewLimit,
  withinBridgeSkewLimit
} from "@/utils/bridgeSkewPolicy";
import { smoothCourse } from "./curvedRivers";
import { descriptorRiverCrossing, riverBridgeStructure, roadFromFerryLanding, roadToFerryLanding } from "./ferries";

const copy = (p: readonly number[]): Point => [p[0], p[1]];
/** The road CE lays from a port's centre to the shore its sea route leaves from, when no land road reaches it. */
export const SHORE_ROAD_PREFIX = "fmg-shore-road:";
export const siteDisk = (center: Point, radius: number): VectorPolygon => ({
  outer: Array.from(
    { length: 128 },
    (_, i): Point => [
      center[0] + radius * Math.cos((i * Math.PI) / 64),
      center[1] + radius * Math.sin((i * Math.PI) / 64)
    ]
  ),
  holes: []
});
/**
 * A course without consecutive repeated points, with its widths. FMG descriptors saved before the clip fix in
 * `sitePolylineGeometry` can repeat a point that two clipped spans rounded to; a repeat is not a span.
 */
function withoutRepeats(points: Point[], widths?: number[]): { points: Point[]; widths: number[] } {
  const kept: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const last = kept.length ? points[kept.at(-1)!] : undefined;
    if (!last || Math.hypot(points[i][0] - last[0], points[i][1] - last[1]) >= 1e-6) kept.push(i);
  }
  return { points: kept.map(i => points[i]), widths: widths ? kept.map(i => widths[i]) : [] };
}
/** A line moved sideways, to its left for a positive distance. */
function offsetLine(points: Point[], distance: number): Point[] {
  const normals = points.slice(1).map((b, i): Point => {
    const a = points[i],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  });
  return points.map((p, i): Point => {
    const a = normals[Math.max(0, i - 1)],
      b = normals[Math.min(normals.length - 1, i)],
      n = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1,
      m: Point = [(a[0] + b[0]) / n, (a[1] + b[1]) / n],
      // A mitre: each edge keeps its distance across the bend.
      reach = distance / Math.max(0.25, m[0] * a[0] + m[1] * a[1]);
    return [p[0] + m[0] * reach, p[1] + m[1] * reach];
  });
}
/** How far either side of FMG's crossing a road may meet the river it bridges. */
const CROSSING_MARGIN_METERS = 20;
const importedPath = (id: string, role: VectorPath["role"], points: Point[], width: number): VectorPath => ({
  id,
  role,
  revision: 0,
  origin: "imported",
  editPolicy: "fixed",
  source: curveSource(withoutRepeats(points).points, "polyline", false),
  width: { leftMeters: width / 2, rightMeters: width / 2, stations: [] }
});
/**
 * The course with each corner rounded on an arc of at least `minRadius` (a band's half width): a centreline bending
 * tighter than that folds the band's inner edge. A corner whose legs are too short for that arc takes the widest arc
 * they hold (half of a shared leg, nearly all of an end leg). Arcs are drawn in steps of at most 10 degrees.
 */
export function filletCourse(points: Point[], minRadius: number): Point[] {
  if (points.length < 3) return points.map(copy);
  const legs = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1])),
    out: Point[] = [copy(points[0])];
  for (let i = 1; i < points.length - 1; i++) {
    const v = points[i],
      d1: Point = [(v[0] - points[i - 1][0]) / legs[i - 1], (v[1] - points[i - 1][1]) / legs[i - 1]],
      d2: Point = [(points[i + 1][0] - v[0]) / legs[i], (points[i + 1][1] - v[1]) / legs[i]],
      turn = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])));
    if (turn < (2 * Math.PI) / 180) {
      out.push(copy(v));
      continue;
    }
    const room = Math.min(legs[i - 1] * (i === 1 ? 0.95 : 0.5), legs[i] * (i === points.length - 2 ? 0.95 : 0.5)),
      // Nearly reversing legs cannot hold any arc beside the vertex: tan(turn/2) grows without bound.
      tangentFactor = Math.tan(Math.min(turn, Math.PI * 0.995) / 2),
      reach = Math.min(minRadius * tangentFactor, room),
      radius = reach / tangentFactor,
      side = Math.sign(d1[0] * d2[1] - d1[1] * d2[0]) || 1,
      start: Point = [v[0] - d1[0] * reach, v[1] - d1[1] * reach],
      centre: Point = [start[0] - d1[1] * radius * side, start[1] + d1[0] * radius * side],
      from = Math.atan2(start[1] - centre[1], start[0] - centre[0]),
      steps = Math.max(2, Math.ceil(turn / ((10 * Math.PI) / 180)));
    for (let k = 0; k <= steps; k++) {
      const a = from + side * turn * (k / steps);
      out.push([centre[0] + Math.cos(a) * radius, centre[1] + Math.sin(a) * radius]);
    }
  }
  out.push(copy(points.at(-1)!));
  return withoutRepeats(out).points;
}
/**
 * An imported road whose course folds its own width (an FMG road that turns back on itself near the town point) is
 * drawn with its corners rounded, as a carriageway would take them. A course that still folds on a stub at its far end
 * shorter than the road is wide (a branch FMG cut at the window's edge a step past a turn) loses the stub.
 */
function simplifyPreserving(
  points: Point[],
  tolerance: number,
  pinned?: readonly (readonly [number, number])[]
): Point[] {
  if (!pinned?.length || points.length <= 2) return simplifyFreehand(points, tolerance);
  const cuts: number[] = [0];
  for (let i = 1; i < points.length - 1; i++)
    if (pinned.some(q => Math.hypot(points[i][0] - q[0], points[i][1] - q[1]) < 1e-6)) cuts.push(i);
  cuts.push(points.length - 1);
  const out: Point[] = [];
  for (let k = 0; k < cuts.length - 1; k++) {
    const part = simplifyFreehand(points.slice(cuts[k], cuts[k + 1] + 1), tolerance);
    out.push(...(k ? part.slice(1) : part));
  }
  return out;
}

function importedRoad(
  id: string,
  points: Point[],
  width: number,
  pinned?: readonly (readonly [number, number])[]
): VectorPath {
  const path = importedPath(id, "road", points, width);
  if (surfaceHolds(path)) return path;
  const straightened = withoutSpikes(withoutRepeats(points).points),
    trimmed = withoutShortEnds(straightened, width);
  for (const course of [
    straightened,
    filletCourse(straightened, width * 0.55),
    trimmed,
    ...[0.5, 1, 2, 4].map(tolerance => simplifyPreserving(straightened, tolerance, pinned))
  ]) {
    if (course.length < 2) continue;
    const eased = importedPath(id, "road", course, width);
    if (surfaceHolds(eased)) return eased;
  }
  return path;
}
/**
 * The course without the stub at its far end: a last segment shorter than `length` is cut off, so the course ends where
 * it last turned (docs/analytics/ce-meshless-fmg-20261205.md B). The first point, the town's, is kept.
 */
export function withoutShortEnds(points: Point[], length: number): Point[] {
  const out = points.map(copy);
  while (out.length > 2 && Math.hypot(out.at(-1)![0] - out.at(-2)![0], out.at(-1)![1] - out.at(-2)![1]) < length)
    out.pop();
  return out;
}
/**
 * The course without its spikes: an inner vertex where it turns back by more than `maxTurnDegrees` is dropped (FMG
 * joins a road to the town point and back out along nearly the same line), until none is left.
 */
export function withoutSpikes(points: Point[], maxTurnDegrees = 120): Point[] {
  const out = points.map(copy),
    limit = Math.cos((maxTurnDegrees * Math.PI) / 180);
  for (let i = 1; i < out.length - 1; ) {
    const a = out[i - 1],
      v = out[i],
      b = out[i + 1],
      d1: Point = [v[0] - a[0], v[1] - a[1]],
      d2: Point = [b[0] - v[0], b[1] - v[1]],
      n = Math.hypot(...d1) * Math.hypot(...d2);
    if (n > 0 && (d1[0] * d2[0] + d1[1] * d2[1]) / n < limit) {
      out.splice(i, 1);
      i = Math.max(1, i - 1);
    } else i++;
  }
  return out;
}
const surfaceHolds = (path: VectorPath) => {
  try {
    pathSurface(path);
    return true;
  } catch {
    return false;
  }
};
/** Where the segment from inside point `a` to `b` leaves the square window of half size `half`. */
function windowExit(a: Point, b: Point, half: number): Point {
  let t = 1;
  for (const axis of [0, 1])
    if (b[axis] !== a[axis]) {
      const edge = b[axis] > a[axis] ? half : -half,
        at = (edge - a[axis]) / (b[axis] - a[axis]);
      if (at >= 0 && at < t) t = at;
    }
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
/**
 * A river course cut at the window. The synthesized course can step past the window and then end on its edge,
 * turning back on itself; a ribbon around that end folds. Leading and trailing points outside or on the edge give
 * way to the point where the course crosses the edge, with the width of the inside neighbour.
 */
function trimToWindow(points: Point[], widths: number[], half: number) {
  const inside = (p: Point) => Math.abs(p[0]) < half - 1e-6 && Math.abs(p[1]) < half - 1e-6,
    first = points.findIndex(inside),
    last = points.findLastIndex(inside);
  if (first < 0 || (first === 0 && last === points.length - 1)) return { points, widthsMeters: widths };
  const kept = points.slice(first, last + 1),
    keptWidths = widths.slice(first, last + 1);
  if (first > 0) {
    kept.unshift(windowExit(points[first], points[first - 1], half));
    keptWidths.unshift(widths[first]);
  }
  if (last < points.length - 1) {
    kept.push(windowExit(points[last], points[last + 1], half));
    keptWidths.push(widths[last]);
  }
  return { points: kept, widthsMeters: keptWidths };
}
function seal(doc: VectorCityDocument, site: VectorSite): VectorCityDocument {
  doc.site = site;
  const heightfield = site.descriptor?.terrain.heightfield;
  // Level ground needs no relief: the site stands on the flat datum. FMG's heights are the natural relief's low
  // frequency (docs/plan/ce-meshless-natural-relief.md §6.2).
  const relief = heightfield && doc.frame.extentMeters <= 10000 ? fmgRelief(heightfield, doc.recipe.seed) : undefined;
  if (relief) doc.environment = { features: {}, hidden: [], relief };
  if (!containsRegion(site.domain, site.center) || containsRegion(allVectorWater(doc), site.center))
    throw new Error("site-center-water");
  rebuildRoadGraph(doc);
  assertVectorDocument(doc);
  return doc;
}
/** Points along a line at `count` even shares of its length. */
function resampled(line: Point[], count: number): Point[] {
  const lengths = [0];
  for (let i = 1; i < line.length; i++)
    lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = lengths.at(-1)!;
  return Array.from({ length: count }, (_, k) => {
    const at = (total * k) / Math.max(1, count - 1);
    let i = 1;
    while (i < line.length - 1 && lengths[i] < at) i++;
    const span = lengths[i] - lengths[i - 1] || 1,
      t = Math.min(1, Math.max(0, (at - lengths[i - 1]) / span));
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
  });
}

/**
 * The course of a surveyed river as its water runs: the middle of its two banks, the outline's stretches between the
 * ends FMG cut it off at (`artificialCaps`), or between one such end and the river's own end (its source or mouth).
 * FMG's course points are its cells' centres, and a river with no crossing in the town ran from them, up to hundreds
 * of metres off its water (docs/analytics/ce-meshless-fmg-20261205.md E, the user's decision 2026-12-05). Undefined
 * when the outline has no such ends (water wholly in the window) or more than two. Runs the way `along` runs.
 */
function surveyedCourse(
  surveyed: {
    rings: readonly (readonly (readonly number[])[])[];
    artificialCaps?: readonly (readonly [number, number])[];
  },
  along: Point[]
): Point[] | undefined {
  const ring = surveyed.rings[0].map(copy),
    n = ring.length,
    caps = (surveyed.artificialCaps ?? [])
      .filter(c => c[0] === 0)
      .map(c => c[1])
      .sort((a, b) => a - b),
    at = (i: number) => ring[((i % n) + n) % n];
  if (n < 6 || !caps.length || caps.length > 2) return undefined;
  let left: Point[], right: Point[];
  if (caps.length === 2) {
    const [a, b] = caps;
    left = Array.from({ length: b - a }, (_, k) => at(a + 1 + k));
    right = Array.from({ length: n - (b - a) }, (_, k) => at(a - k));
  } else {
    // One cut end: the banks meet at the river's own end, halfway round the outline from the cut.
    const cut = caps[0],
      half = Math.floor(n / 2);
    left = Array.from({ length: half }, (_, k) => at(cut + 1 + k));
    right = Array.from({ length: n - half }, (_, k) => at(cut - k));
  }
  if (left.length < 2 || right.length < 2) return undefined;
  const count = Math.max(left.length, right.length),
    l = resampled(left, count),
    r = resampled(right, count),
    course = withoutRepeats(l.map((p, i): Point => [(p[0] + r[i][0]) / 2, (p[1] + r[i][1]) / 2])).points;
  if (course.length < 2) return undefined;
  const d = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  return d(course[0], along[0]) + d(course.at(-1)!, along.at(-1)!) >
    d(course[0], along.at(-1)!) + d(course.at(-1)!, along[0])
    ? course.reverse()
    : course;
}

export function vectorInputFromDescriptor(
  descriptor: BurgSiteDescriptor,
  /** Draw unsurveyed rivers as smooth curves through their course points (a synthesized meshless site). */
  options: { curvedRivers?: boolean } = {}
): VectorCityDocument {
  const d = structuredClone(descriptor),
    fixed = d.fixedCrossings;
  if (fixed && !validFixedBurgCrossings(fixed, FIXED_SITE_CROSSING_BUDGETS)) throw new Error("fixed-input-invalid");
  if (!(d.frame.extentMeters > 0 && d.frame.cityRadiusMeters > 0 && d.frame.metersPerMapUnit > 0))
    throw new Error("site-frame");
  if (d.regionalSurface?.unknown.some(r => containsRegion([{ outer: r, holes: [] }], [0, 0])))
    throw new Error("site-unknown");
  let doc = createVectorDocument(d.burg.seed, d.frame.extentMeters);
  doc.context.historicalPeriod = d.historicalPeriod ?? "highMedieval";
  doc.context.targetPopulation = Math.max(0, Math.round(d.burg.population));
  const allowance = resolveBridgeSkewLimit(doc.context.historicalPeriod, d.transport);
  doc.context.bridgeSkewTier = Math.max(
    bridgeSkewTierForPeriod(doc.context.historicalPeriod),
    allowance > 25 ? 2 : allowance > 20 ? 1 : 0
  ) as 0 | 1 | 2;
  // Exporters already recenter local geometry and originMapUnits; the historical offset is provenance.
  const center: Point = [0, 0],
    site: VectorSite = {
      kind: "fmg",
      id: `fmg-burg:${d.burg.id}`,
      revision: fixed?.revision ?? 0,
      transform: {
        originMapUnits: copy(d.frame.originMapUnits),
        metersPerMapUnit: d.frame.metersPerMapUnit,
        localAxes: "east-north"
      },
      center,
      domain: [siteDisk(center, d.frame.cityRadiusMeters)],
      water: [],
      fixedPaths: [],
      crossings: [],
      descriptor: d
    };
  if (d.regionalSurface?.unknown.length)
    site.domain = regionBoolean(
      site.domain,
      d.regionalSurface.unknown.map(r => ({ outer: r.map(copy), holes: [] })),
      "difference"
    );
  const witnesses = new Map<string, { pathId: string; segmentId: string; t: number }>();
  for (const crossing of fixed?.crossings ?? []) {
    const id = `fmg-river:${crossing.riverId}:${crossing.geometryVersion}`,
      controls = crossing.witness.controls,
      existing = doc.paths[id],
      existingSegments = existing?.source.kind === "curve" ? existing.source.segments : [];
    const piece = (segmentId: string): VectorSegment =>
      crossing.witness.kind === "cubic"
        ? {
            id: segmentId,
            kind: "cubic",
            from: copy(controls[0]),
            control1: copy(controls[1]),
            control2: copy(controls[2]),
            to: copy(controls[3])
          }
        : { id: segmentId, kind: "line", from: copy(controls[0]), to: copy(controls[1]) };
    const river = d.rivers.find(r => r.riverId === crossing.riverId);
    if (!river) throw new Error("fixed-input-invalid");
    const width = river.widthMeters,
      same = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6,
      shape = (segment: VectorSegment) => JSON.stringify({ ...segment, id: "" }),
      shared = existingSegments.find(s => shape(s) === shape(piece("")));
    // Two crossings near a joint of the river each carry one of the two pieces that meet there: the river is both
    // pieces, one after the other. Pieces that neither repeat nor join are a conflict.
    let segmentId = shared?.id ?? `witness:${crossing.geometryVersion}`,
      segments = shared ? existingSegments : [piece(segmentId)];
    if (existing && !shared) {
      segmentId = `witness:${crossing.geometryVersion}:${existingSegments.length}`;
      const added = piece(segmentId);
      if (same(existingSegments.at(-1)!.to, added.from)) segments = [...existingSegments, added];
      else if (same(added.to, existingSegments[0].from)) segments = [added, ...existingSegments];
      else throw new Error("fixed-witness-conflict");
    }
    doc.paths[id] = {
      id,
      role: "river",
      revision: 0,
      origin: "imported",
      editPolicy: "fixed",
      source: { kind: "curve", closed: false, segments },
      width: { leftMeters: width / 2, rightMeters: width / 2, stations: [] }
    };
    witnesses.set(String(crossing.id), { pathId: id, segmentId, t: crossing.witness.parameter });
  }
  for (const river of d.rivers) {
    const surveyed = fixed?.rivers.find(r => r.id === river.riverId),
      witnessPaths = Object.keys(doc.paths).filter(id => id.startsWith(`fmg-river:${river.riverId}:`));
    if (witnessPaths.length) {
      for (const id of witnessPaths) {
        if (!surveyed?.rings.length) throw new Error("fixed-water-missing");
        site.water.push({
          id: `water:${id}`,
          riverPathId: id,
          polygons: [{ outer: surveyed.rings[0].map(copy), holes: surveyed.rings.slice(1).map(r => r.map(copy)) }]
        });
      }
    } else
      for (let i = 0; i < river.segments.length; i++) {
        const drawn = withoutRepeats(river.segments[i].points, river.segments[i].widthsMeters),
          // A river in one course takes the course of its surveyed water.
          ownCourse =
            surveyed?.rings.length && river.segments.length === 1 && drawn.points.length >= 2
              ? surveyedCourse(surveyed, drawn.points)
              : undefined,
          course = ownCourse ? { points: ownCourse, widths: ownCourse.map(() => river.widthMeters) } : drawn;
        if (course.points.length < 2) continue;
        const trimmed = trimToWindow(course.points, course.widths, doc.frame.extentMeters / 2),
          smoothed =
            options.curvedRivers && !surveyed?.rings.length
              ? smoothCourse(trimmed.points, trimmed.widthsMeters)
              : { points: trimmed.points, widths: trimmed.widthsMeters },
          segment = { points: smoothed.points, widthsMeters: smoothed.widths },
          id = `fmg-river:${river.riverId}:segment:${i}`;
        doc.paths[id] = importedPath(id, "river", segment.points.map(copy), river.widthMeters);
        segment.widthsMeters.forEach((width, j) => {
          if (j > 0 && j < segment.points.length - 1)
            doc.paths[id].width.stations.push({
              anchor: { pathId: id, segmentId: `segment:${j}`, t: 0 },
              leftMeters: width / 2,
              rightMeters: width / 2
            });
        });
        // A drawn course can bend tighter than its own width, which folds the channel's banks. Such a course is
        // eased until its banks stay apart (an unsurveyed river, or the middle of surveyed banks; surveyed banks are
        // kept as given).
        if (!surveyed?.rings.length || ownCourse)
          for (const tolerance of [0, 2, 5, 10, 20]) {
            try {
              pathSurface(doc.paths[id]);
              break;
            } catch {
              const eased = simplifyFreehand(segment.points.map(copy), tolerance || 1);
              doc.paths[id] = importedPath(
                id,
                "river",
                eased.length >= 2 ? eased : segment.points.map(copy),
                Math.max(river.widthMeters, ...segment.widthsMeters)
              );
            }
          }
        // A bend still too tight for a wide river is rounded on an arc of its half width; where its legs are too
        // short for that, the channel narrows to what the arc holds rather than the town not being drawn. A surveyed
        // river keeps its surveyed water; only its centreline is rounded.
        if (!surfaceHolds(doc.paths[id])) {
          const width = Math.max(river.widthMeters, ...segment.widthsMeters),
            rounded = filletCourse(segment.points, width * 0.55);
          // Surveyed water is drawn from its rings, so its centreline band may narrow further than a drawn one.
          for (const scale of surveyed?.rings.length ? [1, 0.5, 0.25, 0.1, 0.05] : [1, 0.75, 0.5, 0.35, 0.25]) {
            const narrowed = importedPath(id, "river", rounded, width * scale);
            if (!surfaceHolds(narrowed)) continue;
            doc.paths[id] = narrowed;
            break;
          }
        }
        if (surveyed?.rings.length)
          site.water.push({
            id: `water:${id}`,
            riverPathId: id,
            polygons: [{ outer: surveyed.rings[0].map(copy), holes: surveyed.rings.slice(1).map(r => r.map(copy)) }]
          });
        else if (river.leftBankSegments[i]?.length && river.rightBankSegments[i]?.length)
          site.water.push({
            id: `water:${id}`,
            riverPathId: id,
            polygons: [
              {
                outer: [...river.leftBankSegments[i].map(copy), ...river.rightBankSegments[i].map(copy).reverse()],
                holes: []
              }
            ]
          });
      }
  }
  // A kilometre-wide river can show only its town-side bank in the window, its centreline lying beyond it (FMG clips
  // the course away): its water is its surveyed water, else drawn from that bank as the mesh editor draws it
  // (`buildChannels`). Its path runs half the river's width beyond the bank, so the river port has its river.
  for (const river of d.rivers) {
    if (
      river.snappedToBank ||
      river.segments.some(s => s.points.length >= 2) ||
      Object.keys(doc.paths).some(id => id.startsWith(`fmg-river:${river.riverId}:`))
    )
      continue;
    const surveyed = fixed?.rivers.find(r => r.id === river.riverId && r.rings.length);
    const banks = [...river.leftBankSegments, ...river.rightBankSegments]
      .map(line => withoutRepeats(line.map(copy)).points)
      .filter(line => line.length >= 2);
    for (const [k, bank] of banks.entries()) {
      // The water lies on the bank's far side from the town.
      const side = Math.sign(sideOfPolyline([0, 0], bank)) || (river.cityBank === "left" ? 1 : -1),
        id = `fmg-river:${river.riverId}:bank:${k}`;
      // Its water is drawn from the polygon. Moved a kilometre off a bending bank, the course would loop on itself:
      // where it does, the course runs along the bank's chord instead.
      const course = offsetLine(bank, (-side * river.widthMeters) / 2),
        chord = offsetLine([bank[0], bank.at(-1)!], (-side * river.widthMeters) / 2),
        path = importedPath(id, "river", course, river.widthMeters);
      doc.paths[id] = surfaceHolds(path) ? path : importedPath(id, "river", chord, river.widthMeters);
      site.water.push({
        id: `water:${id}`,
        riverPathId: id,
        // Surveyed water is the river's own; else the band from the bank across the river's width.
        polygons: [
          surveyed
            ? { outer: surveyed.rings[0].map(copy), holes: surveyed.rings.slice(1).map(r => r.map(copy)) }
            : { outer: [...bank, ...offsetLine(bank, -side * river.widthMeters).reverse()], holes: [] }
        ]
      });
    }
  }
  for (const obstacle of fixed?.obstacles ?? [])
    site.water.push({
      id: `fmg-water:${obstacle.id}`,
      polygons: [{ outer: obstacle.rings[0].map(copy), holes: obstacle.rings.slice(1).map(r => r.map(copy)) }]
    });
  for (const [i, feature] of (d.regionalSurface?.features ?? []).entries())
    if (feature.kind === "water")
      site.water.push({ id: `fmg-regional-water:${i}`, polygons: [{ outer: feature.ring.map(copy), holes: [] }] });
  if (d.waterbody && !site.water.some(w => !w.riverPathId)) {
    for (const [i, line] of d.waterbody.shoreline.entries()) {
      // As the mesh skeleton does: a shoreline reaching past the window closes on a square around it instead,
      // or the closing walk along the window crosses the shoreline.
      // FMG repeats a shoreline vertex where two of its segments meet; a repeated point is not an edge.
      const shore = line.map(copy).filter((p, j, all) => !j || p[0] !== all[j - 1][0] || p[1] !== all[j - 1][1]),
        polygon = closeCorridor(
          shore,
          azimuthToVec(d.waterbody.shoreAzimuthDeg),
          Math.max(doc.frame.extentMeters / 2, ...shore.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))) + 1
        );
      if (!polygon) throw new Error("coastal-coverage-missing");
      site.water.push({ id: `fmg-coast:${i}`, polygons: [{ outer: polygon, holes: [] }] });
    }
    // A port whose shore lies beyond the window (a lake port kilometres from its drawn shore) has no coast here, as
    // in the mesh editor (`extractCoast`): FMG's waterfront check reports it; City Editor does not invent one.
    if (d.waterbody.shoreline.some(line => line.length >= 2) && !site.water.some(w => !w.riverPathId))
      throw new Error("coastal-coverage-missing");
  }
  for (const [i, road] of d.roads.entries())
    if (road.group !== "searoutes") {
      const id = `fmg-road:${road.routeId}:${i}`;
      const crossing =
        road.sharedCrossingId !== undefined ? fixed?.crossings.find(c => c.id === road.sharedCrossingId) : undefined;
      const pinned = crossing ? [crossing.approachA, crossing.approachB] : undefined;
      doc.paths[id] = importedRoad(id, road.path.map(copy), fixed?.roadWidthMeters ?? 5, pinned);
      for (const [j, branch] of (road.sharedBranches ?? []).entries()) {
        const branchId = `fmg-branch:${road.routeId}:${i}:${j}`;
        doc.paths[branchId] = importedRoad(branchId, branch.path.map(copy), fixed?.roadWidthMeters ?? 5, pinned);
      }
    }
  // A port no land road of FMG's reaches (13 Seras: only its sea route) has a road of its own from its centre down to
  // the shore its sea route leaves from, as a town's way to its harbour: its wall takes a gate there and its streets
  // and harbour hang on it (docs/analytics/ce-meshless-fmg-20261205.md, M).
  const seaRoute = d.roads.findIndex(r => r.group === "searoutes" && r.path.length);
  if (d.burg.port && seaRoute >= 0 && d.roads.every(r => r.group === "searoutes")) {
    const road = d.roads[seaRoute],
      id = `${SHORE_ROAD_PREFIX}${road.routeId}:${seaRoute}`,
      water = site.water.filter(w => !w.riverPathId).flatMap(w => w.polygons),
      course = [copy(site.center), ...road.path.map(copy)].filter(
        (q, i, all) => !i || Math.hypot(q[0] - all[i - 1][0], q[1] - all[i - 1][1]) > 1
      ),
      cut = roadToFerryLanding(course, (fixed?.roadWidthMeters ?? 5) / 2, q => containsRegion(water, q), site.center);
    if (cut && cut.length >= 2) doc.paths[id] = importedRoad(id, cut, fixed?.roadWidthMeters ?? 5);
  }
  // A road over a river FMG crosses by ferry ends on the town bank, where its ferry lands (P5b-4).
  for (const river of d.rivers) {
    if (descriptorRiverCrossing(d, river).kind !== "ferry") continue;
    const channel = [
      ...site.water.filter(w => w.riverPathId?.startsWith(`fmg-river:${river.riverId}:`)).flatMap(w => w.polygons),
      ...Object.values(doc.paths)
        .filter(
          p =>
            p.role === "river" &&
            p.id.startsWith(`fmg-river:${river.riverId}:`) &&
            !site.water.some(w => w.riverPathId === p.id)
        )
        .map(pathSurface)
    ];
    if (!channel.length) continue;
    for (const [i, road] of d.roads.entries()) {
      const id = `fmg-road:${road.routeId}:${i}`,
        path = doc.paths[id];
      if (!path || road.sharedCrossingId !== undefined) continue;
      const wet = (p: Point) => containsRegion(channel, p),
        cut = roadToFerryLanding(road.path.map(copy), path.width.leftMeters, wet, site.center);
      if (!cut) continue;
      doc.paths[id] = importedRoad(id, cut, path.width.leftMeters + path.width.rightMeters);
      // The road goes on beyond the river from where the ferry lands on the far bank (P9g-3), as the mesh editor
      // draws its river connection's far road.
      const far = roadFromFerryLanding(road.path.map(copy), path.width.leftMeters, wet, site.center);
      if (far) doc.paths[`${id}:far`] = importedRoad(`${id}:far`, far, path.width.leftMeters + path.width.rightMeters);
    }
  }
  // A land road FMG drew straight across the sea or a lake to its next node ends on the town's shore: nothing
  // bridges open water, and a road left running into it would hold the whole town back (`unbridged-road`).
  const endAtShore = (water: VectorPolygon[]) => {
    if (water.length)
      for (const path of Object.values(doc.paths)) {
        if (path.role !== "road" || !/^fmg-(road|branch):/.test(path.id)) continue;
        if (!regionsOverlap(regionBoolean([pathSurface(path)], site.domain, "intersection"), water, 1e-5)) continue;
        const cut = roadToFerryLanding(
          samplePath(path).map(s => s.point),
          path.width.leftMeters,
          p => containsRegion(water, p),
          site.center
        );
        if (cut && cut.length >= 2) doc.paths[path.id] = importedRoad(path.id, cut, path.width.leftMeters * 2);
      }
  };
  endAtShore(site.water.filter(w => !w.riverPathId).flatMap(w => w.polygons));
  // So does a road into a surveyed river where FMG certified no crossing (its bridges come as fixed crossings below):
  // a river FMG's road runs along, or one too wide or skewed for the period, has no bridge, as at the bank of a ferry.
  // The water at FMG's own crossings is left out: a road meeting its bridge reaches the water under the deck.
  if (fixed)
    endAtShore(
      regionBoolean(
        site.water
          .filter(w => fixed.rivers.some(r => r.rings.length && w.riverPathId?.startsWith(`fmg-river:${r.id}:`)))
          .flatMap(w => w.polygons),
        fixed.crossings.map(c =>
          pathSurface(
            importedPath(
              "crossing-probe",
              "road",
              [c.approachA, c.deckA, c.deckB, c.approachB].map(copy),
              fixed.roadWidthMeters + CROSSING_MARGIN_METERS * 2
            )
          )
        ),
        "difference"
      )
    );
  // Fixed deck and approaches are copied, not refitted to the derived river band or a city mesh.
  for (const crossing of fixed?.crossings ?? []) {
    const roadId = `fmg-crossing:${crossing.id}`,
      bridgeId = `fmg-bridge:${crossing.id}`,
      id = crossing.id;
    doc.paths[roadId] = importedPath(
      roadId,
      "road",
      [crossing.approachA, crossing.deckA, crossing.deckB, crossing.approachB].map(copy),
      fixed!.roadWidthMeters
    );
    // FMG certified it at a stone or timber bridge's skew by its road; timber, all an early medieval river has, may
    // stand at the wider of the two.
    const structure =
      riverBridgeStructure(doc) === "timber"
        ? "timber"
        : bridgeStructureForRouteGroup(d.roads.find(r => r.sharedCrossingId === crossing.id)?.group);
    if (
      !withinBridgeSkewLimit(
        bridgeSkewDegrees(crossing.normal, crossing.tangent),
        resolveBridgeSkewLimit(doc.context.historicalPeriod, d.transport, structure)
      )
    )
      throw new Error("fixed-input-invalid");
    doc.connections.bridges[bridgeId] = {
      id: bridgeId,
      roadPathId: roadId,
      riverAnchor: witnesses.get(String(id))!,
      from: { pathId: roadId, segmentId: "segment:1", t: 0 },
      to: { pathId: roadId, segmentId: "segment:1", t: 1 },
      structure,
      dryLandingMeters: 0.01,
      editPolicy: "fixed"
    };
    site.crossings.push({
      id,
      riverId: crossing.riverId,
      geometryVersion: crossing.geometryVersion,
      bridgeId,
      routeIds: [
        ...new Set(
          d.roads
            .filter(r => r.sharedCrossingId === id)
            .flatMap(r => [r.routeId, ...(r.sharedRouteIds ?? []), ...(r.sharedBranches?.map(b => b.routeId) ?? [])])
        )
      ].sort((a, b) => a - b),
      waterA: copy(crossing.waterA),
      waterB: copy(crossing.waterB),
      deckA: copy(crossing.deckA),
      deckB: copy(crossing.deckB),
      approachA: copy(crossing.approachA),
      approachB: copy(crossing.approachB)
    });
  }
  // Attach surveyed water before the shared bridge validator runs.
  doc.site = { ...site, fixedPaths: [] };
  for (const crossing of fixed?.crossings ?? []) {
    const crossingPath = `fmg-crossing:${crossing.id}`;
    for (const [i, road] of d.roads.entries())
      if (road.sharedCrossingId === crossing.id) {
        const pathId = `fmg-road:${road.routeId}:${i}`,
          path = doc.paths[pathId];
        if (path?.source.kind !== "curve") continue;
        const end = path.source.segments.at(-1)!,
          a = crossing.approachA,
          b = crossing.approachB,
          point = end.to;
        const distance = (p: readonly number[]) => Math.hypot(point[0] - p[0], point[1] - p[1]);
        if (Math.min(distance(a), distance(b)) > 1e-6) throw new Error("fixed-route-disconnected");
        doc = connectVectorAnchors(
          doc,
          {
            pathId: crossingPath,
            segmentId: distance(a) < distance(b) ? "segment:0" : "segment:2",
            t: distance(a) < distance(b) ? 0 : 1
          },
          { pathId, segmentId: end.id, t: 1 }
        );
        for (const [j] of (road.sharedBranches ?? []).entries()) {
          const branchId = `fmg-branch:${road.routeId}:${i}:${j}`,
            branch = doc.paths[branchId],
            far = distance(a) < distance(b) ? b : a;
          if (branch.source.kind !== "curve") throw new Error("fixed-route-disconnected");
          const access = branch.source.segments.flatMap(segment => {
            const dx = segment.to[0] - segment.from[0],
              dy = segment.to[1] - segment.from[1],
              t = ((far[0] - segment.from[0]) * dx + (far[1] - segment.from[1]) * dy) / (dx * dx + dy * dy);
            return t >= -1e-9 &&
              t <= 1 + 1e-9 &&
              Math.hypot(segment.from[0] + dx * t - far[0], segment.from[1] + dy * t - far[1]) < 1e-6
              ? [{ pathId: branchId, segmentId: segment.id, t: Math.max(0, Math.min(1, t)) }]
              : [];
          })[0];
          if (!access) throw new Error("fixed-route-disconnected");
          doc = connectVectorAnchors(
            doc,
            {
              pathId: crossingPath,
              segmentId: distance(a) < distance(b) ? "segment:2" : "segment:0",
              t: distance(a) < distance(b) ? 1 : 0
            },
            access
          );
        }
      }
  }
  const bounds = fixed?.requiredBounds ?? d.frame.requiredBounds;
  if (bounds)
    doc.frame.extentMeters = Math.max(
      doc.frame.extentMeters,
      2 * Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX), Math.abs(bounds.minY), Math.abs(bounds.maxY)) + 20
    );
  site.fixedPaths = Object.values(doc.paths).map(p => structuredClone(p));
  return seal(doc, site);
}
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
