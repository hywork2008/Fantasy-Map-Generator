/** The road up the hill to the castle gate. */

import { pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorGroundNow } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { CASTLE_WALL_METERS } from "./castleProfile";
import { CART_GRADE, gradedRoute, roundCorners, segmentCrossingIndex } from "./reliefRoutes";

/** How far an ascent road's centre line keeps from the curtain's outer face: half a road and a margin. Within it the
 * road ran along the curtain's foot, under the wall in 3D and across it in 2D (fort approach consistency §19). */
const ASCENT_CURTAIN_CLEAR_METERS = 4;

/**
 * A cart road up to a castle apart from its town (§4.3, C7): from its gate to the road it is reached from, by the
 * natural relief's grade-costed search (`gradedRoute`), winding up the hill in hairpins where it must. The straight
 * line where no such way exists.
 */
export function ascentRoute(
  doc: VectorCityDocument,
  start: Point,
  target: Point,
  /** The castle's precinct: the road leaves its gate square to the side it opens on. */
  precinct: Point[],
  curtainInsetMeters: number,
  outMeters = curtainInsetMeters + 6,
  /** Search a window around the castle and its road (a fort) instead of the whole map (a town's detached castle). */
  localWindow = false,
  /** The approach crosses a ditch dug square before the gate (`planFortApproach`): the road winding on from the
   * straight leg's end must not turn back into its strip, or the ditch has no length left to dig beside the bridge. */
  ditchBefore = false,
  /** How far inside the precinct its curtain stands, where it is not `curtainInsetMeters` (a fort's approach passes the
   * curtain's inset and a margin there, for the straight leg's reach). */
  curtainMeters = curtainInsetMeters,
  /** Pass over a way that doubles back on the straight leg, for the next cell size or grade. */
  skipFolded = false
): Point[] {
  const height = vectorGroundNow(doc),
    water = allVectorWater(doc),
    walls = Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(pathSurface),
    // Keep the ascent road clear of the castle's own curtain and foundation so it winds around to the gate
    // rather than cutting across the castle or burying under its terrace.
    castleBody = (() => {
      try {
        return offsetRing(
          precinct,
          -Math.max(0.5, curtainMeters - CASTLE_WALL_METERS / 2 - ASCENT_CURTAIN_CLEAR_METERS)
        );
      } catch {
        return precinct;
      }
    })();
  // The road leaves the gate square to the curtain, out across the castle's precinct, before it winds (a gate's road
  // runs straight through its passage).
  const centre: Point = [
      precinct.reduce((n, p) => n + p[0], 0) / precinct.length,
      precinct.reduce((n, p) => n + p[1], 0) / precinct.length
    ],
    side = precinct
      .map((a, i) => ({ a, b: precinct[(i + 1) % precinct.length] }))
      .sort((p, q) => pointSegmentDistance(start, p.a, p.b) - pointSegmentDistance(start, q.a, q.b))[0],
    length = distance(side.a, side.b) || 1;
  let normal: Point = [-(side.b[1] - side.a[1]) / length, (side.b[0] - side.a[0]) / length];
  if (normal[0] * (start[0] - centre[0]) + normal[1] * (start[1] - centre[1]) < 0) normal = [-normal[0], -normal[1]];

  const half = doc.frame.extentMeters / 2;
  const maxExt = Math.max(outMeters, curtainInsetMeters + 6);
  const probeOut: Point = [start[0] + normal[0] * maxExt, start[1] + normal[1] * maxExt];
  const pts = [start, target, probeOut, ...precinct];
  const pad = Math.max(90, Math.min(220, distance(probeOut, target) * 0.9 + 60));
  const bounds: [number, number, number, number] = localWindow
    ? [
        Math.max(-half, Math.min(...pts.map(p => p[0])) - pad),
        Math.max(-half, Math.min(...pts.map(p => p[1])) - pad),
        Math.min(half, Math.max(...pts.map(p => p[0])) + pad),
        Math.min(half, Math.max(...pts.map(p => p[1])) + pad)
      ]
    : [-half, -half, half, half];
  const inBounds = (pts2: readonly Point[]) => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const p of pts2) {
      if (p[0] < x0) x0 = p[0];
      if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1];
      if (p[1] > y1) y1 = p[1];
    }
    return x1 >= bounds[0] && x0 <= bounds[2] && y1 >= bounds[1] && y0 <= bounds[3];
  };

  const outerLines = Object.values(doc.paths)
      .filter(p => p.role === "river" || p.role === "wall")
      .map(p => samplePath(p).map(s => s.point))
      .filter(inBounds),
    localLines = [...outerLines, [...castleBody, castleBody[0]]].filter(inBounds),
    crosses = segmentCrossingIndex(localLines),
    // The straight leg leaves the gate through the castle's own ground: it crosses the body's edge by design.
    crossesLeg = segmentCrossingIndex(outerLines);
  const localWater = water.filter(w => inBounds(w.outer));
  const localWalls = walls.filter(w => inBounds(w.outer));
  const otherFeatures = Object.values(doc.environment?.features ?? {})
    .filter(f => f.id !== CASTLE_FEATURE_ID && inBounds(f.boundary.outer))
    .map(f => f.boundary);
  const baseBlocked = (p: Point) =>
    containsRegion(localWater, p) ||
    containsRegion(localWalls, p) ||
    containsRegion(otherFeatures, p) ||
    pointInPolygon(p, castleBody);
  // The strip before the gate where the ditch is dug: as deep as the straight leg, as wide as the ditch's longest run
  // (`planFortApproach`'s `targetHalfLen`) and a little more.
  const ditchHalfSpan = Math.min(36, Math.max(16, (Math.sqrt(Math.abs(polygonArea(precinct))) / 2) * 0.85)) + 4,
    inDitchStrip = (p: Point) => {
      const dx = p[0] - start[0],
        dy = p[1] - start[1],
        along = dx * normal[0] + dy * normal[1];
      return along > 0 && along < stripDepth && Math.abs(-dx * normal[1] + dy * normal[0]) < ditchHalfSpan;
    };
  let stripDepth = 0;
  let keepOffDitch = ditchBefore;
  const blocked = (p: Point) => baseBlocked(p) || (keepOffDitch && inDitchStrip(p)),
    // A lattice step (up to two cells) may jump the strip between two open cells: it is sampled every few metres.
    crossesRoute = (a: Point, b: Point) => {
      if (crosses(a, b)) return true;
      if (!keepOffDitch) return false;
      const steps = Math.ceil(distance(a, b) / 3);
      for (let i = 1; i < steps; i++)
        if (inDitchStrip([a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps])) return true;
      return false;
    };
  const minOut = Math.max(4, curtainInsetMeters + 2);
  let out: Point = [start[0] + normal[0] * outMeters, start[1] + normal[1] * outMeters];
  if (outMeters > minOut) {
    for (let d = outMeters; d >= minOut; d = Math.max(minOut, d - 4)) {
      const candidate: Point = [start[0] + normal[0] * d, start[1] + normal[1] * d];
      if (!baseBlocked(candidate) && !crossesLeg(start, candidate)) {
        out = candidate;
        break;
      }
      if (d === minOut) {
        out = candidate;
        break;
      }
    }
  }
  // Bound expansions so unwalkable cliff passes fail fast to steeper/fallback passes while still finding hairpins.
  const routeOpts = { bounds, maxExpansions: localWindow ? 8_000 : 20_000 };
  stripDepth = distance(start, out) - 1;
  // A gentle cart grade first; where none winds around, a steeper stepped ascent (up to 35%) that still avoids the
  // castle. The ditch the approach mode is chosen for outranks the gentler grade by a step: a road keeping off its strip
  // at 22% comes before a cart road across it, and a road crosses the strip (the ditch then dug shorter) only where none
  // at that grade keeps off it.
  const CART = { grade: CART_GRADE, cells: [8, 12] },
    STEPPED = { grade: 0.22, cells: [10] },
    STEEP = { grade: 0.35, cells: [10] },
    passes = ditchBefore
      ? [
          { ...CART, offDitch: true },
          { ...STEPPED, offDitch: true },
          { ...CART, offDitch: false },
          { ...STEPPED, offDitch: false },
          { ...STEEP, offDitch: true },
          { ...STEEP, offDitch: false }
        ]
      : [CART, STEPPED, STEEP].map(p => ({ ...p, offDitch: false }));
  for (const { grade, cells, offDitch } of passes) {
    keepOffDitch = offDitch;
    for (const cell of cells) {
      const route = gradedRoute(out, target, height, blocked, crossesRoute, half, grade, cell, [], routeOpts);
      if (!route || route.length < 2) continue;
      const way = [start, ...roundCorners(simplifyFreehand(route, grade === CART_GRADE ? cell * 0.6 : 6), cell)];
      if (!skipFolded || castleApproachLies(way)) return way;
    }
  }
  return [start, out, target];
}

/** Whether a road along `points`, as wide as a castle's approach, neither crosses itself nor folds over its own width. */
function castleApproachLies(points: Point[]): boolean {
  try {
    pathSurface({
      id: `${CASTLE_FEATURE_ID}:approach`,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource(points, "polyline", false),
      width: { leftMeters: 2, rightMeters: 2, stations: [] }
    });
    return true;
  } catch {
    return false;
  }
}
