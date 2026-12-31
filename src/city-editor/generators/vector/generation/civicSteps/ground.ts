import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { type CivicPlan, civicPlans, PLAIN_CIVIC_PLAN } from "@/city-editor/generators/vector/generation/civicPlan";
import { MESHLESS_SITE_RIM_METERS } from "@/city-editor/generators/vector/generation/urbanSizing";
import { offsetSimpleRing, regionsExceed, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type CivicOptions, vectorCivicLayout } from "./layout";

/** The direction of the widest road where it comes to the site's centre: the town's main street follows it in. */
function mainRoadDirection(doc: VectorCityDocument): Point | undefined {
  const centre = doc.site!.center;
  let best: { width: number; near: number; direction: Point } | undefined;
  for (const road of Object.values(doc.paths)) {
    if (road.role !== "road") continue;
    const line = samplePath(road).map(s => s.point),
      hit = nearestOnPolyline(centre, line),
      a = line[hit.segIndex],
      b = line[hit.segIndex + 1],
      width = road.width.leftMeters + road.width.rightMeters;
    // An approach that stops short of the centre is carried on straight to it.
    const direction: Point =
      hit.dist > 8 ? [centre[0] - hit.point[0], centre[1] - hit.point[1]] : [b[0] - a[0], b[1] - a[1]];
    if (Math.hypot(direction[0], direction[1]) < 1e-6) continue;
    if (!best || width > best.width + 0.01 || (Math.abs(width - best.width) <= 0.01 && hit.dist < best.near - 0.01))
      best = { width, near: hit.dist, direction };
  }
  return best?.direction;
}

/** The farthest a varied centre may stand from the meeting of the roads beyond where the plain one would. */
const CIVIC_PLAN_DETOUR_METERS = 40;

/**
 * The plan of a town's civic centre and, on a site whose roads and water were not laid round it, its offset. A varied
 * town (`options.varied`) takes the first plan of its seed that its ground holds, else the plain one; any other town
 * has the plain one. Undefined: no room.
 */
export function vectorCivicPlan(
  doc: VectorCityDocument,
  options: CivicOptions
): { plan: CivicPlan; offset: Point } | undefined {
  const population = doc.context.targetPopulation ?? 0,
    boundaries = (plan: CivicPlan) => vectorCivicLayout(population, options, plan).specs.map(s => s.boundary),
    moved = doc.site!.kind === "fmg",
    plain = boundaries(PLAIN_CIVIC_PLAN),
    plainOffset = moved && plain.length ? vectorCivicOffset(doc, plain) : ([0, 0] as Point),
    centre = doc.site!.center,
    away = (p: Point) => Math.hypot(p[0] - centre[0], p[1] - centre[1]);
  if (options.varied) {
    const water = allVectorWater(doc);
    const farthest = (ground: readonly VectorPolygon[]) =>
        Math.max(0, ...ground.flatMap(g => g.outer.map(p => Math.hypot(p[0], p[1])))),
      compact = options.varied === "compact";
    for (const plan of civicPlans(doc.recipe.seed, mainRoadDirection(doc), compact ? 24 : 6)) {
      const ground = boundaries(plan);
      if (compact && farthest(ground) > farthest(plain)) continue;
      if (moved) {
        const offset = vectorCivicOffset(doc, ground, plan.angle);
        if (offset && (!plainOffset || away(offset) <= away(plainOffset) + CIVIC_PLAN_DETOUR_METERS))
          return { plan, offset };
      } else if (
        !regionsOverlap(
          ground.map(b => ({ outer: offsetSimpleRing(b.outer, CIVIC_CLEARANCE_METERS) ?? b.outer, holes: [] })),
          water,
          1e-5
        ) &&
        !regionsExceed(ground, doc.site!.domain, 1e-5)
      )
        return { plan, offset: [0, 0] };
    }
  }
  return plainOffset && { plan: PLAIN_CIVIC_PLAN, offset: plainOffset };
}

/** The civic land keeps this far off a road's surface, a fixed placement and the water on a site laid without it. */
const CIVIC_CLEARANCE_METERS = 1.5;

