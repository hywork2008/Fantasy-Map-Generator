import type { GenerationTimingObserver } from "@/city-editor/generators/generationTiming";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { reserveVectorBastions } from "@/city-editor/generators/vector/generation/bastions";
import { CASTLE_SITE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { castleLandformFootprint } from "@/city-editor/generators/vector/generation/castleLandform";
import { castleSiteToAvoid } from "@/city-editor/generators/vector/generation/castleSite";
import { freeLand } from "@/city-editor/generators/vector/generation/landBlocks";
import { joinedRoads, portClearOfEdges, roadEndpoints } from "@/city-editor/generators/vector/generation/roadPorts";
import { type RouteLink, skeletonRoutes } from "@/city-editor/generators/vector/generation/routes";
import { MINOR_STREET_WIDTH_RATIO } from "@/city-editor/generators/vector/generation/streetRuns";
import { clipVectorDomainToWall } from "@/city-editor/generators/vector/generation/suburbs";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { pathIntersections } from "@/city-editor/generators/vector/geometry/intersections";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { densify } from "@/city-editor/generators/vector/geometry/rings";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorHarborWater, vectorPortWater } from "@/city-editor/generators/vector/harbor";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { CastleBlockedError, type SkeletonCastle, type SkeletonEnclosure, type SkeletonTown } from "./run";

/** The land the town's roads may take. */
export interface SkeletonLand {
  free: VectorPolygon[];
  /** The town's land before the castle's hill is taken from it. */
  beforeHill: VectorPolygon[];
}
/** Where the roads must reach: the centre first, then the ends of the roads the site brings, and the targets of the
 * town's own. `bindings` and `portRoads` go with the ports by index. */
