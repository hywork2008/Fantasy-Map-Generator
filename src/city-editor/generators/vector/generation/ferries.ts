import { planFerryCrossing } from "@/city-editor/generators/ferryLanding";
import { pointInPolygon, segmentsIntersect } from "@/city-editor/generators/geom";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { validateVectorFerries } from "@/city-editor/generators/vector/ferry";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorFerry } from "@/city-editor/types/vector/ferry";
import { historicalPeriodIndex } from "@/types/historicalPeriod";
import { planRiverCrossing, RIVER_CARGO_VESSEL } from "@/utils/riverCrossing";
import { DEPTH_PER_WIDTH } from "./riverDefence";

/** A road end this near a river's water is a landing on its bank. */
const LANDING_REACH_METERS = 3;

/** River bridges are of timber in the early Middle Ages, of stone in every other period; in Japan of timber until the
 * nineteenth century, but for a few (the arches of Nagasaki, from 1634). */
export const riverBridgeStructure = (doc: Pick<VectorCityDocument, "context">): "stone" | "timber" => {
  const { historicalPeriod: period, requestedSettings } = doc.context;
  if (period === "earlyMedieval") return "timber";
  return plotRegionOf(requestedSettings?.plotFabric) === "japan" &&
    period &&
    historicalPeriodIndex(period) < historicalPeriodIndex("steamEra")
    ? "timber"
    : "stone";
};

/** The crossing an FMG river's period allows (bridge or ferry): FMG's own plan where the world gives one. */
export function descriptorRiverCrossing(d: BurgSiteDescriptor, source: BurgSiteDescriptor["rivers"][number]) {
  if (source.crossing) return source.crossing;
  const widthMeters = source.widthMeters ?? 0,
    plan = (depthMeters: number | null | undefined) =>
      planRiverCrossing({
        widthMeters,
        depthMeters,
        period: d.historicalPeriod,
        transport: d.transport,
        vessel: source.navigationVessel ?? RIVER_CARGO_VESSEL
      }),
    surveyed = plan(source.depthMeters);
  // Piers are refused in water of unknown depth: a river of no survey is taken as deep as the town's defences take it.
  return surveyed.reason === "unknownDepth" ? plan(widthMeters * DEPTH_PER_WIDTH) : surveyed;
}

/**
 * An FMG town's descriptor with a ferry on each river FMG's road crosses where FMG certified no bridge for the town: the
 * river is a little wider there than the period spans, or no square site is near. Its road would end at the bank.
 */
export function ferriesWhereUnbridged(d: BurgSiteDescriptor): BurgSiteDescriptor {
  const roads = d.roads.filter(r => r.group !== "searoutes").map(r => r.path),
    crossed = (line: readonly (readonly [number, number])[]) =>
      roads.some(path =>
        path
          .slice(1)
          .some((b, i) =>
            line
              .slice(1)
              .some((q, k) =>
                segmentsIntersect([path[i][0], path[i][1]], [b[0], b[1]], [line[k][0], line[k][1]], [q[0], q[1]])
              )
          )
      );
  return {
    ...d,
    rivers: d.rivers.map(r =>
      (r.crossing?.kind === "fixedBridge" || r.crossing?.kind === "movableBridge") &&
      !d.fixedCrossings?.crossings.some(c => c.riverId === r.riverId) &&
      r.segments.some(s => crossed(s.points))
        ? { ...r, crossing: { ...r.crossing, kind: "ferry" as const } }
        : r
    )
  };
}

/** The FMG river a site's river path was drawn from, and the crossing its period allows. */
export function vectorRiverCrossing(doc: VectorCityDocument, river: VectorPath) {
  const d = doc.site?.descriptor,
    riverId = Number(river.id.split(":")[1]),
    source = river.id.startsWith("fmg-river:") ? d?.rivers.find(r => r.riverId === riverId) : undefined;
  if (!d || !source) return;
  return { source, plan: descriptorRiverCrossing(d, source) };
}

/**
 * A road FMG runs over a ferry river ends on the town bank, as the mesh editor clips it (`ferryConnection`): its
 * course from the town is kept up to the water, less its half width so the road stays dry. Undefined keeps the road.
 */
