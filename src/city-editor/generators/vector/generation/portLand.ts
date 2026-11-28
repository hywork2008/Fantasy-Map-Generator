import type { Point } from "../../../types/primitives";
import type { VectorCityDocument } from "../../../types/vector/document";
import type { VectorPolygon } from "../../../types/vector/generation";
import { pointInPolygon, polygonArea, segmentsIntersect } from "../../geom";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "../editing/network";
import { curveSource } from "../editing/paths";
import { featureReservations } from "../environmentState";
import { pathIsClosed } from "../geometry/curves";
import { nearestRoadAnchor } from "../geometry/network";
import { containsRegion, regionArea, regionBoolean, regionsOverlap } from "../geometry/regions";
import { samplePath } from "../geometry/sampling";
import { pathSurface, simpleContour } from "../geometry/surfaces";
import { vectorHarborWater, vectorPortWater } from "../harbor";
import { townWallPaths } from "../townWalls";
import { openTownRing, wallBerm } from "./suburbs";

/** A port water this far from the town's centre is not its harbour's. */
const PORT_REACH_METERS = 900;
/** The quayside land along the shore: its length and its depth inland (a harbour shore's land is 40 m deep). */
const QUAYSIDE = { halfAlong: 70, depth: 48 } as const;
/** Half the width of the land either side of the harbour road. */
const HARBOR_LANE_HALF_METERS = 14;
/** A road this close to the quayside's back already serves it. */
const HARBOR_ROAD_MIN_METERS = 20;
/** The harbour road's half width: a branch road's. */
const HARBOR_ROAD_HALF_METERS = 2.5;
/** A walled town's port land keeps off its wall by a glacis; an open town's by a seam (P9e-1). */
const WALL_GLACIS_METERS = 25;
const OPEN_SEAM_METERS = 2;

const ring = (outer: Point[]): VectorPolygon => ({
  outer: polygonArea(outer) < 0 ? [...outer].reverse() : outer,
  holes: []
});

/**
 * The port quarter of an FMG port whose water lies beyond the town's land (feature parity P9g-1). FMG places a port
 * town a few hundred metres from its shore and reaches the water by an access way (`riverPlacement.accessMeters`);
 * the mesh editor's harbour wards stand on the cells along that shore. A meshless town's land is sized for its people
 * (pre-acceptance U3), so it can stop short of the water and its harbour finds no shore. For each port water with no
 * shore of the town's own within its reach, the site takes quayside land on the nearest shore (140 m along it, 48 m
 * inland) and a strip along a harbour road from the nearest road outside the town to it, apart from the town's land
 * as its roadside strips are. Returns the reach the harbour's shores may lie within; the document is unchanged when
 * there is nothing to add.
 */