interface RoadPorts {
  ports: Point[];
  bindings: CurveAnchor[][];
  portRoads: (VectorPath | undefined)[];
  /** The ports a town cannot do without, first in the list. */
  required: number;
}
/** The town's land clear of its wall, bastions and castle hill. */
export function skeletonLand(town: SkeletonTown, enclosure: SkeletonEnclosure, castle: SkeletonCastle): SkeletonLand {
  const { settings, center } = town;
  // A bastioned wall's bastions are gun platforms: reserved before the streets, so no block or house stands there.
  if (settings.wall === "bastioned" && town.doc.paths["auto-wall"])
    reserveVectorBastions(town.doc, "auto-wall", enclosure.wallSides ?? 6);
  // The town's land ends at its wall; beyond it the town grows only along the approaches (gate-ribbon plan W1).
  const doc = clipVectorDomainToWall(town.doc, enclosure.wallTown);
  town.doc = doc;
  let free = freeLand(doc);
  const beforeHill = free;
  // The streets keep off a castle's hill (F0) and a fort's gate approach ground (design doc 1 §4.1.1).
  const castleLandform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  for (const keepOut of [
    ...(castleLandform?.kind === "castle-landform" ? [castleLandformFootprint(castleLandform, 4)] : []),
    ...(castle.approachKeepOut && doc.regions[CASTLE_SITE_ID] ? [castle.approachKeepOut] : [])
  ]) {
    try {
      const carved = regionBoolean(free, [keepOut], "difference");
      if (containsRegion(carved, center)) free = carved;
    } catch {
      // keep free as-is if boolean fails
    }
  }
  if (!containsRegion(free, center)) throw new Error("site-center-blocked");
  return { free, beforeHill };
}
function roadPorts(
  { doc, settings, center }: SkeletonTown,
  { extended }: SkeletonEnclosure,
  { free, beforeHill }: SkeletonLand
): RoadPorts {
  const ports: Point[] = [[...center]],
    bindings: CurveAnchor[][] = [[]],
    portRoads: (VectorPath | undefined)[] = [undefined];
  for (const road of Object.values(doc.paths).filter(
    p => p.role === "road" && !pathIsClosed(p) && !extended.has(p.id)
  )) {
    const endpoints = roadEndpoints(road).sort(
      (a, b) => distance(evaluateAnchor(road, a), center) - distance(evaluateAnchor(road, b), center)
    );
    const a = endpoints.find(a => containsRegion(free, evaluateAnchor(road, a)));
    if (a) {
      const port = portClearOfEdges(road, a, free, settings.roadWidthMeters / 2 + settings.clearanceMeters + 0.011);
      ports.push(evaluateAnchor(road, port));
      bindings.push([port]);
      portRoads.push(road);
    } else if (
      doc.regions[CASTLE_SITE_ID] &&
      endpoints.some(e => containsRegion(beforeHill, evaluateAnchor(road, e)))
    ) {
      // The castle's hill stands on the ground a gate's road comes in on: no street would reach that gate.
      const { outer, holes } = doc.regions[CASTLE_SITE_ID];
      throw new CastleBlockedError(castleSiteToAvoid(doc, settings, { outer, holes }));
    }
  }
  const required = ports.length;
  const bounds = doc.site!.domain[0].outer,
    radius =
      Math.min(
        Math.max(...bounds.map(p => Math.abs(p[0] - center[0]))),
        Math.max(...bounds.map(p => Math.abs(p[1] - center[1])))
      ) * 0.72;
  let hash = 2166136261;
  for (const c of settings.seed) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  for (let i = 0; i < settings.branches; i++) {
    const angle = (i / settings.branches + (hash >>> 0) / 2 ** 32) * 2 * Math.PI,
      p: Point = [center[0] + Math.cos(angle) * radius, center[1] + Math.sin(angle) * radius];
    if (containsRegion(free, p)) {
      ports.push(p);
      bindings.push([]);
    }
  }
  // A port's quays need a street down to the water (P5b): one to the bank nearest the centre, ended a few metres
  // inland. The rest of the town is reached by the lanes round its blocks.
  if (settings.port) {
    const portWater = quayWater(doc);
    const shore = portWater
      .flatMap(w => [w.outer, ...w.holes])
      .flatMap(r => densify([...r, r[0]], 4))
      .filter(p => containsRegion(doc.site!.domain, p))
      .sort((a, b) => distance(a, center) - distance(b, center));
    quay: for (const p of shore.slice(0, 40)) {
      const d = distance(p, center);
      if (d < 1) continue;
      for (const inland of [12, 20, 30, 45]) {
        const q: Point = [p[0] + ((center[0] - p[0]) / d) * inland, p[1] + ((center[1] - p[1]) / d) * inland];
        if (!containsRegion(free, q)) continue;
        ports.push(q);
        bindings.push([]);
        break quay;
      }
    }
  }
  return { ports, bindings, portRoads, required };
}
/** The water a port's quays may take: only one whose port toggle is on. */
export const quayWater = (doc: VectorCityDocument) => {
  const served = vectorPortWater(doc);
  return vectorHarborWater(doc)?.flatMap(b => (served(b.river) ? [b.polygon] : [])) ?? allVectorWater(doc);
};
/** Searches the ways from the ports to the centre over the town's land. */
function searchRoads(
  { doc, settings, diagnostics, timed }: SkeletonTown,
  { free }: SkeletonLand,
  { ports, portRoads, required }: RoadPorts,
  routingTimings?: GenerationTimingObserver
) {
  const links: RouteLink[] = Object.values(doc.connections.bridges).map(b => {
    const road = doc.paths[b.roadPathId],
      ends = roadEndpoints(road);
    return {
      from: evaluateAnchor(road, ends[0]),
      to: evaluateAnchor(road, ends[1]),
      cost: samplePath(road).at(-1)!.distance,
      pathId: road.id
    };
  });
  timed("road-free-land-and-ports");
  const route = skeletonRoutes(
    free,
    ports,
    links,
    settings.roadWidthMeters / 2 + settings.clearanceMeters + 0.011,
    routingTimings,
    required
  );
  timed("road-search");
  // A road whose end meets a road the search did reach (a fixed bridge's approach where FMG's road ends, on the edge
  // of the town's land) is joined to the town by that road, though no way of its own reaches its end.
  const joined = joinedRoads(
    portRoads.filter((r, i): r is VectorPath => !!r && !route.unreachable.includes(i)),
    Object.values(doc.paths).filter(p => p.role === "road")
  );
  route.unreachable = route.unreachable.filter(i => !(i < required && portRoads[i] && joined.has(portRoads[i]!.id)));
  if (route.unreachable.some(i => i < required)) {
    const castleSite = doc.regions[CASTLE_SITE_ID];
    throw castleSite
      ? new CastleBlockedError(castleSiteToAvoid(doc, settings, { outer: castleSite.outer, holes: castleSite.holes }))
      : new Error("fixed-port-unreachable");
  }
  for (const i of route.unreachable)
    diagnostics.push({ code: "branch-unreachable", entityId: `target:${i}`, severity: "warning" });
  return route;
}
/** Lays the ways found as roads, joined where they meet. */
export function layMainRoads(
  town: SkeletonTown,
  enclosure: SkeletonEnclosure,
  land: SkeletonLand,
  routingTimings?: GenerationTimingObserver
) {
  const { doc, settings } = town,
    targets = roadPorts(town, enclosure, land),
    { bindings } = targets,
    route = searchRoads(town, land, targets, routingTimings);
  while (bindings.length < route.points.length) bindings.push([]);
  let number = 0;
  for (const edge of route.edges) {
    if (edge.pathId) {
      const ends = roadEndpoints(doc.paths[edge.pathId]);
      for (const end of ends) {
        const p = evaluateAnchor(doc.paths[end.pathId], end),
          i = route.points.findIndex(q => distance(p, q) < 1e-6);
        if (i >= 0) bindings[i].push(end);
      }
      continue;
    }
    const from = route.points[edge.a],
      to = route.points[edge.b];
    if (distance(from, to) < 1e-6) continue;
    // Side streets are narrower than the main streets that run from the gates to the centre.
    const half = (settings.roadWidthMeters * (edge.minor ? MINOR_STREET_WIDTH_RATIO : 1)) / 2;
    let id = `auto-road:${number++}`;
    while (Object.hasOwn(doc.paths, id)) id = `auto-road:${number++}`;
    doc.paths[id] = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource([from, to], "polyline", false),
      width: { leftMeters: half, rightMeters: half, stations: [] }
    };
    bindings[edge.a].push({ pathId: id, segmentId: "segment:0", t: 0 });
    bindings[edge.b].push({ pathId: id, segmentId: "segment:0", t: 1 });
  }
  for (let i = 0; i < bindings.length; i++) {
    const all = bindings.flatMap((b, j) => (distance(route.points[i], route.points[j]) < 1e-6 ? b : []));
    joinVectorGenerationAnchors(doc, all);
  }
  town.timed("road-materialization");
}
/** Joins the roads where they cross on the town's land. */
export function joinCrossingRoads({ doc, timed }: SkeletonTown, free: VectorPolygon[]) {
  const roads = Object.values(doc.paths).filter(p => p.role === "road");
  for (let i = 0; i < roads.length; i++)
    for (let j = i + 1; j < roads.length; j++)
      for (const hit of pathIntersections(roads[i], roads[j]))
        if (containsRegion(free, evaluateAnchor(roads[i], hit.a))) joinVectorGenerationAnchors(doc, [hit.a, hit.b]);
  rebuildRoadGraph(doc);
  timed("connections-and-validation/road-joins");
}
