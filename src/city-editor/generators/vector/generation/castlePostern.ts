/** The postern of a castle on the town wall: its own way out to the country
 * (docs/plan/ce-meshless-walled-city-medieval-fixes.md §3.5). */

import { pointInPolygon, segmentsIntersect } from "@/city-editor/generators/geom";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { pathIntersections } from "@/city-editor/generators/vector/geometry/intersections";
import { distance, nearestRoadAnchor, unit } from "@/city-editor/generators/vector/geometry/network";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { densify, distanceToSegment, ringDistance } from "@/city-editor/generators/vector/geometry/rings";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { CASTLE_FEATURE_ID, CASTLE_POSTERN_ID } from "./castleIds";
import { addTownDitch, bridgeTownMoat, isTownDitch } from "./townMoat";
import { isTownMoatId, TOWN_MOAT_ID } from "./townMoatIds";
import { TOWN_WALL_ID } from "./townWallOutlines";
import { gateWall } from "./wallCrossings";

/** A footway: a rider leading a horse, not a cart. */
const POSTERN_WIDTH_METERS = 1.6;
/** How far the way starts inside the wall, and how far it runs straight out before it turns, past any town moat. */
const INSIDE_METERS = 3;
const OUT_METERS = 28;
/** A postern keeps this far from the castle's corners, where its towers stand, and from the town wall's junctions. */
const CORNER_METERS = 12;
/** The farthest road it is led to, and how many ways that look clear are built before the castle goes without. */
const ROAD_REACH_METERS = 450;
const BUILT_WAYS = 6;

/**
 * Opens a postern on the field side of a castle standing on the town wall, with a footway to the nearest road outside:
 * the garrison is relieved and supplied without passing the townspeople's streets. Returns the document unchanged for
 * any other castle, and undefined where no place on the wall reaches a road.
 */
