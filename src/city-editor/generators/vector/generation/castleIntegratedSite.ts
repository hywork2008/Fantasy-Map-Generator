/** The site of a castle built into the town wall. */

import { pointInPolygon } from "@/city-editor/generators/geom";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { CASTLE_MOAT_METERS, castleCurtainInset, castleStyleOf, TARGET_AREA } from "./castleProfile";
import { densifyLine, square } from "./castleRings";
import { castleSiting, siteMeanElevation, siteScore } from "./castleSite";

/** At most this share of the walled town is castle (castle overhaul §4.5, C0). */
const CASTLE_TOWN_SHARE = 0.25;

/** Protrusion shares for straddling (3) and outer-wall (2) integrated castle placements. */
const STRADDLING_PROTRUSIONS = [0.45, 0.35, 0.55];

const OUTER_WALL_PROTRUSIONS = [0.88, 0.82, 0.92];

/** Minimum outward step (m) for inner-wall castles so the wall junction segment exceeds wall thickness and avoids width-fold. */
const INNER_WALL_STEP_METERS = 5.5;

/** Minimum segment length (m) on the merged town wall around an integrated castle to prevent width-fold errors. */
const MIN_INTEGRATED_WALL_SEGMENT_METERS = 4.6;

/** Within this the castle's curtain and the town wall are one line. */
const SHARED_WALL_METERS = 0.05;

/**
 * A castle integrated with the town wall (ce-meshless-castle-placement-variants.md §4.2):
 * - `inner-wall` (4): wholly inside the wall circuit with its field-side curtain flush on the wall line.
 * - `outer-wall` (2): projecting outside the wall circuit with its town-side curtain flush on the wall line.
 * - `straddling` (3): astride the wall line, half inside and half outside.
 */