/** Spacing of the offsets tried for the civic centre on such a site, and of the raster that screens them. */
const CIVIC_OFFSET_STEP_METERS = 2;

const CIVIC_RASTER_METERS = 1;

export type Bounds = { x0: number; x1: number; y0: number; y1: number };

export const boundsOf = (polygon: VectorPolygon): Bounds => {
  const xs = polygon.outer.map(p => p[0]),
    ys = polygon.outer.map(p => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

const boxPolygon = ({ x0, x1, y0, y1 }: Bounds): VectorPolygon => ({
  outer: [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1]
  ],
  holes: []
});

/**
 * A summed count of the raster cells whose centres lie inside `polygons` (even-odd over each polygon's rings), on a
 * square grid from `origin`; `count` gives the cells inside a box.
 */
function rasterCount(polygons: readonly VectorPolygon[], origin: Point, cells: number) {
  const inside = new Uint8Array(cells * cells),
    size = CIVIC_RASTER_METERS;
  for (const polygon of polygons) {
    const rings = [polygon.outer, ...polygon.holes],
      box = boundsOf(polygon),
      j0 = Math.max(0, Math.ceil((box.y0 - origin[1]) / size - 0.5)),
      j1 = Math.min(cells - 1, Math.floor((box.y1 - origin[1]) / size - 0.5));
    for (let j = j0; j <= j1; j++) {
      const y = origin[1] + (j + 0.5) * size,
        xs: number[] = [];
      for (const ring of rings)
        for (let k = 0; k < ring.length; k++) {
          const p = ring[k],
            q = ring[(k + 1) % ring.length];
          if (p[1] > y !== q[1] > y) xs.push(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
        }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - origin[0]) / size - 0.5)),
          i1 = Math.min(cells - 1, Math.floor((xs[k + 1] - origin[0]) / size - 0.5));
        for (let i = i0; i <= i1; i++) inside[j * cells + i] = 1;
      }
    }
  }
  const sum = new Int32Array((cells + 1) * (cells + 1));
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++)
      sum[(j + 1) * (cells + 1) + i + 1] =
        inside[j * cells + i] +
        sum[j * (cells + 1) + i + 1] +
        sum[(j + 1) * (cells + 1) + i] -
        sum[j * (cells + 1) + i];
  /** Cells inside, of those whose centres lie in the box (clamped to the grid). */
  return (box: Bounds) => {
    const i0 = Math.max(0, Math.ceil((box.x0 - origin[0]) / size - 0.5)),
      i1 = Math.min(cells - 1, Math.floor((box.x1 - origin[0]) / size - 0.5)),
      j0 = Math.max(0, Math.ceil((box.y0 - origin[1]) / size - 0.5)),
      j1 = Math.min(cells - 1, Math.floor((box.y1 - origin[1]) / size - 0.5));
    if (i1 < i0 || j1 < j0) return 0;
    const w = cells + 1;
    return sum[(j1 + 1) * w + i1 + 1] - sum[j0 * w + i1 + 1] - sum[(j1 + 1) * w + i0] + sum[j0 * w + i0];
  };
}

/**
 * Where the civic centre stands on a site whose roads and water were not laid round it: an FMG city, or a standalone
 * town synthesized through a descriptor (a coast, two rivers, P9d). The layout is moved as a whole, its precincts
 * kept as `vectorCivicLayout` sets them, to the offset nearest the site centre (the meeting of its roads) where no
 * precinct meets a road or a fixed placement, and all stand inside the site's rim and as far from the water (a coast's
 * town wall and quay stand along it). A 1 m raster screens the offsets; the one taken is checked on the exact
 * outlines. None: no room.
 */
