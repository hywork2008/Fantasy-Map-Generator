import {
  bridgeSkewDegrees,
  bridgeSkewTierForPeriod,
  bridgeStructureForRouteGroup,
  resolveBridgeSkewLimit,
  withinBridgeSkewLimit
} from "../../../../utils/bridgeSkewPolicy";
import { FIXED_SITE_CROSSING_BUDGETS, validFixedBurgCrossings } from "../../../../utils/fixedBurgCrossings";
import type { BurgSiteDescriptor } from "../../../types/contracts/burgSiteDescriptor";
import type { Point } from "../../../types/primitives";
import type { VectorCityDocument, VectorPath } from "../../../types/vector/document";
import type { VectorPolygon, VectorSite } from "../../../types/vector/generation";
import { closeCorridor } from "../../generation/skeleton/vector";
import { azimuthToVec, nearestOnPolyline, segmentsIntersect } from "../../geom";
import { makeRng } from "../../prng";
import { gentleRiverCourse } from "../../site/synthSite";
import { createVectorDocument } from "../document";
import { connectVectorAnchors, rebuildRoadGraph } from "../editing/network";
import { curveSource } from "../editing/paths";
import { containsRegion, regionBoolean } from "../geometry/regions";
import { samplePath, simplifyFreehand } from "../geometry/sampling";
import { pathSurface } from "../geometry/surfaces";
import { allVectorWater } from "../geometry/water";
import { fmgRelief } from "../relief";
import { assertVectorDocument } from "../validation/document";
import { smoothCourse } from "./curvedRivers";
import { descriptorRiverCrossing, roadFromFerryLanding, roadToFerryLanding } from "./ferries";

const copy = (p: readonly number[]): Point => [p[0], p[1]];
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
const importedPath = (id: string, role: VectorPath["role"], points: Point[], width: number): VectorPath => ({
  id,
  role,
  revision: 0,
  origin: "imported",
  editPolicy: "fixed",
  source: curveSource(points, "polyline", false),
  width: { leftMeters: width / 2, rightMeters: width / 2, stations: [] }
});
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
      segmentId = `witness:${crossing.geometryVersion}`,
      controls = crossing.witness.controls;
    const existing = doc.paths[id];
    const source =
      crossing.witness.kind === "cubic"
        ? {
            kind: "curve" as const,
            closed: false,
            segments: [
              {
                id: segmentId,
                kind: "cubic" as const,
                from: copy(controls[0]),
                control1: copy(controls[1]),
                control2: copy(controls[2]),
                to: copy(controls[3])
              }
            ]
          }
        : {
            kind: "curve" as const,
            closed: false,
            segments: [{ id: segmentId, kind: "line" as const, from: copy(controls[0]), to: copy(controls[1]) }]
          };
    const river = d.rivers.find(r => r.riverId === crossing.riverId);
    if (!river) throw new Error("fixed-input-invalid");
    const width = river.widthMeters;
    if (existing && JSON.stringify(existing.source) !== JSON.stringify(source))
      throw new Error("fixed-witness-conflict");
    doc.paths[id] = {
      id,
      role: "river",
      revision: 0,
      origin: "imported",
      editPolicy: "fixed",
      source,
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
        const trimmed = trimToWindow(
            river.segments[i].points,
            river.segments[i].widthsMeters,
            doc.frame.extentMeters / 2
          ),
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
        // eased until its banks stay apart (an unsurveyed river only; surveyed banks are kept as given).
        if (!surveyed?.rings.length)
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
    if (!site.water.some(w => !w.riverPathId)) throw new Error("coastal-coverage-missing");
  }
  for (const [i, road] of d.roads.entries())
    if (road.group !== "searoutes") {
      const id = `fmg-road:${road.routeId}:${i}`;
      doc.paths[id] = importedPath(id, "road", road.path.map(copy), fixed?.roadWidthMeters ?? 5);
      for (const [j, branch] of (road.sharedBranches ?? []).entries()) {
        const branchId = `fmg-branch:${road.routeId}:${i}:${j}`;
        doc.paths[branchId] = importedPath(branchId, "road", branch.path.map(copy), fixed?.roadWidthMeters ?? 5);
      }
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
      doc.paths[id] = importedPath(id, "road", cut, path.width.leftMeters + path.width.rightMeters);
      // The road goes on beyond the river from where the ferry lands on the far bank (P9g-3), as the mesh editor
      // draws its river connection's far road.
      const far = roadFromFerryLanding(road.path.map(copy), path.width.leftMeters, wet, site.center);
      if (far)
        doc.paths[`${id}:far`] = importedPath(`${id}:far`, "road", far, path.width.leftMeters + path.width.rightMeters);
    }
  }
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
    const structure = bridgeStructureForRouteGroup(d.roads.find(r => r.sharedCrossingId === crossing.id)?.group);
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
    if (!river || keepClear.every(ring => riverClears(points, ring, RIVER_WIDTH / 2 + 12))) {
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
