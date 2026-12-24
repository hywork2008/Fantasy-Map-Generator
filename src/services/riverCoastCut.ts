/**
 * Rivers end at the drawn coast (docs/plan/fmg-harbour-model.md §5 G2, stage H2).
 *
 * FMG's river path runs on into the ocean cell it drains to, so the physical river polygon,
 * its crossings and City Editor's banks reach past the drawn coastline into the sea: bridges
 * were planned on open water and estuary towns measured against water that the map draws as
 * sea. On maps generated with `world.options.riverMouthAtCoast`, the meandered river is cut
 * where its (Catmull-Rom, α 0.1) centreline last leaves the drawn land before the sea; past
 * that point the water is the sea. Maps without the option keep their geometry unchanged.
 */
import type { WorldContext } from "@/context/worldContext";
import type { River } from "@/types/models";
import { drawnFeatureShape, type FractalizedShape, sampleCoastlineShape } from "@/utils/coastlineFractal";
import { physicalRiverWidth, riverDisplayOffset } from "@/utils/riverShape";
import { catmullRomRiverCubics, evaluateRiverCubic, type RiverCubic } from "./riverCurveGeometry";

type World = Readonly<WorldContext>;
type Meandered = [number, number, number][];

/** Same centreline curve as the drawn river (SVG/WebGL) and the physical axis. */
const RIVER_CURVE_ALPHA = 0.1;
/** Samples per cubic when looking for the coast crossing, refined by bisection afterwards. */
const SAMPLES_PER_CUBIC = 32;
const BISECTION_STEPS = 24;
/** Widening (map units) of the box around the searched cubics. */
const HULL_MARGIN = 1e-6;

export function riverMouthAtCoast(world: World): boolean {
  return world.options?.riverMouthAtCoast === true;
}

interface Box {
  minX: number;
  minY: number;
  maxY: number;
}

/**
 * The edges of a ring (x, y of both ends in turn) that a ray to +x can cross from some point of `box`: a continent's
 * ring holds tens of thousands, a river mouth sees a handful.
 */
function ringEdgesNear(ring: readonly (readonly number[])[], box: Box): number[] {
  const edges: number[] = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > box.maxY && b[1] > box.maxY) continue;
    if (a[1] < box.minY && b[1] < box.minY) continue;
    if (a[0] < box.minX && b[0] < box.minX) continue;
    edges.push(a[0], a[1], b[0], b[1]);
  }
  return edges;
}

