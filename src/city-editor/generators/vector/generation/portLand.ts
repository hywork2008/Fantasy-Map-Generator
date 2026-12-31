import { standardGlacisMeters } from "@/city-editor/generators/defenseClearance";
import { pointInPolygon, polygonArea, segmentSegmentHit, segmentsIntersect } from "@/city-editor/generators/geom";
import {
  createVectorGate,
  joinVectorGenerationAnchors,
  rebuildRoadGraph
} from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import {
  containsRegion,
  convexIntersection,
  regionArea,
  regionBoolean,
  regionContains,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorHarborWater, vectorPortWater } from "@/city-editor/generators/vector/harbor";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import { isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { openTownRing, wallBerm } from "./suburbs";

/** A port water this far from the town's centre is not its harbour's. */
const PORT_REACH_METERS = 900;
/** The quayside land along the shore: its length and its depth inland (a harbour shore's land is 40 m deep). */
const QUAYSIDE = { halfAlong: 70, depth: 48, roadEnd: 22 } as const;
/** The quays' own depth along the shore: a stretch is free when nothing stands there (a street may run behind). */
const QUAY_FRONT_METERS = 16;
/** The spacing of the stretches of shore tried for a quayside when the nearest is taken. */
const QUAYSIDE_STEP_METERS = 20;
/** How many of a village's nearest road points (5 m apart) are tried for its harbour road's start. */
const VILLAGE_ROAD_STARTS = 200;
/** How many stretches of shore a village tries for its quayside. */
const VILLAGE_QUAYSIDE_TRIES = 24;
/** Half the width of the land either side of the harbour road. */
const HARBOR_LANE_HALF_METERS = 14;
/** A road this close to the quayside's back already serves it. */
const HARBOR_ROAD_MIN_METERS = 20;
/** The harbour road's half width: a branch road's. */
const HARBOR_ROAD_HALF_METERS = 2.5;
/** A quayside keeps this far off a wall it lies under (a port's sea wall). */
const QUAYSIDE_WALL_METERS = 4;
const OPEN_SEAM_METERS = 2;
/** A harbour road ending nearer its shore than this leaves no quay before it. */
const QUAYSIDE_MIN_ROAD_END_METERS = 8;
/** The passage of a water gate through a sea wall to the quays. */
const WATER_GATE_METERS = 5;

const ring = (outer: Point[]): VectorPolygon => ({
  outer: polygonArea(outer) < 0 ? [...outer].reverse() : outer,
  holes: []
});

/**
 * The water a ring can meet: each body cut to the ring's box (a metre wider), so a harbour road tried against a long
 * river or a sea shore is measured against its own stretch only. A body with islands, or one the box cuts into
 * several pieces, is kept whole. A village tries up to `VILLAGE_QUAYSIDE_TRIES` x `VILLAGE_ROAD_STARTS` roads
 * (docs/analytics/ce-meshless-fmg-20261205.md C).
 */
function waterAround(ring: Point[], water: { body: VectorPolygon; box: Box }[]): VectorPolygon[] {
  const box = boxOf(ring, 1),
    clip: Point[] = [
      [box[0], box[1]],
      [box[2], box[1]],
      [box[2], box[3]],
      [box[0], box[3]]
    ];
  return water.flatMap(({ body, box: b }) =>
    b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]
      ? []
      : body.holes.length
        ? [body]
        : (convexIntersection(body.outer, clip) ?? [body])
  );
}
type Box = [number, number, number, number];
/** The ring's bounding box, `margin` wider: [minX, minY, maxX, maxY]. */
function boxOf(ring: Point[], margin = 0): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) {
    box[0] = Math.min(box[0], x - margin);
    box[1] = Math.min(box[1], y - margin);
    box[2] = Math.max(box[2], x + margin);
    box[3] = Math.max(box[3], y + margin);
  }
  return box;
}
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
export function raiseVectorPortLand(
  doc: VectorCityDocument,
  /**
   * The pipeline's last try, where the harbour could not be raised on the first port quarter nor on the town's own
   * shore: the quays join an open town's land with no seam between (its edge can run too near the shore for a quay
   * before it), a town whose wall stops at the shore takes a port quarter beside the wall, and a village's quayside
   * runs along the shore rather than square to the village on a point where the shore turns.
   */
  fallback = false,
  /** The free stretch of shore to take, the nearest being 1, where the shore nearest the centre holds no harbour: an
   * unwalled town in uneven blocks can have its streets, blocks or ferries there. */
  stretch = 0
): {
  document: VectorCityDocument;
  reachMeters?: number;
} {
  try {
    return raise(doc, fallback, stretch);
  } catch {
    // A polygon operation that fails on the shore leaves the town without its port quarter, not without a skeleton.
    return { document: doc };
  }
}
function raise(
  doc: VectorCityDocument,
  fallback: boolean,
  stretch: number
): {
  document: VectorCityDocument;
  reachMeters?: number;
} {
  const site = doc.site,
    bodies = site && vectorHarborWater(doc);
  if (!site || !bodies?.length) return { document: doc };
  const served = vectorPortWater(doc),
    water = bodies.map(b => b.polygon),
    land = regionBoolean(site.domain, water, "difference"),
    // Tried at every road point and harbour road (`layQuayside`): the same answers as `containsRegion(water, p)`.
    wet = (() => {
      const probes = water.map(regionContains);
      return (p: Point) => probes.some(contains => contains(p));
    })(),
    boxedWater = water.map(body => ({ body, box: boxOf(body.outer) })),
    onLand = (p: Point) => containsRegion(land, p),
    hub = site.center,
    wall = townWallPaths(doc).find(p => pathIsClosed(p) && !p.id.includes("inner")),
    // A village has no town ring (its tofts line its roads), but its harbour road and quays are laid as a town's.
    village = isVillageFabric(doc.context.requestedSettings?.plotFabric),
    // So is a town whose wall stops at the shore (its waterfront unwalled): its quays lie beside the wall, reached
    // from a road outside it.
    openWall = fallback && !wall && townWallPaths(doc).some(p => !pathIsClosed(p)),
    town = wall
      ? samplePath(wall).map(s => s.point)
      : (openTownRing(doc) ?? (village || openWall ? (site.edge ?? site.domain)[0]?.outer : undefined)),
    walls = Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(p => samplePath(p).map(s => s.point)),
    reach = Math.max(
      ...walls.flatMap(w => w.map(p => Math.hypot(p[0] - hub[0], p[1] - hub[1]))),
      site.descriptor?.frame.cityRadiusMeters ?? 0
    );
  if (!town) return { document: doc };
  let next = structuredClone(doc);
  const quaysides: VectorPolygon[] = [],
    lanes: VectorPolygon[] = [];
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
    // A village's land is only its centre, and a shore that touches it is too short for quays: it still takes its
    // quayside.
    if (own && !village) return;
    // The quayside's shore: the nearest point of the shore. A village's roads and precincts can already take that
    // stretch where its roads meet at the water: it moves to the nearest free stretch.
    const candidates: { shore: Point; d: number; inland?: Point; corner?: boolean }[] = [];
    for (const [a, b] of edges) {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        length = Math.hypot(dx, dy),
        l2 = dx * dx + dy * dy || 1,
        t = Math.max(0, Math.min(1, ((hub[0] - a[0]) * dx + (hub[1] - a[1]) * dy) / l2)),
        p: Point = [a[0] + dx * t, a[1] + dy * t];
      candidates.push({
        shore: p,
        d: Math.hypot(p[0] - hub[0], p[1] - hub[1]),
        corner: t === 0 || t === 1
      });
      if (length < 1) continue;
      // Inland is off the water: a village's land is only its centre, so a farther shore is not on it yet.
      const dry = (q: Point) => !containsRegion(water, q);
      let inland: Point = [-dy / length, dx / length];
      if (!dry([p[0] + inland[0] * 2, p[1] + inland[1] * 2])) inland = [-inland[0], -inland[1]];
      if (!dry([p[0] + inland[0] * 2, p[1] + inland[1] * 2])) continue;
      for (
        let along = length / 2 - Math.floor(length / 2 / QUAYSIDE_STEP_METERS) * QUAYSIDE_STEP_METERS;
        along <= length;
        along += QUAYSIDE_STEP_METERS
      ) {
        const q: Point = [a[0] + (dx * along) / length, a[1] + (dy * along) / length];
        candidates.push({
          shore: q,
          d: Math.hypot(q[0] - hub[0], q[1] - hub[1]),
          inland
        });
      }
    }
    candidates.sort((x, y) => x.d - y.d);
    const nearest = candidates.find(c => !c.inland);
    if (!nearest || nearest.d > PORT_REACH_METERS || nearest.d < 1) return;
    const taken = () => [
        ...Object.values(next.paths)
          .filter(p => p.role === "road" || p.role === "wall")
          .map(pathSurface),
        ...featureReservations(next),
        ...vectorOccupiedSites(next, "reserved"),
        ...Object.values(next.placements).map(p => p.site),
        ...Object.values(next.regions).filter(r => r.kind === "reservation")
      ],
      quaysideAt = (shore: Point, u: Point, depth: number = QUAYSIDE.depth): VectorPolygon => {
        const t: Point = [-u[1], u[0]],
          at = (along: number, inland: number): Point => [
            shore[0] + t[0] * along + u[0] * inland,
            shore[1] + t[1] * along + u[1] * inland
          ];
        return ring([
          at(-QUAYSIDE.halfAlong, -2),
          at(QUAYSIDE.halfAlong, -2),
          at(QUAYSIDE.halfAlong, depth),
          at(-QUAYSIDE.halfAlong, depth)
        ]);
      },
      toHub = (c: { shore: Point; d: number }): Point => [(hub[0] - c.shore[0]) / c.d, (hub[1] - c.shore[1]) / c.d],
      free = (c: { shore: Point; d: number; inland?: Point }, regions: VectorPolygon[]) =>
        !regionsOverlap([quaysideAt(c.shore, c.inland ?? toHub(c), QUAY_FRONT_METERS)], regions, 1e-3),
      // A village's roads, precincts or castle can take the nearest stretch, or bar every way to it: the next free
      // stretches are tried in turn.
      options = (() => {
        // On the last try a walled town's nearest shore can lie under its wall, with no room for a quay outside it: the
        // stretches along the shore, where it runs away from the wall, are tried after it.
        if (fallback && wall && !village && !openWall)
          return [nearest, ...candidates.filter(c => c.inland && c.d <= PORT_REACH_METERS && free(c, taken()))].slice(
            0,
            VILLAGE_QUAYSIDE_TRIES
          );
        if (stretch) {
          const regions = taken();
          return candidates
            .filter(c => c.inland && c.d <= PORT_REACH_METERS && free(c, regions))
            .slice(stretch - 1, stretch);
        }
        if (!village && !openWall) return [nearest];
        const regions = taken(),
          open = candidates.filter(c => c.inland && c.d <= PORT_REACH_METERS && free(c, regions));
        // On the last try, a quayside squared to the village on a point of the shore where it turns (a tongue of water
        // reaching toward it) meets the water only at that point: the stretches along the shore come first.
        const corner = fallback && nearest.corner,
          first = (free(nearest, regions) && !corner) || !open.length;
        return [...(first ? [nearest] : []), ...open, ...(!first && corner ? [nearest] : [])].slice(
          0,
          VILLAGE_QUAYSIDE_TRIES
        );
      })();
    for (const chosen of options) if (layQuayside(chosen)) break;
    /** How far inland from `shore` along `u` the town wall runs (Infinity where the line misses it). */
    function wallDistance(shore: Point, u: Point): number {
      const far: Point = [shore[0] + u[0] * QUAYSIDE.depth * 2, shore[1] + u[1] * QUAYSIDE.depth * 2];
      let best = Infinity;
      for (const line of walls)
        for (let i = 1; i < line.length; i++) {
          const hit = segmentSegmentHit(shore, far, line[i - 1], line[i]);
          if (hit) best = Math.min(best, Math.hypot(hit.point[0] - shore[0], hit.point[1] - shore[1]));
        }
      return best;
    }
    function layQuayside(chosen: { shore: Point; d: number; inland?: Point }): boolean {
      const shore = chosen.shore,
        best = chosen.d,
        u: Point = chosen.inland ?? toHub(chosen),
        t: Point = [-u[1], u[0]],
        at = (along: number, inland: number): Point => [
          shore[0] + t[0] * along + u[0] * inland,
          shore[1] + t[1] * along + u[1] * inland
        ],
        quayside = quaysideAt(shore, u),
        // The road ends behind the quays; keep it on the strip before the wall whenever the wall stands near the shore.
        underWall = wall ? wallDistance(shore, u) : Infinity,
        roadEnd = Math.min(QUAYSIDE.roadEnd, underWall - QUAYSIDE_WALL_METERS - HARBOR_ROAD_HALF_METERS - 1),
        end = at(0, roadEnd);
      if (roadEnd < QUAYSIDE_MIN_ROAD_END_METERS) return false;
      // The harbour road: from the nearest point of a road to the quayside (a walled town's from outside its wall),
      // crossing no wall. An open town's street may lead it straight out of the town.
      const crosses = (a: Point, b: Point) =>
          walls.filter(line => line.slice(1).some((q, i) => segmentsIntersect(a, b, line[i], q))).length,
        outside = (p: Point) => !wall || !pointInPolygon(p, town!),
        starts = Object.values(next.paths)
          .filter(p => p.role === "road")
          .flatMap(p =>
            densified(samplePath(p).map(s => s.point)).map(point => ({
              path: p,
              point
            }))
          )
          .filter(s => outside(s.point) && !wet(s.point))
          .map(s => ({
            ...s,
            d: Math.hypot(s.point[0] - end[0], s.point[1] - end[1])
          }))
          .sort((a, b) => a.d - b.d),
        start = starts[0];
      // A road already reaches the quayside on the same side of the wall: the land alone.
      if (start && start.d < HARBOR_ROAD_MIN_METERS && !crosses(start.point, end)) {
        quaysides.push(quayside);
        farthest = Math.max(farthest, best + QUAYSIDE.halfAlong);
        return true;
      }
      // Else a walled town's street goes out through a water gate in its wall, on the line to the quay.
      const waterGate =
          wall && (!start || crosses(start.point, end))
            ? (() => {
                const reserved = [...featureReservations(next), ...Object.values(next.placements).map(p => p.site)],
                  wallSamples = samplePath(wall!),
                  line = wallSamples.map(q => q.point),
                  candidates = Object.values(next.paths)
                    .filter(p => p.role === "road")
                    .flatMap(p => densified(samplePath(p).map(s => s.point)).map(point => ({ path: p, point })))
                    .filter(s => pointInPolygon(s.point, town!))
                    .map(s => ({
                      ...s,
                      d: Math.hypot(s.point[0] - end[0], s.point[1] - end[1])
                    }))
                    .sort((a, b) => a.d - b.d)
                    .slice(0, 60);
                // The nearest street whose way out crosses the wall once and nothing reserved.
                for (const inner of candidates) {
                  if (crosses(inner.point, end) !== 1) continue;
                  const probe = {
                    id: "probe",
                    role: "road" as const,
                    revision: 0,
                    origin: "automatic" as const,
                    editPolicy: "editable" as const,
                    source: curveSource([inner.point, end], "polyline", false),
                    width: {
                      leftMeters: HARBOR_ROAD_HALF_METERS,
                      rightMeters: HARBOR_ROAD_HALF_METERS,
                      stations: []
                    }
                  };
                  if (regionsOverlap([pathSurface(probe)], reserved, 1e-3)) continue;
                  for (let i = 1; i <= line.length; i++) {
                    const a = line[i - 1],
                      b = line[i % line.length],
                      hit = segmentSegmentHit(inner.point, end, a, b);
                    if (!hit) continue;
                    // The wall's own anchor at the crossing, between its samples, and how square the road meets it.
                    const sa = wallSamples[i - 1],
                      sb = wallSamples[i % line.length],
                      seg = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
                      k = Math.hypot(hit.point[0] - a[0], hit.point[1] - a[1]) / seg,
                      anchor =
                        sa.anchor.segmentId === sb.anchor.segmentId && i < line.length
                          ? {
                              ...sa.anchor,
                              t: sa.anchor.t + (sb.anchor.t - sa.anchor.t) * k
                            }
                          : k < 0.5
                            ? sa.anchor
                            : sb.anchor,
                      road = Math.hypot(end[0] - inner.point[0], end[1] - inner.point[1]) || 1,
                      cross = Math.abs(
                        ((b[0] - a[0]) / seg) * ((end[1] - inner.point[1]) / road) -
                          ((b[1] - a[1]) / seg) * ((end[0] - inner.point[0]) / road)
                      );
                    if (cross < 0.5) continue;
                    return { ...inner, crossing: hit.point, anchor, cross };
                  }
                }
                return undefined;
              })()
            : undefined,
        placed = Object.values(next.placements).map(p => p.site),
        // The road keeps off the water but where it meets the quay, and off reserved ground.
        roadThrough = (points: Point[]) => {
          if (points.slice(1).some((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]) < 2))
            return undefined;
          const road = {
              id: `harbor-road:${k}`,
              role: "road" as const,
              revision: 0,
              origin: "automatic" as const,
              editPolicy: "editable" as const,
              source: curveSource(points, "polyline", false),
              width: {
                leftMeters: HARBOR_ROAD_HALF_METERS,
                rightMeters: HARBOR_ROAD_HALF_METERS,
                stations: []
              }
            },
            surface = pathSurface(road);
          if (regionsOverlap([surface], featureReservations(next), 1e-3)) return undefined;
          if ((waterGate || village) && regionsOverlap([surface], placed, 1e-3)) return undefined;
          if (
            regionBoolean([surface], waterAround(surface.outer, boxedWater), "intersection").reduce(
              (n, r) => n + regionArea(r),
              0
            ) >
            HARBOR_ROAD_HALF_METERS * 2 * 2
          )
            return undefined;
          return road;
        };
      let gate = waterGate,
        from = gate ?? start,
        road =
          from && (gate || !crosses(from.point, end))
            ? roadThrough(gate ? [gate.point, gate.crossing, end] : [from.point, end])
            : undefined;
      // A village's nearest street can lead its harbour road across its churchyard or castle: the nearest that does not.
      // On the last try, so can a walled town's: the nearest road outside its wall can cross the wall to the quay, and
      // no street finds a water gate clear of its precincts; a farther road outside reaches the quay round the wall.
      // And an open town's: its nearest road can lie across its square from the shore.
      if (!road && (village || openWall || fallback) && (!gate || (fallback && wall))) {
        const outsideStarts = fallback && wall && !village && !openWall ? starts : starts.slice(1);
        for (const s of outsideStarts.slice(0, VILLAGE_ROAD_STARTS)) {
          if (crosses(s.point, end)) continue;
          road = roadThrough([s.point, end]);
          if (road) {
            from = s;
            gate = undefined;
            break;
          }
        }
      }
      if (!from || !road) return false;
      const id = road.id;
      const out = gate ? gate.crossing : from.point,
        l = Math.hypot(end[0] - out[0], end[1] - out[1]),
        v: Point = [(end[1] - out[1]) / l, -(end[0] - out[0]) / l],
        lane = ring([
          [out[0] + v[0] * HARBOR_LANE_HALF_METERS, out[1] + v[1] * HARBOR_LANE_HALF_METERS],
          [end[0] + v[0] * HARBOR_LANE_HALF_METERS, end[1] + v[1] * HARBOR_LANE_HALF_METERS],
          [end[0] - v[0] * HARBOR_LANE_HALF_METERS, end[1] - v[1] * HARBOR_LANE_HALF_METERS],
          [out[0] - v[0] * HARBOR_LANE_HALF_METERS, out[1] - v[1] * HARBOR_LANE_HALF_METERS]
        ]);
      const before = gate ? structuredClone(next) : next;
      next.paths[id] = road;
      joinVectorGenerationAnchors(next, [
        nearestRoadAnchor(from.path, from.point),
        { pathId: id, segmentId: "segment:0", t: 0 }
      ]);
      if (gate)
        try {
          next = createVectorGate(
            next,
            { ...gate.anchor, pathId: wall!.id },
            { pathId: id, segmentId: "segment:0", t: 1 },
            Math.max(WATER_GATE_METERS, (HARBOR_ROAD_HALF_METERS * 2) / gate.cross + 0.5),
            "passage"
          );
        } catch {
          next = before;
          return false;
        }
      quaysides.push(quayside);
      lanes.push(lane);
      farthest = Math.max(farthest, best + QUAYSIDE.halfAlong);
      return true;
    }
  });
  if (!quaysides.length) return { document: doc };
  const own = site.edge ?? site.domain,
    // A village's quays join its land: it has no town edge for a seam to mark. Nor has the unwalled waterfront of a
    // town whose wall stops at the shore, and an open town's edge too near the shore leaves no room for a quay.
    keepOff = (berm: number) =>
      wall
        ? [{ outer: town, holes: [] }, ...wallBerm(town, berm)]
        : village || fallback
          ? []
          : own.flatMap(r => [r, ...wallBerm(r.outer, OPEN_SEAM_METERS)]),
    cut = (pieces: VectorPolygon[], berm: number) =>
      pieces.length
        ? regionBoolean(
            regionBoolean(pieces, [], "union"),
            [...water, ...featureReservations(next), ...keepOff(berm)],
            "difference"
          )
        : [],
    // A quayside under a sea wall keeps only off the wall itself; the lane to it keeps the period glacis.
    wallGlacis = standardGlacisMeters(doc.context.historicalPeriod, doc.recipe.seed),
    added = regionBoolean([...cut(quaysides, QUAYSIDE_WALL_METERS), ...cut(lanes, wallGlacis)], [], "union").filter(
      r => regionArea(r) > 200
    );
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
