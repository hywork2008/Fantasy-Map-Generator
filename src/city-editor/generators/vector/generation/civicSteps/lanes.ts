import { nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { type CivicSide, civicAngle, oppositeSide } from "@/city-editor/generators/vector/generation/civicPlan";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { reliefPartHeight } from "@/city-editor/generators/vector/relief";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFeature } from "@/city-editor/types/vector/environment";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type Bounds, boundsOf } from "./ground";
import { CHURCH_APART_METERS, CIVIC_LANE_METERS } from "./layout";

/** The plaza lane is carried on to a street at most this far beyond the plaza (the plaza stands 8 m off the centre). */
const CIVIC_LANE_REACH_METERS = 16;

/** In a town whose centre lies by a plan of its own the plaza may turn its back on the streets: its lane goes this far. */
const VARIED_LANE_REACH_METERS = 90;

/** Replace input-road witnesses with the completed, nearest public street. */
export function connectVectorCivicCentre(doc: VectorCityDocument, varied = false) {
  const features = Object.values(doc.environment?.features ?? {}).filter(f => f.id.startsWith("feature:civic-"));
  if (!features.length) return;
  // The lanes between the precincts first: a churchyard's gate opens onto the lane by the church. A town laid out in
  // uneven blocks has the streets round them instead.
  const lanes = doc.context.townPlan ? [] : layCivicLanes(doc, varied);
  const roads = Object.values(doc.paths).filter(p => p.role === "road");
  const landform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  for (const f of features) {
    const center = polygonCentroid(f.boundary.outer),
      others = features.filter(o => o !== f);
    // The square is the way in to the lanes beside it: where they reach no street themselves, it opens onto one.
    const reach = roads
        .filter(road => !varied || f.kind !== "market" || !lanes.includes(road.id))
        .map(road => {
          const access = nearestRoadAnchor(road, center),
            target = evaluateAnchor(road, access);
          return { access, target, distance: Math.hypot(target[0] - center[0], target[1] - center[1]) };
        })
        .filter(r => !containsRegion([f.boundary], r.target)),
      best =
        reach
          // Nor through another precinct or a castle's hill/cliff landform.
          .filter(r => {
            const from = nearestOnPolyline(r.target, [...f.boundary.outer, f.boundary.outer[0]]).point,
              steps = Math.max(2, Math.ceil(Math.hypot(r.target[0] - from[0], r.target[1] - from[1]) / 0.5)),
              samples: Point[] = Array.from({ length: steps + 1 }, (_, i) => [
                from[0] + ((r.target[0] - from[0]) * i) / steps,
                from[1] + ((r.target[1] - from[1]) * i) / steps
              ]);
            if (landform?.kind === "castle-landform" && samples.some(pt => reliefPartHeight(landform, pt) > 0))
              return false;
            return !others.some(o => samples.slice(1, -1).some(pt => containsRegion([o.boundary], pt)));
          })
          .sort((a, b) => a.distance - b.distance)[0] ?? reach.sort((a, b) => a.distance - b.distance)[0];
    if (!best) throw Error("civic-street-access");
    f.access = best.access;
    f.entrance = nearestOnPolyline(best.target, [...f.boundary.outer, f.boundary.outer[0]]).point;
    f.connector = [f.entrance, best.target];
    for (const id of f.placementIds) doc.placements[id].accesses = [best.access];
    const pathId = `${f.id}:access`;
    if (Math.hypot(f.entrance[0] - best.target[0], f.entrance[1] - best.target[1]) > 0.05) {
      doc.paths[pathId] = {
        id: pathId,
        role: "road",
        revision: 0,
        origin: "automatic",
        editPolicy: "editable",
        source: curveSource(f.connector, "polyline", false),
        width: { leftMeters: 1.2, rightMeters: 1.2, stations: [] }
      };
      f.pathIds = [pathId, ...f.pathIds.filter(id => lanes.includes(id))];
      joinVectorGenerationAnchors(doc, [best.access, { pathId, segmentId: "segment:0", t: 1 }]);
    }
  }
  rebuildRoadGraph(doc);
}

/**
 * The lanes in the gaps `vectorCivicLayout` leaves: between the church (and its churchyard) and the plaza, and between
 * the church and the churchyard. Each fills its gap, so no street block lies in it. A church behind a row of houses has
 * its own lane before it, and an alley to the plaza's. A town without a church has the lane between its churchyard and
 * the plaza; a cemetery sited elsewhere has none.
 */