export function integratedVectorCastleSite(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  ring: Point[],
  avoid: VectorPolygon[] = [],
  /** The wall's line round the castle as the town takes it (a sea town's opened on the waterfront), or nothing when
   * the town cannot take that site. */
  accept: (ring: Point[]) => { wall: Point[]; closed: boolean } | undefined = ring => ({ wall: ring, closed: true }),
  mode: "inner-wall" | "outer-wall" | "straddling" = "straddling"
): { site: VectorPolygon; wall: Point[]; closed: boolean } | undefined {
  if (!settings.castle || !doc.site) return undefined;
  const { hub, sizes, angles } = castleSiting(doc, settings);
  const town = { outer: ring, holes: [] },
    townArea = Math.abs(regionArea(town)),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    // Each approach runs on from its inner end to the centre: the castle keeps off that way in too.
    probes = roads.flatMap(road => {
      const end = samplePath(road)
        .map(s => s.point)
        .sort((a, b) => distance(a, hub) - distance(b, hub))[0];
      return distance(end, hub) > 1
        ? [pathSurface({ ...road, id: `${road.id}:probe`, source: curveSource([end, hub], "polyline", false) })]
        : [];
    }),
    waters = allVectorWater(doc),
    nonRiverWaters = (doc.site.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons),
    blocked = [
      ...waters,
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...roads.map(pathSurface),
      ...probes,
      ...Object.values(doc.regions).filter(r => r.kind === "reservation")
    ];
  // Where the ray from the centre along `angle` meets the wall ring, with the outward normal of that wall edge.
  const hitAlong = (angle: number): { reach: number; point: Point; normalAngle: number } | undefined => {
    const d: Point = [Math.cos(angle), Math.sin(angle)];
    let best: { reach: number; point: Point; normalAngle: number } | undefined;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        e: Point = [b[0] - a[0], b[1] - a[1]],
        den = d[0] * e[1] - d[1] * e[0];
      if (Math.abs(den) < 1e-12) continue;
      const w: Point = [a[0] - hub[0], a[1] - hub[1]],
        t = (w[0] * e[1] - w[1] * e[0]) / den,
        u = (w[0] * d[1] - w[1] * d[0]) / den;
      if (t > 0 && u >= 0 && u <= 1 && (!best || t > best.reach)) {
        const len = Math.hypot(e[0], e[1]) || 1;
        // Pick the edge normal pointing outward along the ray `d`.
        let nx = e[1] / len,
          ny = -e[0] / len;
        if (nx * d[0] + ny * d[1] < 0) {
          nx = -nx;
          ny = -ny;
        }
        best = {
          reach: t,
          point: [hub[0] + d[0] * t, hub[1] + d[1] * t],
          normalAngle: Math.atan2(ny, nx)
        };
      }
    }
    return best;
  };
  const halfFrame = doc.frame.extentMeters / 2;
  const candidate = (side: number, param: number, angle: number) => {
    const hit = hitAlong(angle);
    if (!hit) return undefined;
    const inset = castleCurtainInset(doc, settings, true, square([0, 0], side, 0).outer),
      curtainSide = side - 2 * inset;
    if (curtainSide < 12) return undefined;
    let center: Point;
    let orientation: number;
    if (mode === "inner-wall") {
      // Align field-side curtain inside the wall edge, stepping just past wall thickness so the union never width-folds.
      orientation = hit.normalAngle;
      const nx = Math.cos(orientation),
        ny = Math.sin(orientation),
        tx = -ny,
        ty = nx,
        depth = curtainSide / 2 - INNER_WALL_STEP_METERS;
      center = [hit.point[0] - nx * depth + tx * param * side, hit.point[1] - ny * depth + ty * param * side];
      if (distance(center, hub) < side * 0.45) return undefined;
    } else if (mode === "outer-wall") {
      // Align town-side curtain just inside the wall edge so the castle projects cleanly outside.
      orientation = hit.normalAngle;
      const nx = Math.cos(orientation),
        ny = Math.sin(orientation),
        shift = curtainSide * (param - 0.5);
      center = [hit.point[0] + nx * shift, hit.point[1] + ny * shift];
      if (distance(center, hub) < side * 0.6) return undefined;
    } else {
      // Straddling: centre near the wall line along the radial bearing.
      orientation = angle;
      const reach = hit.reach + side * (param - 0.5);
      if (reach < side * 0.6) return undefined;
      center = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach];
    }
    const site = square(center, side, orientation);
    if (site.outer.some(p => Math.abs(p[0]) > halfFrame - 10 || Math.abs(p[1]) > halfFrame - 10)) return undefined;
    let curtain: Point[];
    try {
      curtain = offsetRing(site.outer, -inset);
    } catch {
      return undefined;
    }
    const curtainPoly: VectorPolygon = { outer: curtain, holes: [] };
    // For inner-wall, the field-side margin of `site` outside the wall has no moat; test `curtain` + interior of `site`.
    const testFootprint =
      mode === "inner-wall" ? [curtainPoly, ...regionBoolean([site], [town], "intersection")] : [site];
    if (regionsOverlap(testFootprint, blocked, 1e-5) || regionsOverlap(testFootprint, avoid, 1e-5)) return undefined;
    // The curtain stands partly out of the town so `townSideCurtain` can split field side vs town side cleanly.
    const out = curtain.filter(p => !pointInPolygon(p, ring)).length;
    if (out === 0 || out === curtain.length) return undefined;
    const curtainArea = Math.abs(regionArea(curtainPoly));
    const insideArea = regionBoolean([curtainPoly], [town], "intersection").reduce(
      (sum, p) => sum + Math.abs(regionArea(p)),
      0
    );
    const insideShare = curtainArea > 1e-6 ? insideArea / curtainArea : 0;
    if (mode === "inner-wall" && insideShare < 0.78) return undefined;
    if (mode === "outer-wall" && insideShare > 0.35) return undefined;
    const union = regionBoolean([town], [curtainPoly], "union");
    if (union.length !== 1 || union[0].holes.length || !simpleContour(union[0].outer, true)) return undefined;
    // Ensure the resulting wall never projects into non-river water (sea/lake).
    if (nonRiverWaters.length && regionsOverlap([{ outer: union[0].outer, holes: [] }], nonRiverWaters, 1e-5)) {
      const outsideTown = regionBoolean([{ outer: union[0].outer, holes: [] }], [town], "difference");
      if (regionsOverlap(outsideTown, nonRiverWaters, 1e-5)) return undefined;
    }
    // The wall is carried round the curtain's field side: each corner standing out of the town stays on its line.
    const taken = accept(union[0].outer),
      line = taken && [...taken.wall, ...(taken.closed ? [taken.wall[0]] : [])];
    if (
      !line ||
      line.some((a, i) => i > 0 && distance(a, line[i - 1]) < MIN_INTEGRATED_WALL_SEGMENT_METERS) ||
      curtain.some(
        p =>
          !pointInPolygon(p, ring) &&
          !line.some((a, i) => i > 0 && pointSegmentDistance(p, line[i - 1], a) < SHARED_WALL_METERS)
      )
    )
      return undefined;
    if (!townSideCurtain(curtain, taken!.wall)) return undefined;
    return { site, ...taken! };
  };
  // On natural relief the castle reads the ground, as inside the town (`reserveVectorCastle`): of the sites on the
  // wall line, a stone castle takes the most prominent, a motte the low ground.
  const height = doc.environment?.relief ? vectorTerrain(doc).heightAt : undefined,
    motte = castleStyleOf(settings.castle.style, doc).style === "motte-bailey",
    params =
      mode === "inner-wall"
        ? [0, -0.15, 0.15]
        : mode === "outer-wall"
          ? OUTER_WALL_PROTRUSIONS
          : STRADDLING_PROTRUSIONS;
  const hubElev = height ? height(hub) : 0;
  let overallBest: (NonNullable<ReturnType<typeof candidate>> & { score: number; meanElev: number }) | undefined;
  for (const sz of sizes) {
    if (TARGET_AREA[sz] > townArea * CASTLE_TOWN_SHARE) continue;
    const side = Math.sqrt(TARGET_AREA[sz]);
    let best: (NonNullable<ReturnType<typeof candidate>> & { score: number; meanElev: number }) | undefined;
    for (const param of params)
      for (const angle of angles) {
        const found = candidate(side, param, angle);
        if (!found) continue;
        if (!height) return found;
        const score = siteScore(found.site.outer, side, height, motte, hubElev);
        if (!best || score > best.score)
          best = { ...found, score, meanElev: siteMeanElevation(found.site.outer, height) };
      }
    if (best) {
      const inverted = motte ? best.meanElev < hubElev - 2 : best.meanElev < hubElev;
      if (!inverted) return { site: best.site, wall: best.wall, closed: best.closed };
      if (!overallBest || best.score > overallBest.score) overallBest = best;
    }
  }
  if (overallBest) return { site: overallBest.site, wall: overallBest.wall, closed: overallBest.closed };
  return undefined;
}