export function roadToFerryLanding(
  points: Point[],
  halfWidth: number,
  wet: (p: Point) => boolean,
  town: Point
): Point[] | undefined {
  // The course is walked from its end nearer the town.
  const far = (p: Point) => Math.hypot(p[0] - town[0], p[1] - town[1]);
  if (points.length >= 2 && far(points.at(-1)!) < far(points[0]))
    return roadToFerryLanding([...points].reverse(), halfWidth, wet, town)?.reverse();
  if (points.length < 2 || wet(points[0])) return;
  const kept: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]),
      steps = Math.max(1, Math.ceil(length));
    for (let s = 1; s <= steps; s++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps];
      if (!wet(p)) continue;
      let lo: Point = [a[0] + ((b[0] - a[0]) * (s - 1)) / steps, a[1] + ((b[1] - a[1]) * (s - 1)) / steps],
        hi = p;
      for (let k = 0; k < 16; k++) {
        const mid: Point = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
        if (wet(mid)) hi = mid;
        else lo = mid;
      }
      // Back off until the road's end, a disc of its half width, stands clear of the water however the road meets it.
      const clear = (p: Point) =>
          Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8).every(
            t => !wet([p[0] + Math.cos(t) * (halfWidth + 0.5), p[1] + Math.sin(t) * (halfWidth + 0.5)])
          ),
        at = (d: number): Point => [lo[0] - ((b[0] - a[0]) / length) * d, lo[1] - ((b[1] - a[1]) / length) * d];
      let back = halfWidth + 0.5;
      while (!clear(at(back)) && back < 20 * (halfWidth + 1)) back += 0.5;
      const end = at(back);
      // Drop course points the backed-off end passed.
      while (kept.length > 1) {
        const q = kept.at(-1)!;
        if ((end[0] - q[0]) * (b[0] - a[0]) + (end[1] - q[1]) * (b[1] - a[1]) > 0) break;
        kept.pop();
      }
      return Math.hypot(end[0] - kept.at(-1)![0], end[1] - kept.at(-1)![1]) > 1
        ? [...kept, end]
        : kept.length > 1
          ? kept
          : undefined;
    }
    kept.push(b);
  }
  return;
}

/**
 * The far-bank part of a road FMG runs over a ferry river (P9g-3): its course beyond the water, from where it leaves
 * the river on the far bank (backed off by its half width, so it starts dry) to its far end. Undefined when the course
 * never comes out of the water on the far side.
 */
export function roadFromFerryLanding(
  points: Point[],
  halfWidth: number,
  wet: (p: Point) => boolean,
  town: Point
): Point[] | undefined {
  const far = (p: Point) => Math.hypot(p[0] - town[0], p[1] - town[1]);
  // Walked from the far end toward the town, the far part is what a ferry landing cut keeps.
  const course = points.length >= 2 && far(points[0]) < far(points.at(-1)!) ? [...points].reverse() : points;
  if (!course.some(wet)) return;
  const kept = roadToFerryLanding(course, halfWidth, wet, course[0]);
  return kept && kept.length >= 2 ? [...kept].reverse() : undefined;
}

/** The dry edge of the bank straight ahead of a road's end, where its ferry lands; the end itself if none is near. */
function bankAhead(end: Point, ahead: Point, wet: (p: Point) => boolean, reach: number): Point {
  let lo = end,
    hi: Point | undefined;
  for (let d = 0.5; d <= reach && !hi; d += 0.5) {
    const p: Point = [end[0] + ahead[0] * d, end[1] + ahead[1] * d];
    if (wet(p)) hi = p;
    else lo = p;
  }
  if (!hi) return end;
  for (let k = 0; k < 16; k++) {
    const mid: Point = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
    if (wet(mid)) hi = mid;
    else lo = mid;
  }
  return lo;
}

/** A river roads cross by ferry: FMG gives it a ferry, as no bridge of the period spans it. */
export const isFerryRiver = (doc: VectorCityDocument, river: VectorPath) =>
  vectorRiverCrossing(doc, river)?.plan.kind === "ferry";

/**
 * Ferries where the site's roads end on the bank of a ferry river (P5b-4): each crossing heads square across from
 * the road's end and drifts downstream in the mesh editor's figure of eight (`planFerryCrossing`).
 */