export function raiseVectorPortLand(doc: VectorCityDocument): { document: VectorCityDocument; reachMeters?: number } {
  const site = doc.site,
    bodies = site && vectorHarborWater(doc);
  if (!site || !bodies?.length) return { document: doc };
  const served = vectorPortWater(doc),
    water = bodies.map(b => b.polygon),
    land = regionBoolean(site.domain, water, "difference"),
    onLand = (p: Point) => containsRegion(land, p),
    hub = site.center,
    wall = townWallPaths(doc).find(p => pathIsClosed(p) && !p.id.includes("inner")),
    town = wall ? samplePath(wall).map(s => s.point) : openTownRing(doc),
    walls = Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(p => samplePath(p).map(s => s.point)),
    reach = Math.max(
      ...walls.flatMap(w => w.map(p => Math.hypot(p[0] - hub[0], p[1] - hub[1]))),
      site.descriptor?.frame.cityRadiusMeters ?? 0
    );
  if (!town) return { document: doc };
  const next = structuredClone(doc),
    strips: VectorPolygon[] = [];
  let farthest = 0;
  bodies.forEach(({ polygon, river }, k) => {
    if (!served(river)) return;
    const outline = polygon.outer,
      edges = outline.map((a, i) => [a, outline[(i + 1) % outline.length]] as const);
    // A shore of the town's own within its reach: the harbour finds it already.
    const own = edges.some(([a, b]) => {
      const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1 || Math.hypot(mid[0] - hub[0], mid[1] - hub[1]) > reach) return false;
      const n: Point = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      return [1, -1].some(s => onLand([mid[0] + n[0] * 2 * s, mid[1] + n[1] * 2 * s]));
    });
    if (own) return;
    // The nearest point of the shore.
    let shore: Point | undefined,
      best = Infinity;
    for (const [a, b] of edges) {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        l2 = dx * dx + dy * dy || 1,
        t = Math.max(0, Math.min(1, ((hub[0] - a[0]) * dx + (hub[1] - a[1]) * dy) / l2)),
        p: Point = [a[0] + dx * t, a[1] + dy * t],
        d = Math.hypot(p[0] - hub[0], p[1] - hub[1]);
      if (d < best) {
        best = d;
        shore = p;
      }
    }
    if (!shore || best > PORT_REACH_METERS || best < 1) return;
    const u: Point = [(hub[0] - shore[0]) / best, (hub[1] - shore[1]) / best],
      t: Point = [-u[1], u[0]],
      at = (along: number, inland: number): Point => [
        shore![0] + t[0] * along + u[0] * inland,
        shore![1] + t[1] * along + u[1] * inland
      ],
      quayside = ring([
        at(-QUAYSIDE.halfAlong, -2),
        at(QUAYSIDE.halfAlong, -2),
        at(QUAYSIDE.halfAlong, QUAYSIDE.depth),
        at(-QUAYSIDE.halfAlong, QUAYSIDE.depth)
      ]),
      // The road ends behind the quays, a street their cart paths reach.
      end = at(0, QUAYSIDE.depth);
    // The harbour road: from the nearest point of a road to the quayside (a walled town's from outside its wall),
    // crossing no wall. An open town's street may lead it straight out of the town.
    const outside = (p: Point) => !wall || !pointInPolygon(p, town),
      start = Object.values(next.paths)
        .filter(p => p.role === "road")
        .flatMap(p => densified(samplePath(p).map(s => s.point)).map(point => ({ path: p, point })))
        .filter(s => outside(s.point) && !containsRegion(water, s.point))
        .map(s => ({ ...s, d: Math.hypot(s.point[0] - end[0], s.point[1] - end[1]) }))
        .sort((a, b) => a.d - b.d)[0];
    if (!start) return;
    // A road already reaches the quayside: the land alone.
    if (start.d < HARBOR_ROAD_MIN_METERS) {
      strips.push(quayside);
      farthest = Math.max(farthest, best + QUAYSIDE.halfAlong);
      return;
    }
    const crosses = walls.some(line => line.slice(1).some((b, i) => segmentsIntersect(start.point, end, line[i], b)));
    if (crosses) return;
    const id = `harbor-road:${k}`,
      road = {
        id,
        role: "road" as const,
        revision: 0,
        origin: "automatic" as const,
        editPolicy: "editable" as const,
        source: curveSource([start.point, end], "polyline", false),
        width: { leftMeters: HARBOR_ROAD_HALF_METERS, rightMeters: HARBOR_ROAD_HALF_METERS, stations: [] }
      };
    const surface = pathSurface(road);
    // The road keeps off the water but where it meets the quay, and off reserved ground.
    if (regionsOverlap([surface], featureReservations(next), 1e-3)) return;
    if (
      regionBoolean([surface], water, "intersection").reduce((n, r) => n + regionArea(r), 0) >
      HARBOR_ROAD_HALF_METERS * 2 * 2
    )
      return;
    const l = Math.hypot(end[0] - start.point[0], end[1] - start.point[1]),
      v: Point = [(end[1] - start.point[1]) / l, -(end[0] - start.point[0]) / l],
      lane = ring([
        [start.point[0] + v[0] * HARBOR_LANE_HALF_METERS, start.point[1] + v[1] * HARBOR_LANE_HALF_METERS],
        [end[0] + v[0] * HARBOR_LANE_HALF_METERS, end[1] + v[1] * HARBOR_LANE_HALF_METERS],
        [end[0] - v[0] * HARBOR_LANE_HALF_METERS, end[1] - v[1] * HARBOR_LANE_HALF_METERS],
        [start.point[0] - v[0] * HARBOR_LANE_HALF_METERS, start.point[1] - v[1] * HARBOR_LANE_HALF_METERS]
      ]);
    next.paths[id] = road;
    joinVectorGenerationAnchors(next, [
      nearestRoadAnchor(start.path, start.point),
      { pathId: id, segmentId: "segment:0", t: 0 }
    ]);
    strips.push(quayside, lane);
    farthest = Math.max(farthest, best + QUAYSIDE.halfAlong);
  });
  if (!strips.length) return { document: doc };
  const own = site.edge ?? site.domain,
    keepOff = wall
      ? [{ outer: town, holes: [] }, ...wallBerm(town, WALL_GLACIS_METERS)]
      : own.flatMap(r => [r, ...wallBerm(r.outer, OPEN_SEAM_METERS)]),
    added = regionBoolean(
      regionBoolean(strips, [], "union"),
      [...water, ...featureReservations(next), ...keepOff],
      "difference"
    ).filter(r => regionArea(r) > 200);
  if (!added.length) return { document: doc };
  const domain = regionBoolean(site.domain, added, "union");
  if (!domain.every(p => simpleContour(p.outer, true) && p.holes.every(h => simpleContour(h, true))))
    return { document: doc };
  rebuildRoadGraph(next);
  next.site = { ...site, domain, ...(wall ? {} : { edge: own }) };
  return { document: next, reachMeters: farthest };
}

/** A line's points every 5 m along it. */
function densified(line: Point[]): Point[] {
  return line
    .slice(1)
    .flatMap((b, i): Point[] => {
      const a = line[i],
        n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
      return Array.from(
        { length: n },
        (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
      );
    })
    .concat(line.slice(-1));
}