export function raiseCastlePostern(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings
): VectorCityDocument | undefined {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID],
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`],
    wall = doc.paths[TOWN_WALL_ID];
  if (!feature || !curtain || !wall || pathIsClosed(curtain) || settings.wall === "bastioned") return doc;
  const site = feature.boundary.outer,
    line = samplePath(wall).map(s => s.point),
    closed = pathIsClosed(wall),
    ring = closed && distance(line[0], line.at(-1)!) < 1e-6 ? line.slice(0, -1) : line,
    middle: Point = [
      site.reduce((n, p) => n + p[0], 0) / site.length,
      site.reduce((n, p) => n + p[1], 0) / site.length
    ],
    junctions = [samplePath(curtain)[0].point, samplePath(curtain).at(-1)!.point],
    works = feature.pieces.filter(p => p.role === "structure").map(p => p.polygon),
    halfWall = Math.max(wall.width.leftMeters, wall.width.rightMeters),
    inTown = (p: Point) => pointInPolygon(p, ring);
  // Places on the wall's straight runs round the castle, the middle of each run first.
  const places = (closed ? [...ring, ring[0]] : ring)
    .slice(1)
    .flatMap((b, i) => {
      const a = ring[i],
        length = distance(a, b);
      if (length < 2 * CORNER_METERS) return [];
      const u = unit([b[0] - a[0], b[1] - a[1]]);
      return Array.from({ length: Math.floor((length - 2 * CORNER_METERS) / 2) + 1 }, (_, k) => {
        const s = CORNER_METERS + k * 2,
          at: Point = [a[0] + u[0] * s, a[1] + u[1] * s];
        let out: Point = [-u[1], u[0]];
        if (out[0] * (at[0] - middle[0]) + out[1] * (at[1] - middle[1]) < 0) out = [-out[0], -out[1]];
        return { at, out, off: Math.abs(s - length / 2) };
      });
    })
    .filter(
      ({ at }) =>
        pointInPolygon(at, site) &&
        ringDistance(at, site) < halfWall + CORNER_METERS &&
        junctions.every(j => distance(j, at) > CORNER_METERS)
    )
    .sort((p, q) => p.off - q.off);
  if (!places.length) return undefined;
  const roads = Object.values(doc.paths).filter(p => p.role === "road" && !p.id.startsWith(`${CASTLE_FEATURE_ID}:`)),
    lines = roads.map(road =>
      densify(
        samplePath(road).map(s => s.point),
        8
      )
    ),
    // Its own castle and the town moat apart, nothing may stand in the way.
    blocked: VectorPolygon[] = [
      ...allVectorWater({
        ...doc,
        paths: Object.fromEntries(
          Object.entries(doc.paths).filter(([id]) => !isTownMoatId(id) && !feature.pathIds.includes(id))
        )
      }),
      ...featureReservations({
        ...doc,
        environment: {
          ...doc.environment!,
          features: Object.fromEntries(
            Object.entries(doc.environment!.features).filter(([id]) => id !== CASTLE_FEATURE_ID)
          )
        }
      }),
      ...Object.values(doc.regions).filter(r => r.kind === "reservation"),
      ...vectorOccupiedSites(doc, "reserved")
    ];
  const outsideRoads = roads.flatMap((road, i) =>
    lines[i].filter(p => !inTown(p) && ringDistance(p, ring) > 2 * halfWall + 8).map(p => ({ road, p }))
  );
  let built = 0;
  for (const { at, out } of places) {
    const step = (d: number): Point => [at[0] + out[0] * d, at[1] + out[1] * d],
      inside = step(-halfWall - INSIDE_METERS),
      turn = step(OUT_METERS);
    if (inTown(turn)) continue;
    const near = outsideRoads
      .map(t => ({ ...t, d: distance(t.p, turn) }))
      .filter(t => t.d < ROAD_REACH_METERS)
      .sort((p, q) => p.d - q.d)
      // One place in five along a road is enough to find a clear way to it.
      .filter((_, i) => i % 5 === 0)
      .slice(0, 30);
    const ending = near.find(({ road, p, d }) => {
      const way = densify([turn, p], 4);
      return (
        d > 4 &&
        way.every(q => !inTown(q) && ringDistance(q, ring) > halfWall + 4) &&
        // It ends at the first road it meets.
        !lines.some((l, i) =>
          l.slice(1).some((b, k) => {
            if (roads[i].id === road.id && distanceToSegment(p, l[k], b) < 1) return false;
            return segmentsIntersect(turn, p, l[k], b);
          })
        )
      );
    });
    if (!ending) continue;
    const joint = nearestRoadAnchor(ending.road, ending.p),
      path: VectorPath = {
        id: CASTLE_POSTERN_ID,
        revision: 0,
        role: "road",
        origin: "automatic",
        editPolicy: "editable",
        source: curveSource([inside, turn, evaluateAnchor(ending.road, joint)], "polyline", false),
        width: { leftMeters: POSTERN_WIDTH_METERS / 2, rightMeters: POSTERN_WIDTH_METERS / 2, stations: [] }
      };
    // A way that doubles back too sharply at its turn has no surface.
    let clear = false;
    try {
      const surface = [pathSurface(path)];
      clear =
        !regionsOverlap(surface, blocked, 1e-5) &&
        !regionsOverlap(surface, works, 1e-5) &&
        pathIntersections(wall, path).length === 1 &&
        !pathIntersections(curtain, path).length;
    } catch {
      continue;
    }
    if (!clear) continue;
    if (++built > BUILT_WAYS) return undefined;
    try {
      let next = structuredClone(doc);
      next.paths[path.id] = path;
      next.environment!.features[CASTLE_FEATURE_ID].pathIds.push(path.id);
      joinVectorGenerationAnchors(next, [{ pathId: path.id, segmentId: "segment:1", t: 1 }, joint]);
      next = gateWall(next, TOWN_WALL_ID, settings);
      if (next.paths[TOWN_MOAT_ID]) bridgeTownMoat(next, path.id, "timber");
      if (next.environment!.relief?.earthworks.some(isTownDitch)) next = addTownDitch(next, TOWN_WALL_ID);
      rebuildRoadGraph(next);
      assertVectorDocument(next);
      return next;
    } catch {
      // the next place on the wall
    }
  }
  return undefined;
}