export function raiseVectorFerries(doc: VectorCityDocument): { document: VectorCityDocument; failures: string[] } {
  const site = doc.site;
  if (!site) return { document: doc, failures: [] };
  const water = allVectorWater(doc),
    // As the mesh editor's test: outside the surveyed site counts as water, so a crossing wider than the frame
    // ends at its edge.
    wet = (p: Point) => containsRegion(water, p) || !containsRegion(site.domain, p),
    ferries: Record<string, VectorFerry> = {},
    failures: string[] = [];
  for (const river of Object.values(doc.paths).filter(p => p.role === "river")) {
    const crossing = vectorRiverCrossing(doc, river);
    if (crossing?.plan.kind !== "ferry") continue;
    const channel = (site.water.find(w => w.riverPathId === river.id)?.polygons ?? [pathSurface(river)]).map(
        p => p.outer
      ),
      course = samplePath(river).map(s => s.point);
    if (course.length < 2) continue;
    for (const road of Object.values(doc.paths).filter(p => p.role === "road" && !p.id.endsWith(":far"))) {
      const points = samplePath(road).map(s => s.point),
        half = Math.max(road.width.leftMeters, road.width.rightMeters);
      for (const [end, inner] of [
        [points[0], points[1]],
        [points.at(-1)!, points.at(-2)!]
      ] as [Point, Point][]) {
        const reach = Math.min(
          ...channel.flatMap(r => r.map((a, i) => pointSegmentDistance(end, a, r[(i + 1) % r.length])))
        );
        if (!(reach <= half + LANDING_REACH_METERS) || channel.some(r => pointInPolygon(end, r))) continue;
        // Downstream along the river's course where the road meets it.
        let k = 0;
        for (let i = 0; i + 1 < course.length; i++)
          if (pointSegmentDistance(end, course[i], course[i + 1]) < pointSegmentDistance(end, course[k], course[k + 1]))
            k = i;
        const a = course[k],
          b = course[k + 1],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 1e-6) continue;
        const flow: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
          heading = Math.hypot(end[0] - inner[0], end[1] - inner[1]) || 1,
          ahead: Point = [(end[0] - inner[0]) / heading, (end[1] - inner[1]) / heading],
          width = crossing.plan.widthMeters,
          landing = bankAhead(end, ahead, wet, half + LANDING_REACH_METERS + 2),
          far: Point = [landing[0] + ahead[0] * width, landing[1] + ahead[1] * width],
          plan = planFerryCrossing({
            landing,
            far,
            flow,
            wet,
            crossingWidthMeters: width,
            currentMetersPerSecond: crossing.source.hydrology?.surfaceVelocity,
            extentMeters: doc.frame.extentMeters
          }),
          id = `ferry:${Object.keys(ferries).length}`,
          // A far landing beyond the site (or still in the water there) is not drawn, as one beyond the mesh frame.
          ferry: VectorFerry = {
            id,
            riverPathId: river.id,
            roadPathId: road.id,
            ...plan,
            farInFrame: plan.farInFrame && !wet(plan.farLanding)
          };
        const trial = {
          ...doc,
          environment: { features: {}, hidden: [], ...doc.environment, ferries: { [id]: ferry } }
        };
        if (validateVectorFerries(trial).length) failures.push(road.id);
        else ferries[id] = ferry;
      }
    }
  }
  if (!Object.keys(ferries).length) return { document: doc, failures };
  const next: VectorCityDocument = {
    ...doc,
    paths: { ...doc.paths },
    environment: { features: {}, hidden: [], ...doc.environment, ferries }
  };
  // The far road leaves from the ferry's far landing (P9g-3), as the mesh editor's far road begins there: a short
  // way from the landing up the bank to where the road comes out of the water, kept dry.
  for (const f of Object.values(ferries)) {
    const far = next.paths[`${f.roadPathId}:far`];
    if (!far || !f.farInFrame) continue;
    const start = samplePath(far)[0].point,
      gap = Math.hypot(start[0] - f.farLanding[0], start[1] - f.farLanding[1]);
    if (gap < 4) continue;
    // From just up the bank from the landing, so the track stays dry.
    const up = FAR_LANDING_HALF_METERS + 0.5,
      from: Point = [
        f.farLanding[0] + ((start[0] - f.farLanding[0]) / gap) * up,
        f.farLanding[1] + ((start[1] - f.farLanding[1]) / gap) * up
      ],
      id = `${f.id}:far-landing`,
      way: VectorPath = {
        id,
        role: "road",
        revision: 0,
        origin: "automatic",
        editPolicy: "editable",
        source: curveSource([from, start], "polyline", false),
        width: { leftMeters: FAR_LANDING_HALF_METERS, rightMeters: FAR_LANDING_HALF_METERS, stations: [] }
      };
    if (regionBoolean([pathSurface(way)], water, "intersection").reduce((n, r) => n + regionArea(r), 0) > 1) continue;
    next.paths[id] = way;
    joinVectorGenerationAnchors(next, [{ pathId: id, segmentId: "segment:0", t: 1 }, nearestRoadAnchor(far, start)]);
  }
  rebuildRoadGraph(next);
  return { document: next, failures };
}

/** The way from a ferry's far landing to the far road: a cart track. */
const FAR_LANDING_HALF_METERS = 1.5;