export function vectorCivicOffset(
  doc: VectorCityDocument,
  turnedBoundaries: readonly VectorPolygon[],
  /** The precincts are boxes turned by this much: the search runs on the site turned back by it. */
  angle = 0
): Point | undefined {
  if (!doc.site || !turnedBoundaries.length) return undefined;
  const turn = (by: number) => {
      const c = Math.cos(by),
        s = Math.sin(by);
      return (p: Point): Point => (by ? [p[0] * c - p[1] * s, p[0] * s + p[1] * c] : p);
    },
    back = turn(-angle),
    upright = (g: VectorPolygon): VectorPolygon =>
      angle ? { outer: g.outer.map(back), holes: g.holes.map(h => h.map(back)) } : g,
    boundaries = turnedBoundaries.map(upright),
    site = { center: back(doc.site.center), domain: doc.site.domain.map(upright) };
  const centre = site.center,
    blocked = [
      ...Object.values(doc.paths)
        .filter(p => p.role === "road")
        .map(pathSurface),
      ...Object.values(doc.placements).map(p => p.site)
    ].map(upright),
    water = allVectorWater(doc).map(upright),
    reach = Math.max(...site.domain.flatMap(d => d.outer.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1])))),
    // The precincts round the layout's origin, kept clear of the obstacles (screened a raster cell wider, so a sliver
    // between cell centres is not missed), and clear of the site's rim, where no lot is laid.
    clear = boundaries.map(boundsOf).map(b => ({
      grown: grow(b, CIVIC_CLEARANCE_METERS),
      rimmed: grow(b, MESHLESS_SITE_RIM_METERS)
    })),
    span = Math.max(...clear.flatMap(c => [c.rimmed.x0, c.rimmed.x1, c.rimmed.y0, c.rimmed.y1].map(Math.abs))),
    origin: Point = [centre[0] - reach - span, centre[1] - reach - span],
    cells = Math.ceil((2 * (reach + span)) / CIVIC_RASTER_METERS),
    obstacles = rasterCount(blocked, origin, cells),
    wet = rasterCount(water, origin, cells),
    land = rasterCount(site.domain, origin, cells),
    moved = (b: Bounds, d: Point): Bounds => ({ x0: b.x0 + d[0], x1: b.x1 + d[0], y0: b.y0 + d[1], y1: b.y1 + d[1] }),
    cellsIn = (b: Bounds) =>
      (Math.floor((b.x1 - origin[0]) / CIVIC_RASTER_METERS - 0.5) -
        Math.ceil((b.x0 - origin[0]) / CIVIC_RASTER_METERS - 0.5) +
        1) *
      (Math.floor((b.y1 - origin[1]) / CIVIC_RASTER_METERS - 0.5) -
        Math.ceil((b.y0 - origin[1]) / CIVIC_RASTER_METERS - 0.5) +
        1),
    candidates: Point[] = [];
  for (let x = -reach; x <= reach; x += CIVIC_OFFSET_STEP_METERS)
    for (let y = -reach; y <= reach; y += CIVIC_OFFSET_STEP_METERS)
      if (Math.hypot(x, y) <= reach) candidates.push([centre[0] + x, centre[1] + y]);
  candidates.sort(
    (a, b) => Math.hypot(a[0] - centre[0], a[1] - centre[1]) - Math.hypot(b[0] - centre[0], b[1] - centre[1])
  );
  for (const offset of candidates) {
    if (clear.some(c => obstacles(grow(moved(c.grown, offset), CIVIC_RASTER_METERS)) > 0)) continue;
    if (clear.some(c => land(moved(c.rimmed, offset)) < cellsIn(moved(c.rimmed, offset)))) continue;
    if (clear.some(c => wet(moved(c.rimmed, offset)) > 0)) continue;
    const grown = clear.map(c => boxPolygon(moved(c.grown, offset))),
      rimmed = clear.map(c => boxPolygon(moved(c.rimmed, offset)));
    if (regionsOverlap(grown, blocked, 1e-5) || regionsOverlap(rimmed, water, 1e-5)) continue;
    if (regionsExceed(rimmed, site.domain, 1e-5)) continue;
    return turn(angle)(offset);
  }
  return undefined;
}

const grow = (b: Bounds, by: number): Bounds => ({ x0: b.x0 - by, x1: b.x1 + by, y0: b.y0 - by, y1: b.y1 + by });