function layCivicLanes(doc: VectorCityDocument, varied: boolean): string[] {
  const features = doc.environment?.features ?? {},
    church = features["feature:civic-church"],
    plaza = features["feature:civic-plaza"],
    cemetery = features["feature:civic-cemetery"],
    // Without a church, the churchyard stands in its place beside the plaza.
    first = church ?? cemetery,
    yard = church ? cemetery : undefined;
  if (!first) return [];
  // The centre is read turned back to its own axes: a precinct's first side runs along one of them.
  const [p0, p1] = first.boundary.outer,
    angle = civicAngle([p1[0] - p0[0], p1[1] - p0[1]]),
    turn = (by: number) => {
      const c = Math.cos(by),
        s = Math.sin(by);
      return (p: Point): Point => (Math.abs(by) > 1e-9 ? [p[0] * c - p[1] * s, p[0] * s + p[1] * c] : [p[0], p[1]]);
    },
    back = turn(-angle),
    out = turn(angle),
    bounds = (f: VectorFeature) => boundsOf({ outer: f.boundary.outer.map(back), holes: [] }),
    near = (d: number, wanted: number) => Math.abs(d - wanted) < 0.01,
    c = bounds(first);
  /** The side of `box` the box `o` lies on, `wanted` metres away. */
  const sideOf = (box: Bounds, o: Bounds, wanted: number): CivicSide | undefined =>
    near(o.x0 - box.x1, wanted)
      ? "east"
      : near(box.x0 - o.x1, wanted)
        ? "west"
        : near(o.y0 - box.y1, wanted)
          ? "north"
          : near(box.y0 - o.y1, wanted)
            ? "south"
            : undefined;
  /** The line down the middle of the lane on `side` of `box`, from `lo` to `hi` along it. */
  const beside = (box: Bounds, side: CivicSide, lo: number, hi: number): [Point, Point] => {
    const l = CIVIC_LANE_METERS / 2;
    return side === "east" || side === "west"
      ? [
          [side === "east" ? box.x1 + l : box.x0 - l, hi],
          [side === "east" ? box.x1 + l : box.x0 - l, lo]
        ]
      : [
          [hi, side === "north" ? box.y1 + l : box.y0 - l],
          [lo, side === "north" ? box.y1 + l : box.y0 - l]
        ];
  };
  const upright = (side: CivicSide) => side === "east" || side === "west",
    span = (box: Bounds, side: CivicSide): [number, number] => (upright(side) ? [box.y0, box.y1] : [box.x0, box.x1]),
    lanes: { line: [Point, Point] /** The lanes it ends on, by index: its start, its end. */; on: number[] }[] = [];
  const y = yard && bounds(yard),
    p = plaza && bounds(plaza),
    toYard = y && sideOf(c, y, CIVIC_LANE_METERS),
    /** The lane between church and churchyard, where it crosses a lane along their fronts. */
    middle = toYard && span(c, toYard);
  /** Where that lane lies along the fronts. */
  const crossing =
    toYard &&
    (toYard === "east" ? c.x1 + 1.2 : toYard === "west" ? c.x0 - 1.2 : toYard === "north" ? c.y1 + 1.2 : c.y0 - 1.2);
  let front: number | undefined;
  if (p) {
    const close = sideOf(c, p, CIVIC_LANE_METERS),
      far = close ? undefined : sideOf(c, p, CIVIC_LANE_METERS + CHURCH_APART_METERS),
      side = close ?? far;
    if (side) {
      const [lo, hi] = span(p, side),
        meets = close && crossing !== undefined && upright(side) !== upright(toYard!) ? [crossing] : [];
      // Along the plaza's side, and on to the lane by the churchyard where that lies past the plaza's end.
      lanes.push({ line: beside(p, oppositeSide(side), Math.min(lo, ...meets), Math.max(hi, ...meets)), on: [] });
      front = 0;
      if (far) {
        const [c0, c1] = span(c, side),
          [y0, y1] = y && toYard && upright(toYard) !== upright(side) ? span(y, side) : [c0, c1],
          door = Math.max(lo + 2, Math.min(hi - 2, (c0 + c1) / 2)),
          [churchFront] = beside(c, side, door, door),
          [plazaSide] = beside(p, oppositeSide(side), door, door);
        lanes.push({
          line: beside(c, side, Math.min(c0, y0, door), Math.max(c1, y1, door)),
          on: []
        });
        front = 1;
        lanes.push({ line: [plazaSide, churchFront], on: [0, 1] });
      }
    }
  }
  if (toYard && y && middle) {
    const flat = !upright(toYard),
      reach = span(y, flat ? "north" : "east"),
      lo = Math.min(middle[0], reach[0]),
      hi = Math.max(middle[1], reach[1]),
      line = beside(c, toYard, lo, hi).reverse() as [Point, Point];
    if (front === undefined) lanes.push({ line, on: [] });
    else {
      // It ends on the lane along the fronts.
      const [f] = lanes[front].line,
        k = flat ? 0 : 1,
        at = f[k],
        end = Math.abs(line[0][k] - at) < Math.abs(line[1][k] - at) ? 0 : 1;
      line[end] = flat ? [at, line[end][1]] : [line[end][0], at];
      if (end === 0) line.reverse();
      lanes.push({ line, on: [front] });
    }
  }
  // The lane along the plaza runs on to the nearest street beyond the plaza's end, so it is part of the town's network.
  const streets = Object.values(doc.paths).filter(p => p.role === "road");
  let link: { anchor: CurveAnchor; target: Point } | undefined;
  /** The nearest street a lane carried on from one end of `line` reaches over open ground without doubling back. */
  const farReach = (line: [Point, Point], others: readonly VectorPolygon[], fromEnd: boolean) => {
    const [tail, end] = (fromEnd ? line : [line[1], line[0]]).map(out),
      along: Point = [end[0] - tail[0], end[1] - tail[1]],
      solid = [
        ...others,
        ...allVectorWater(doc),
        ...Object.values(doc.regions).filter(r => r.kind === "reservation"),
        ...Object.values(doc.placements).map(p => p.site)
      ];
    return streets
      .map(road => {
        const anchor = nearestRoadAnchor(road, end),
          target = evaluateAnchor(road, anchor);
        return { anchor, target, distance: Math.hypot(target[0] - end[0], target[1] - end[1]), fromEnd };
      })
      .sort((p, q) => p.distance - q.distance)
      .find(r => {
        if (r.distance > VARIED_LANE_REACH_METERS || r.distance < 1) return false;
        const way: Point = [(r.target[0] - end[0]) / r.distance, (r.target[1] - end[1]) / r.distance];
        if (way[0] * along[0] + way[1] * along[1] < 0) return false;
        const l = CIVIC_LANE_METERS / 2 - 0.1,
          side: Point = [-way[1] * l, way[0] * l],
          strip: VectorPolygon = {
            outer: [
              [end[0] + way[0] + side[0], end[1] + way[1] + side[1]],
              [end[0] + way[0] - side[0], end[1] + way[1] - side[1]],
              [r.target[0] - side[0], r.target[1] - side[1]],
              [r.target[0] + side[0], r.target[1] + side[1]]
            ],
            holes: []
          };
        return !regionsOverlap([strip], solid, 1e-3);
      });
  };
  if (front !== undefined && lanes.length) {
    const others = Object.values(features).map(f => f.boundary),
      reachFrom = (end: Point) =>
        streets
          .map(road => {
            const anchor = nearestRoadAnchor(road, end),
              target = evaluateAnchor(road, anchor);
            return { anchor, target, distance: Math.hypot(target[0] - end[0], target[1] - end[1]) };
          })
          .filter(r =>
            Array.from(
              { length: 9 },
              (_, i): Point => [
                end[0] + ((r.target[0] - end[0]) * (i + 1)) / 10,
                end[1] + ((r.target[1] - end[1]) * (i + 1)) / 10
              ]
            ).every(q => !containsRegion(others, q))
          )
          .sort((a, b) => a.distance - b.distance)[0];
    const [a, b] = lanes[0].line.map(out).map(reachFrom);
    // From the end nearer a street; the start wins where both are within reach.
    if (a && a.distance <= CIVIC_LANE_REACH_METERS) link = a;
    else if (b && b.distance <= CIVIC_LANE_REACH_METERS) {
      lanes[0].line.reverse();
      link = b;
    } else if (varied) {
      const far = [farReach(lanes[0].line, others, false), farReach(lanes[0].line, others, true)]
        .filter(r => r !== undefined)
        .sort((p, q) => p.distance - q.distance)[0];
      if (far?.fromEnd) lanes[0].line.reverse();
      link = far;
    }
  }
  const ids = lanes.map(({ line }, i) => {
    const id = `${first.id}:lane:${i}`,
      points = line.map(out);
    doc.paths[id] = {
      id,
      role: "road",
      revision: 0,
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource(i === 0 && link ? [link.target, ...points] : points, "polyline", false),
      width: { leftMeters: CIVIC_LANE_METERS / 2, rightMeters: CIVIC_LANE_METERS / 2, stations: [] }
    };
    first.pathIds.push(id);
    return id;
  });
  if (link) joinVectorGenerationAnchors(doc, [link.anchor, { pathId: ids[0], segmentId: "segment:0", t: 0 }]);
  // A lane that ends on another is joined to it there: the alley at both its ends, the churchyard's at its last.
  lanes.forEach(({ line, on }, i) => {
    const ends = on.length === 2 ? [0, 1] : [1];
    on.forEach((other, k) => {
      const at = nearestRoadAnchor(doc.paths[ids[other]], out(line[ends[k]]));
      joinVectorGenerationAnchors(doc, [at, { pathId: ids[i], segmentId: "segment:0", t: ends[k] }]);
    });
  });
  return ids;
}