/**
 * The town side of an integrated castle's curtain (castle overhaul §4.2): the open line of the curtain inside the
 * town, from where the town wall leaves the curtain to where it meets it again. Undefined when the castle stands
 * clear of the town wall.
 */
export function townSideCurtain(curtain: Point[], wall: Point[]): Point[] | undefined {
  const onWall = (p: Point) =>
    wall.some((a, i) => pointSegmentDistance(p, a, wall[(i + 1) % wall.length]) < SHARED_WALL_METERS);
  const shared = curtain.map(onWall);
  if (!shared.some(Boolean) || shared.every(Boolean)) return undefined;
  const n = curtain.length,
    // The first curtain corner on the town side after a shared one.
    start = shared.findIndex((s, i) => !s && shared[(i + n - 1) % n]),
    run: Point[] = [];
  for (let k = 0; k < n && !shared[(start + k) % n]; k++) run.push(curtain[(start + k) % n]);
  // Where the wall leaves the curtain: its vertex on the curtain's side between a shared corner and the run.
  const junction = (a: Point, b: Point) =>
    wall
      .filter(p => pointSegmentDistance(p, a, b) < SHARED_WALL_METERS && distance(p, b) > SHARED_WALL_METERS)
      .sort((p, q) => distance(p, b) - distance(q, b))[0];
  const before = junction(curtain[(start + n - 1) % n], run[0]),
    after = junction(curtain[(start + run.length) % n], run.at(-1)!);
  if (!before || !after || shared.filter(s => !s).length !== run.length) return undefined;
  return [before, ...run, after];
}

/** A town-side moat ends this far short of the town wall's line, past its half thickness. */
const MOAT_END_CLEARANCE_METERS = 4;

/**
 * The moat of a castle on the town wall (castle overhaul, 2026-11-27): the stretch of the moat ring (between the curtain
 * and the precinct's edge, `buildVectorFeature`) beside the town-side curtain, from where the town wall meets the curtain
 * to where it leaves it, each end drawn back from the town wall. The field side has the town's own ditch, if any.
 */
export function townSideMoat(site: Point[], curtain: Point[], townSide: Point[], wall: Point[]): Point[] | undefined {
  let ring: Point[];
  try {
    ring = offsetRing(site, -(2 + CASTLE_MOAT_METERS / 2));
  } catch {
    return undefined;
  }
  if (ring.length !== curtain.length) return undefined;
  const n = curtain.length,
    index = (p: Point) => curtain.findIndex(q => distance(p, q) < 1e-6),
    // The moat point beside a point on the curtain's side from corner i to corner i + 1.
    beside = (p: Point): Point | undefined => {
      for (let i = 0; i < n; i++) {
        const a = curtain[i],
          b = curtain[(i + 1) % n],
          length = distance(a, b);
        if (pointSegmentDistance(p, a, b) > 0.05 || length < 1e-6) continue;
        const t = distance(a, p) / length,
          c = ring[i],
          d = ring[(i + 1) % n];
        return [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t];
      }
      return undefined;
    };
  const corners = townSide.slice(1, -1).map(index);
  if (corners.some(i => i < 0)) return undefined;
  const first = beside(townSide[0]),
    last = beside(townSide.at(-1)!);
  if (!first || !last) return undefined;
  // Each end is drawn back along the moat until its water keeps its clearance from the town wall's line.
  const clear = (p: Point) =>
      Math.min(...wall.map((a, i) => pointSegmentDistance(p, a, wall[(i + 1) % wall.length]))) >=
      MOAT_END_CLEARANCE_METERS + CASTLE_MOAT_METERS / 2,
    line = densifyLine([first, ...corners.map(i => ring[i]), last], 1),
    from = line.findIndex(clear),
    to = line.length - 1 - [...line].reverse().findIndex(clear);
  if (from < 0 || to - from < 2) return undefined;
  return line
    .slice(from, to + 1)
    .filter((p, i, a) => i === 0 || i === a.length - 1 || corners.some(k => distance(ring[k], p) < 1e-6));
}