/** Even-odd test of a point over `ringEdgesNear` edges. */
function insideEdges(p: readonly number[], edges: readonly number[]): boolean {
  const x = p[0],
    y = p[1];
  let inside = false;
  for (let k = 0; k < edges.length; k += 4) {
    const ax = edges[k],
      ay = edges[k + 1],
      bx = edges[k + 2],
      by = edges[k + 3];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** Drawn coast shapes depend on the pinned harbour edges; re-derive them when the ports change. */
const shapeCache = new WeakMap<object, { key: string; shapes: Map<number, FractalizedShape | null> }>();
function coastShape(world: World, featureId: number): FractalizedShape | null {
  const { pack } = world;
  const ports: number[] = [];
  if (world.options?.portCoastPlacement === "pinned")
    for (const burg of pack.burgs ?? []) if (burg?.i && !burg.removed && burg.port) ports.push(burg.cell);
  const key = `${world.options?.portCoastPlacement ?? ""}|${ports.join(",")}`;
  let entry = shapeCache.get(pack);
  if (!entry || entry.key !== key) {
    entry = { key, shapes: new Map() };
    shapeCache.set(pack, entry);
  }
  if (!entry.shapes.has(featureId)) {
    const feature = pack.features[featureId];
    entry.shapes.set(featureId, feature?.vertices?.length ? drawnFeatureShape(world, feature) : null);
  }
  return entry.shapes.get(featureId) ?? null;
}

export interface RiverCoastCut {
  /** Index of the cubic (= meandered segment) holding the cut. */
  segment: number;
  t: number;
  point: [number, number];
  /** The river's centreline cubics (one per meandered segment). */
  cubics: RiverCubic[];
}

/**
 * Where the river's centreline last leaves the drawn land before its ocean mouth cell, or null
 * when the river does not drain to the ocean, never leaves the drawn land, or the option is off.
 */
export function findRiverCoastCut(world: World, river: Readonly<River>, meandered: Meandered): RiverCoastCut | null {
  if (!riverMouthAtCoast(world) || meandered.length < 2) return null;
  const { cells, features } = world.pack;
  const path = river.cells ?? [];
  const last = path.at(-1);
  if (last === undefined || last < 0 || !(cells.h[last] < 20) || features[cells.f[last]]?.type !== "ocean") return null;
  let mouth = -1;
  for (let i = path.length - 2; i >= 0; i--)
    if (path[i] >= 0 && cells.h[path[i]] >= 20) {
      mouth = path[i];
      break;
    }
  if (mouth < 0) return null;
  const shape = coastShape(world, cells.f[mouth]);
  if (!shape) return null;

  const cubics = catmullRomRiverCubics(
    meandered.map(p => [p[0], p[1]] as const),
    RIVER_CURVE_ALPHA
  );
  if (!cubics || cubics.length !== meandered.length - 1) return null;

  // Search the reach between the mouth cell and the ocean cell, padded by one cell spacing.
  const spacing = Math.sqrt((world.graphWidth * world.graphHeight) / Math.max(1, cells.i.length));
  const [mx, my] = cells.p[mouth],
    [ox, oy] = cells.p[last];
  const bounds = {
    minX: Math.min(mx, ox) - spacing,
    maxX: Math.max(mx, ox) + spacing,
    minY: Math.min(my, oy) - spacing,
    maxY: Math.max(my, oy) + spacing
  };
  const ring = sampleCoastlineShape(shape, spacing / 5000, bounds);
  if (ring.length < 3) return null;
  const within = (c: RiverCubic) =>
    c.some(p => p[0] >= bounds.minX && p[0] <= bounds.maxX && p[1] >= bounds.minY && p[1] <= bounds.maxY);
  // A cubic stays in the hull of its control points; the margin covers rounding.
  const reach: Box = { minX: Infinity, minY: Infinity, maxY: -Infinity };
  for (const cubic of cubics)
    if (within(cubic))
      for (const p of cubic) {
        reach.minX = Math.min(reach.minX, p[0] - HULL_MARGIN);
        reach.minY = Math.min(reach.minY, p[1] - HULL_MARGIN);
        reach.maxY = Math.max(reach.maxY, p[1] + HULL_MARGIN);
      }
  const edges = ringEdgesNear(ring, reach);
  const onLand = (c: RiverCubic, t: number) => insideEdges(evaluateRiverCubic(c, t).point, edges);

  // Walk downstream-to-upstream: the first land sample marks the last exit to the sea.
  let entered = false;
  let sea: { segment: number; t: number } | null = null;
  for (let segment = cubics.length - 1; segment >= 0; segment--) {
    const cubic = cubics[segment];
    if (!within(cubic)) {
      if (entered) break;
      continue;
    }
    entered = true;
    for (let k = SAMPLES_PER_CUBIC; k >= 0; k--) {
      const t = k / SAMPLES_PER_CUBIC;
      if (!onLand(cubic, t)) {
        sea = { segment, t };
        continue;
      }
      // The river mouth itself is on the drawn land: nothing to cut.
      if (!sea) return null;
      // Bisect between this land sample and the next sea sample (possibly t=0 of the next cubic).
      let [seg, lo, hi] = sea.segment === segment ? [segment, t, sea.t] : [sea.segment, 0, sea.t];
      if (sea.segment !== segment && !onLand(cubics[seg], 0)) [seg, lo, hi] = [segment, t, 1];
      for (let step = 0; step < BISECTION_STEPS; step++) {
        const mid = (lo + hi) / 2;
        if (onLand(cubics[seg], mid)) lo = mid;
        else hi = mid;
      }
      const point = evaluateRiverCubic(cubics[seg], hi).point;
      return { segment: seg, t: hi, point: [point[0], point[1]], cubics };
    }
  }
  return null;
}

/** The part of a cubic Bézier for parameters [0, t] (de Casteljau). */
function cubicHead(c: RiverCubic, t: number): RiverCubic {
  const lerp = (a: readonly number[], b: readonly number[]): [number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t
  ];
  const p01 = lerp(c[0], c[1]),
    p12 = lerp(c[1], c[2]),
    p23 = lerp(c[2], c[3]);
  const p012 = lerp(p01, p12),
    p123 = lerp(p12, p23);
  return [[c[0][0], c[0][1]], p01, p012, lerp(p012, p123)];
}

/** Below this parameter the cut is at the segment's start point and the stub is dropped. */
const MIN_CUT_T = 1e-6;

export interface RiverCenterline {
  /** Meandered points up to the coast: the last one is the cut (flux of the dropped next point). */
  points: Meandered;
  /** Catmull-Rom cubics of the uncut river, the last one split at the cut: exactly the drawn curve
   * up to the coast. In the caller's units (`scale` × map units). Null when the curve cannot be built. */
  cubics: RiverCubic[] | null;
  cut: RiverCoastCut | null;
  /**
   * Where the kept line ends inside the original segment `segment` (between meandered points
   * `segment` and `segment + 1`): curve parameter and arc-length fraction. The last kept point
   * stands there, so its width is the original width interpolated by `arcFraction` (not the width
   * of the dropped point `segment + 1`, which would widen the last reach). Null without a cut.
   */
  end: { segment: number; t: number; arcFraction: number } | null;
}

/**
 * Water the physical river keeps past the coast cut, in river widths. A bank meets an oblique coast
 * downstream of the centreline (by up to width/2 · tan θ), so cutting the water exactly at the
 * centreline would turn the land between that bank's end and the coast into a bank-less corner and
 * lose the estuary's joint river/coast sites. The kept stretch lies over the drawn sea; it never
 * carries a road crossing (crossings use the exact cut).
 */
const SEAWARD_WIDTHS = 2;

/** Physical width (map units) at meandered point `index`, by the shared FMG width rules. */
function widthAt(river: Readonly<River>, meandered: Meandered, index: number): number {
  let flux = 0;
  for (let i = 0; i <= index && i < meandered.length; i++) flux = Math.max(flux, meandered[i][2]);
  return physicalRiverWidth(
    riverDisplayOffset({
      flux,
      pointIndex: index,
      widthFactor: river.widthFactor ?? 1,
      startingWidth: river.sourceWidth ?? 0.1
    })
  );
}

/** Arc length of a cubic over [0, t] as a fraction of its whole length (sampled). */
function arcFraction(cubic: RiverCubic, t: number): number {
  const steps = SAMPLES_PER_CUBIC * 4;
  let total = 0,
    head = 0;
  let previous = evaluateRiverCubic(cubic, 0).point;
  for (let k = 1; k <= steps; k++) {
    const u = k / steps;
    const point = evaluateRiverCubic(cubic, u).point;
    const step = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
    total += step;
    if (u <= t) head += step;
    else if (u - 1 / steps < t) head += step * (t - (u - 1 / steps)) * steps;
    previous = point;
  }
  return total > 0 ? Math.min(1, head / total) : t;
}

/** Advance a curve position by `distance` (map units) along the cubics, stopping at the river's end. */
function advance(cubics: readonly RiverCubic[], from: { segment: number; t: number }, distance: number) {
  const steps = SAMPLES_PER_CUBIC * 4;
  let { segment, t } = from;
  let previous = evaluateRiverCubic(cubics[segment], t).point;
  let left = distance;
  while (left > 0) {
    const next = Math.min(1, t + 1 / steps);
    const point = evaluateRiverCubic(cubics[segment], next).point;
    const step = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
    if (step >= left && step > 0) return { segment, t: t + ((next - t) * left) / step };
    left -= step;
    previous = point;
    t = next;
    if (t >= 1) {
      if (segment === cubics.length - 1) return { segment, t: 1 };
      segment++;
      t = 0;
    }
  }
  return { segment, t };
}

/**
 * The river's centreline ending at the drawn coast. The curve is built on the uncut points and
 * then split, so it follows the drawn river exactly to the coast (rebuilding a Catmull-Rom curve
 * through a new end point would bend the last reach and can fold a wide river's banks).
 * `seaward` keeps SEAWARD_WIDTHS river widths past the coast (the physical water and City
 * Editor's banks); without it the line stops exactly at the coast (road crossings).
 */
export function riverCenterline(
  world: World,
  river: Readonly<River>,
  meandered: Meandered,
  alpha = RIVER_CURVE_ALPHA,
  scale = 1,
  seaward = true
): RiverCenterline {
  const cubics = catmullRomRiverCubics(
    meandered.map(p => [p[0] * scale, p[1] * scale] as const),
    alpha
  );
  const cut = alpha === RIVER_CURVE_ALPHA ? findRiverCoastCut(world, river, meandered) : null;
  if (!cut || !cubics || cubics.length !== meandered.length - 1)
    return { points: meandered, cubics, cut: null, end: null };
  let end: { segment: number; t: number } = cut;
  if (seaward) {
    const extended = advance(cut.cubics, cut, SEAWARD_WIDTHS * widthAt(river, meandered, cut.segment + 1));
    // Past the river's own end there is nothing to cut.
    if (extended.segment === cut.cubics.length - 1 && extended.t >= 1)
      return { points: meandered, cubics, cut: null, end: null };
    end = extended;
  }
  const point = evaluateRiverCubic(cut.cubics[end.segment], end.t).point;
  const kept = meandered.slice(0, end.segment + 1);
  const head = cubics.slice(0, end.segment);
  if (end.t > MIN_CUT_T) {
    kept.push([point[0], point[1], meandered[end.segment + 1][2]]);
    head.push(cubicHead(cubics[end.segment], end.t));
  }
  if (kept.length < 2) return { points: meandered, cubics, cut: null, end: null };
  if (end.t <= MIN_CUT_T) return { points: kept, cubics: head, cut, end: null };
  return { points: kept, cubics: head, cut, end: { ...end, arcFraction: arcFraction(cut.cubics[end.segment], end.t) } };
}

/** The meandered river ending at the drawn coast plus its seaward stretch (unchanged without a cut). */
export function cutRiverAtCoast(world: World, river: Readonly<River>, meandered: Meandered): Meandered {
  return riverCenterline(world, river, meandered).points;
}
