import { placementFootprint } from "@/buildings/placementModels";
import { layoutCultureCemeteryOnSite } from "@/city-editor/generators/cultureCemeteryLayout";
import { nearestOnPolyline, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { civicSizeForPopulation } from "@/city-editor/generators/housing";
import { insetConvexKernel } from "@/city-editor/generators/lotGeometry";
import { makeRng } from "@/city-editor/generators/prng";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import {
  containsRegion,
  offsetSimpleRing,
  regionArea,
  regionBoolean,
  regionsExceed,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { reliefPartHeight } from "@/city-editor/generators/vector/relief";
import { MODERN_BURIAL_PERIODS } from "@/city-editor/generators/wards";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFeature } from "@/city-editor/types/vector/environment";
import type { VectorBurialSite, VectorCivicOptions, VectorPolygon } from "@/city-editor/types/vector/generation";
import { type BurialCultureProfile, getBurialCulturePreset } from "@/data/burialCultures";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { raiseVectorChurchyardFurniture } from "./civicFurniture";
import {
  type CivicPlan,
  type CivicSide,
  civicAngle,
  civicPlans,
  oppositeSide,
  PLAIN_CIVIC_PLAN,
  sideVector
} from "./civicPlan";
import { isNaturalRiverPath } from "./townMoat";
import { MESHLESS_SITE_RIM_METERS } from "./urbanSizing";

const box = (center: Point, width: number, height: number) => ({
  outer: [
    [center[0] - width / 2, center[1] - height / 2],
    [center[0] + width / 2, center[1] - height / 2],
    [center[0] + width / 2, center[1] + height / 2],
    [center[0] - width / 2, center[1] + height / 2]
  ] as Point[],
  holes: [] as Point[][]
});

type CivicOptions = VectorCivicOptions;
/** A capital's least church tier sized as for this population (tier 3, `town-church-large`), and its plaza's widening. */
const CAPITAL_CIVIC_POPULATION = 3000;
const CAPITAL_PLAZA_SCALE = 1.35;
/** The capital's palace or government hall (plan §5.2.5): the town hall with its assembly loggia, in a forecourt. */
export const CIVIC_PALACE_MODEL_ID = "medieval-town-hall";
const PALACE_FORECOURT_METERS = 6;

/** The burial culture a town is generated with, as the mesh editor resolves it (settings, then the FMG descriptor),
 * and where it puts the cemetery: with no culture, beside the church, or away from the town in modern periods. */
export function vectorBurial(
  profile: BurialCultureProfile | undefined,
  period: HistoricalPeriod | undefined
): { profile: BurialCultureProfile; site: VectorBurialSite } {
  const zoning =
    profile?.zoning ?? (period && MODERN_BURIAL_PERIODS.has(period) ? "extramural_sanitary" : "intramural_core");
  return {
    profile: profile ? structuredClone(profile) : getBurialCulturePreset("medieval_parish"),
    site:
      zoning === "riverfront_ghat"
        ? "riverbank"
        : ["extramural_highway", "extramural_sanitary", "topographic_hill", "isolated_highland"].includes(zoning)
          ? "extramural"
          : "churchyard"
  };
}
/** The church's precinct, the plaza and the churchyard stand one lane apart, and that lane is laid between them
 * (`connectVectorCivicCentre`): the street blocks round them laid a lane along each, two lanes side by side in the
 * gap. As wide as the town's lanes. The church precinct's box reaches 2 m past the building, hence the offset. */
const CIVIC_LANE_METERS = 2.4;
const CHURCH_OFFSET_METERS = CIVIC_LANE_METERS + 2;
/** The plaza lane is carried on to a street at most this far beyond the plaza (the plaza stands 8 m off the centre). */
const CIVIC_LANE_REACH_METERS = 16;
/** In a town whose centre lies by a plan of its own the plaza may turn its back on the streets: its lane goes this far. */
const VARIED_LANE_REACH_METERS = 90;

/** Room across a square for its stocks or cross beside the ways over it. */
const LEAST_SQUARE_WIDTH_METERS = 16;
/** A church behind a row of houses stands this far from the square: a house and its yard deep, and the lane before it. */
const CHURCH_APART_METERS = 30;

interface CivicSpec {
  id: string;
  kind: VectorFeature["kind"];
  boundary: VectorPolygon;
  center: Point;
  /** A churchyard's axes: along its gate's side, and away from the gate. */
  axes?: [Point, Point];
}

/** Plaza, church and churchyard around the site centre, from the target population and the plan they are laid by. */
export function vectorCivicLayout(population: number, options: CivicOptions, plan: CivicPlan = PLAIN_CIVIC_PLAN) {
  // Sized by the target population: the map window says nothing about how large the town is.
  const civic = civicSizeForPopulation(options.capital ? Math.max(population, CAPITAL_CIVIC_POPULATION) : population),
    side = civic.plazaSideMeters * (options.capital ? CAPITAL_PLAZA_SCALE : 1),
    church = civic.temple,
    graveDepth = church.tier === 1 ? 20 : church.tier === 2 ? 30 : 40,
    yardLength = Math.max(church.length, 20),
    // The square's sides, of the same area whatever its shape; a village's small square cannot be drawn out long.
    longest = Math.max(1, (side / LEAST_SQUARE_WIDTH_METERS) ** 2),
    ratio = Math.min(longest, Math.max(1 / longest, plan.ratio)),
    width = side * Math.sqrt(ratio),
    depth = side / Math.sqrt(ratio),
    toPlaza = sideVector(plan.plaza),
    toChurch = sideVector(plan.church),
    acrossSide = toChurch[0] !== 0,
    /** Half the square, and half a box, along the way to the church; and across it. */
    half = (w: number, d: number): [number, number] => (acrossSide ? [w / 2, d / 2] : [d / 2, w / 2]),
    across: Point = acrossSide ? [0, 1] : [1, 0],
    at = (origin: Point, along: number, over: number): Point => [
      origin[0] + toChurch[0] * along + across[0] * over,
      origin[1] + toChurch[1] * along + across[1] * over
    ],
    turn = (p: Point): Point =>
      plan.angle
        ? [
            p[0] * Math.cos(plan.angle) - p[1] * Math.sin(plan.angle),
            p[0] * Math.sin(plan.angle) + p[1] * Math.cos(plan.angle)
          ]
        : p,
    turned = (region: VectorPolygon): VectorPolygon =>
      plan.angle ? { outer: region.outer.map(turn), holes: [] } : region;
  const plazaReach = (toPlaza[0] ? width : depth) / 2 + 8,
    plaza: Point = [toPlaza[0] * plazaReach, toPlaza[1] * plazaReach],
    [plazaHalf, plazaSpan] = half(width, depth),
    [churchHalf, churchSpan] = half(church.length, church.width),
    gap = CHURCH_OFFSET_METERS + (plan.apart ? CHURCH_APART_METERS : 0),
    // The churchyard lies past the church's end along the square's side, in line with its front.
    slide = plan.flush ? -plan.yard * Math.max(0, plazaSpan - churchSpan - 2) : 0,
    churchAt = at(plaza, plazaHalf + gap + churchHalf, slide);
  const specs: CivicSpec[] = [];
  if (options.plaza) {
    // Its side away from the church a little shorter, where the plan tapers it.
    const far = plazaSpan * (1 - plan.taper),
      outer = plan.taper
        ? [
            at(plaza, plazaHalf, -plazaSpan),
            at(plaza, plazaHalf, plazaSpan),
            at(plaza, -plazaHalf, far),
            at(plaza, -plazaHalf, -far)
          ]
        : box(plaza, width, depth).outer;
    specs.push({
      id: "feature:civic-plaza",
      kind: "market",
      boundary: turned({ outer: polygonArea(outer) < 0 ? outer.reverse() : outer, holes: [] }),
      center: turn(plaza)
    });
  }
  if (options.temple)
    specs.push({
      id: "feature:civic-church",
      kind: "temple",
      boundary: turned(box(churchAt, church.length + 4, church.width + 4)),
      center: turn(churchAt)
    });
  const hall = (options.palace && placementFootprint(CIVIC_PALACE_MODEL_ID, "low")) || undefined,
    // Across the square from the church, or on its remaining side where the crossroads lie there.
    palaceSide = oppositeSide(plan.church) !== oppositeSide(plan.plaza) ? oppositeSide(plan.church) : plan.plaza,
    toPalace = sideVector(palaceSide),
    palace = hall && {
      along: hall.halfX * 2 + 2 * PALACE_FORECOURT_METERS,
      over: hall.halfZ * 2 + 2 * PALACE_FORECOURT_METERS
    },
    palaceReach = palace && (toPalace[0] ? width : depth) / 2 + CHURCH_OFFSET_METERS + palace.along / 2,
    palaceAt: Point | undefined =
      palaceReach === undefined
        ? undefined
        : [plaza[0] + toPalace[0] * palaceReach, plaza[1] + toPalace[1] * palaceReach],
    // The hall faces west where it stands east of the square.
    palaceAngle = plan.angle + Math.atan2(toPalace[1], toPalace[0]);
  if (palace && palaceAt)
    specs.push({
      id: "feature:civic-palace",
      kind: "palace",
      boundary: turned(
        toPalace[0] ? box(palaceAt, palace.along, palace.over) : box(palaceAt, palace.over, palace.along)
      ),
      center: turn(palaceAt)
    });
  // Every town buries its dead, with or without a church (the mesh editor's `placeCemetery`). A churchyard is laid out
  // with the civic centre; a cemetery outside the town or on a bank is sited later.
  if ((options.burial ?? "churchyard") === "churchyard") {
    // Beside the church, its front in line with the church precinct's, so one lane passes both on the plaza side.
    // A town without a church takes the church's place beside the plaza for it.
    const front = plazaHalf + gap - 2 + yardLength / 2,
      center = options.temple
        ? at(plaza, front, slide + plan.yard * (churchSpan + CHURCH_OFFSET_METERS + graveDepth / 2))
        : at(plaza, front, 0),
      [w, d] = acrossSide ? [yardLength, graveDepth] : [graveDepth, yardLength],
      // From the church into the yard; without one, from the square.
      into: Point = options.temple ? [across[0] * plan.yard, across[1] * plan.yard] : toChurch;
    specs.push({
      id: "feature:civic-cemetery",
      kind: "cemetery",
      boundary: turned(box(center, w, d)),
      center: turn(center),
      ...(plan === PLAIN_CIVIC_PLAN ? {} : { axes: [turn([into[1], -into[0]]), turn(into)] as [Point, Point] })
    });
  }
  const cemetery = { lengthMeters: yardLength, depthMeters: graveDepth };
  return {
    church,
    churchCenter: turn(churchAt),
    churchAngle: plan.angle,
    ...(palaceAt ? { palaceCenter: turn(palaceAt), palaceAngle } : {}),
    specs,
    cemetery,
    // The site sizing has always counted the church building on top of its precinct (the building is a reserved
    // placement inside the reserved precinct); it stays counted so the housing land is unchanged.
    areaM2:
      specs.reduce((n, s) => n + regionArea(s.boundary), 0) +
      (options.temple
        ? (placementFootprint(church.modelId, "low")?.halfX ?? church.length / 2) *
          2 *
          (placementFootprint(church.modelId, "low")?.halfZ ?? church.width / 2) *
          2
        : 0) +
      // A riverbank cemetery is sited in the town later, on land the houses would otherwise take.
      (options.burial === "riverbank" ? cemetery.lengthMeters * cemetery.depthMeters : 0),
    /** Farthest civic corner from the site centre. */
    radiusMeters: Math.max(0, ...specs.flatMap(s => s.boundary.outer.map(p => Math.hypot(p[0], p[1]))))
  };
}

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

type Bounds = { x0: number; x1: number; y0: number; y1: number };
const boundsOf = (polygon: VectorPolygon): Bounds => {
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

/** A civic centre whose ground is already chosen (`townSites.ts`), its buildings turned by the angles given. */
export interface PlacedCivicCentre {
  specs: {
    id: string;
    kind: VectorFeature["kind"];
    boundary: VectorPolygon;
    center: Point;
    /** A churchyard's axes: along its gate's side, and away from the gate. */
    axes?: [Point, Point];
  }[];
  church?: { center: Point; angle: number };
  palace?: { center: Point; angle: number };
}
/** `box` turned by `angle` about its centre. */
const turnedBox = (center: Point, width: number, height: number, angle: number) =>
  angle
    ? {
        outer: box([0, 0], width, height).outer.map(
          ([x, y]): Point => [
            center[0] + x * Math.cos(angle) - y * Math.sin(angle),
            center[1] + x * Math.sin(angle) + y * Math.cos(angle)
          ]
        ),
        holes: [] as Point[][]
      }
    : box(center, width, height);
const facing = (degrees: number) => ((degrees % 360) + 360) % 360;

/** Reserve central civic land before routing or housing. No facility search or city mesh is used. An FMG city or a
 * synthesized site takes it where its roads and water leave room (`vectorCivicOffset`); false when none does. The
 * cemetery is laid or sited whether or not the town has a church. */
export function seedVectorCivicCentre(
  doc: VectorCityDocument,
  options: CivicOptions,
  profile: BurialCultureProfile = getBurialCulturePreset("medieval_parish"),
  placed?: PlacedCivicCentre
): boolean {
  const road = Object.values(doc.paths).find(p => p.role === "road");
  if (!doc.site || !road) return false;
  const chosen = placed ? { plan: PLAIN_CIVIC_PLAN, offset: [0, 0] as Point } : vectorCivicPlan(doc, options);
  if (!chosen) return false;
  const { plan, offset } = chosen,
    laid = vectorCivicLayout(doc.context.targetPopulation ?? 0, options, plan);
  const at = (p: Point): Point => [p[0] + offset[0], p[1] + offset[1]],
    layout = {
      ...laid,
      churchCenter: placed?.church?.center ?? at(laid.churchCenter),
      palaceCenter: placed ? placed.palace?.center : laid.palaceCenter && at(laid.palaceCenter),
      specs:
        placed?.specs ??
        laid.specs.map(s => ({
          ...s,
          center: at(s.center),
          boundary: { outer: s.boundary.outer.map(at), holes: [] as Point[][] }
        }))
    },
    { church, churchCenter } = layout,
    churchAngle = placed ? (placed.church?.angle ?? 0) : laid.churchAngle,
    palaceAngle = placed ? (placed.palace?.angle ?? 0) : (laid.palaceAngle ?? 0),
    specs: (Omit<(typeof layout.specs)[number], "boundary"> & { boundary: VectorPolygon; axes?: [Point, Point] })[] = [
      ...layout.specs
    ];
  const water = allVectorWater(doc);
  // A cemetery outside the town or on a river bank (P6a); the site grows to take one outside it.
  if (options.burial && options.burial !== "churchyard" && options.burial !== "none") {
    const sited = siteVectorCemetery(
      doc,
      options.burial,
      layout.cemetery,
      specs.map(s => s.boundary),
      profile
    );
    if (sited) {
      specs.push({ id: "feature:civic-cemetery", kind: "cemetery", ...sited });
      if (options.burial === "extramural") doc.site.domain = regionBoolean(doc.site.domain, [sited.boundary], "union");
    }
  }
  if (specs.some(s => regionsOverlap([s.boundary], water, 1e-5) || regionsExceed([s.boundary], doc.site!.domain, 1e-5)))
    throw Error("civic-site-space");
  doc.environment ??= { features: {}, hidden: [] };
  for (const s of specs) {
    const access = nearestRoadAnchor(road, s.center),
      target = evaluateAnchor(road, access),
      entrance = nearestOnPolyline(target, [...s.boundary.outer, s.boundary.outer[0]]).point;
    doc.environment.features[s.id] = {
      id: s.id,
      kind: s.kind,
      boundary: s.boundary,
      access,
      entrance,
      connector: [entrance, target],
      pathIds: [],
      placementIds: [],
      pieces:
        s.kind === "market"
          ? [{ id: `${s.id}:ground`, role: "ground", polygon: s.boundary, heightMeters: 0.02, color: "#d9cfba" }]
          : [],
      settings: {
        density: 0,
        heightMeters: church.heightMeters,
        activity: "closed",
        culture: "stone",
        moatWidthMeters: 0
      },
      editPolicy: "editable"
    };
  }
  // The capital's palace or government hall in its forecourt, facing the plaza (plan §5.2.5).
  const palaceFeature = doc.environment.features["feature:civic-palace"];
  if (palaceFeature && layout.palaceCenter) {
    const footprint = placementFootprint(CIVIC_PALACE_MODEL_ID, "low");
    if (!footprint) throw Error("civic-palace-model");
    const site = turnedBox(layout.palaceCenter, footprint.halfX * 2, footprint.halfZ * 2, palaceAngle),
      id = "civic:palace";
    doc.placements[id] = {
      id,
      modelId: CIVIC_PALACE_MODEL_ID,
      position: layout.palaceCenter,
      facingDegrees: facing((palaceAngle * 180) / Math.PI),
      origin: "manual",
      editPolicy: "editable",
      site,
      accesses: [palaceFeature.access],
      appearance: { quality: "low" },
      display: {
        kind: "landmark",
        footprint: [site],
        provenance: "copied",
        note: "The capital's palace or government hall on its plaza; excluded from residential capacity.",
        dwellings: 0
      }
    };
    palaceFeature.placementIds.push(id);
  }
  if (options.temple && (!placed || placed.church)) {
    const f = doc.environment.features["feature:civic-church"],
      // Every tier has a BV model; the site is its measured envelope (west front at -X, as the basilica).
      modelId = church.modelId,
      footprint = placementFootprint(modelId, "low");
    if (!footprint) throw Error("civic-church-model");
    const site = turnedBox(churchCenter, footprint.halfX * 2, footprint.halfZ * 2, churchAngle),
      id = "civic:church";
    doc.placements[id] = {
      id,
      modelId,
      position: churchCenter,
      facingDegrees: facing(180 + (churchAngle * 180) / Math.PI),
      origin: "manual",
      editPolicy: "editable",
      site,
      accesses: [f.access],
      appearance: { quality: "low" },
      display: {
        kind: "landmark",
        footprint: [site],
        provenance: "copied",
        note: `Church (tier ${church.tier}) sized for the population; excluded from residential capacity.`,
        dwellings: 0
      }
    };
    f.placementIds.push(id);
  }
  const cemetery = specs.find(s => s.kind === "cemetery");
  if (cemetery) {
    // The churchyard's gate faces the church, or the plaza's lane where it has no church; a sited cemetery's faces its
    // road (its second axis points away).
    const [x, y] = cemetery.axes ?? [
        [1, 0],
        [0, 1]
      ],
      safe = insetConvexKernel(
        cemetery.boundary.outer,
        cemetery.boundary.outer.map(() => 1.4)
      ),
      center = polygonCentroid(safe),
      roadSide = Math.min(...safe.map(p => (p[0] - center[0]) * y[0] + (p[1] - center[1]) * y[1])),
      gate: Point = cemetery.axes
        ? [center[0] + y[0] * roadSide, center[1] + y[1] * roadSide]
        : options.temple
          ? [center[0], Math.max(...safe.map(p => p[1]))]
          : [Math.max(...safe.map(p => p[0])), center[1]];
    const plan = layoutCultureCemeteryOnSite(
      { water: water.map(p => p.outer), hasTrees: true },
      {
        id: "civic:cemetery",
        version: 1 as const,
        seed: `civic-${doc.recipe.seed}`,
        form: "field" as const,
        boundary: cemetery.boundary.outer,
        courtyards: [],
        parts: [],
        accesses: [],
        trees: [],
        gatePoint: gate,
        burialProfile: profile,
        provenance: "generated" as const,
        locked: false
      },
      safe,
      gate,
      center,
      x,
      y
    );
    doc.environment.landscape = {
      version: 1,
      context: { seed: doc.recipe.seed, burialProfile: profile },
      forest: {
        settings: { version: 1, mode: "legacy", density: "standard" },
        domains: { legacy: [], farmland: [], surroundings: [] },
        farmland: [],
        regionIds: [],
        farmRegionIds: []
      },
      parks: [],
      farmSources: [],
      farms: [],
      cemeteries: [plan],
      trees: []
    };
    // A Christian churchyard's cross and lych-gate (B6b); a yard full of graves keeps neither.
    raiseVectorChurchyardFurniture(doc);
  }
  return true;
}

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

/** Clear of every road surface, the water and the other civic land, by this much. */
const CEMETERY_CLEARANCE_METERS = 3;

/**
 * A cemetery sited by the mesh editor's zoning rules (`wards.ts`) on the meshless site (P6a). Outside the town it
 * lies alongside an approach road (its middle about 25 m from the road) beyond the built-up disc, best some 120 m
 * past the town's edge; a culture that burns its dead on a river bank takes the bank nearest the centre.
 */
function siteVectorCemetery(
  doc: VectorCityDocument,
  site: Exclude<VectorBurialSite, "churchyard">,
  size: { lengthMeters: number; depthMeters: number },
  taken: VectorPolygon[],
  profile: BurialCultureProfile
): { boundary: VectorPolygon; center: Point; axes: [Point, Point] } | undefined {
  const center = doc.site!.center,
    water = allVectorWater(doc),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    blocked = [...roads.map(pathSurface), ...taken],
    half = doc.frame.extentMeters / 2 - 2,
    // The built-up disc: the site as sized for the houses.
    radius = Math.max(
      ...doc.site!.domain.flatMap(p => p.outer).map(p => Math.hypot(p[0] - center[0], p[1] - center[1]))
    ),
    rng = makeRng(`${doc.recipe.seed}:cemetery:${profile.id}`),
    depth = size.depthMeters,
    length = Math.max(size.lengthMeters, site === "extramural" ? 30 : 20);
  const candidates: { boundary: VectorPolygon; center: Point; axes: [Point, Point]; score: number }[] = [];
  const lines = site === "extramural" ? roads : Object.values(doc.paths).filter(isNaturalRiverPath);
  for (const line of lines) {
    const offset =
      site === "extramural"
        ? depth / 2 + 8
        : Math.max(line.width.leftMeters, line.width.rightMeters) + depth / 2 + CEMETERY_CLEARANCE_METERS;
    const samples = samplePath(line).map(s => s.point);
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1],
        b = samples[i],
        span = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (span < 1e-6) continue;
      const u: Point = [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
      for (let t = 0; t < span; t += 10) {
        const p: Point = [a[0] + u[0] * t, a[1] + u[1] * t],
          out = Math.hypot(p[0] - center[0], p[1] - center[1]) - radius;
        if (site === "extramural" ? out < depth || out > 260 : out > -depth) continue;
        for (const side of [1, -1]) {
          const v: Point = [-u[1] * side, u[0] * side],
            c: Point = [p[0] + v[0] * offset, p[1] + v[1] * offset],
            corner = (du: number, dv: number): Point => [c[0] + u[0] * du + v[0] * dv, c[1] + u[1] * du + v[1] * dv],
            rect = (grow: number) => [
              corner(-length / 2 - grow, -depth / 2 - grow),
              corner(length / 2 + grow, -depth / 2 - grow),
              corner(length / 2 + grow, depth / 2 + grow),
              corner(-length / 2 - grow, depth / 2 + grow)
            ],
            outer = rect(0);
          if (outer.some(q => Math.abs(q[0]) > half || Math.abs(q[1]) > half)) continue;
          const ccw = (ring: Point[]) => (polygonArea(ring) < 0 ? ring.reverse() : ring),
            boundary: VectorPolygon = { outer: ccw(outer), holes: [] },
            grown: VectorPolygon = { outer: ccw(rect(CEMETERY_CLEARANCE_METERS)), holes: [] },
            wet = (regions: VectorPolygon[]) => regionsOverlap([grown], regions, 1e-5);
          if (wet(water) || wet(blocked)) continue;
          if (
            site === "extramural"
              ? regionsOverlap([boundary], doc.site!.domain, 1e-5)
              : regionsExceed([boundary], doc.site!.domain, 1e-5)
          )
            continue;
          // The mesh editor's scores: near the gate road some 120 m out, or the bank nearest the centre.
          const score =
            site === "extramural"
              ? 30 / (1 + Math.abs(out - 120) / 60) +
                (profile.zoning === "topographic_hill" || profile.zoning === "isolated_highland" ? out * 0.2 : 0) +
                rng() * 10
              : -Math.hypot(c[0] - center[0], c[1] - center[1]) + rng() * 10;
          candidates.push({ boundary, center: c, axes: [u, v], score });
        }
      }
    }
  }
  return candidates.sort((x, y) => y.score - x.score)[0];
}
