import { elevationRotationDegrees, presetAmplitude } from "@/city-editor/generators/elevationPreset";
import { makeRng } from "@/city-editor/generators/prng";
import { isPointTerrainPart, partHeightAt } from "@/city-editor/generators/terrainField/parts";
import { templateParts } from "@/city-editor/generators/terrainField/templates";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortReliefClass, FortTerrainArchetype } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { PointTerrainPart, TerrainTemplateId } from "@/city-editor/types/terrain";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type {
  VectorEarthwork,
  VectorRelief,
  VectorReliefCastleLandformPart,
  VectorReliefLatticePart,
  VectorReliefPart,
  VectorReliefPresetPart
} from "@/city-editor/types/vector/relief";
import { vectorTownExtent } from "./generation/townExtent";
import { samplePath } from "./geometry/sampling";
import { resolveFortTerrainArchetype } from "./terrain/fortTerrainArchetypes";
import { rockMassHeight } from "./terrain/rockMass";
import { scarpHeight } from "./terrain/scarp";
import type { StrongholdBlueprint } from "./terrain/strongholdBlueprint";
import { buildStrongholdRelief } from "./terrain/strongholdRelief";

/** A fort's curtain radius when its caller does not size it: a small castle's. */
const DEFAULT_FORT_CASTLE_RADIUS_METERS = 32;

/** Natural relief of a meshless city (docs/plan/ce-meshless-natural-relief.md §4.2, §6.2). */

const smoothstep = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

function presetHeight(part: VectorReliefPresetPart, point: Point): number {
  const dx = point[0] - part.center[0],
    dy = point[1] - part.center[1],
    cos = Math.cos(part.azimuthRadians),
    sin = Math.sin(part.azimuthRadians),
    half = Math.max(1, part.halfMeters),
    a = part.amplitudeMeters;
  if (part.preset === "slope") {
    // High ground upslope, easing into level land at both ends of the span.
    const along = (dx * cos + dy * sin) / half;
    return a * (1 - smoothstep((along + 1) / 2));
  }
  if (part.preset === "dome" || part.preset === "basin") {
    const t = Math.min(1, Math.hypot(dx, dy) / (half * Math.SQRT2)),
      bell = (1 + Math.cos(Math.PI * t)) / 2;
    return part.preset === "dome" ? a * bell : a * (1 - bell);
  }
  // A valley: low along the axis, its sides rising and rounding off.
  const across = Math.abs(dx * -sin + dy * cos) / half;
  return a * smoothstep(across);
}

function cubicCatmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}

/** Catmull–Rom across the lattice, so the coarse points leave no creases. Outside, the edge is repeated. */
function latticeHeight(part: VectorReliefLatticePart, point: Point): number {
  const cols = part.columns;
  const rows = part.rows;
  const elev = part.elevationsMeters;
  const x = (point[0] - part.origin[0]) / part.spacingMeters;
  const y = (point[1] - part.origin[1]) / part.spacingMeters;
  const cx = Math.max(0, Math.min(cols - 1, x));
  const cy = Math.max(0, Math.min(rows - 1, y));
  const x0 = Math.min(cols - 2, Math.floor(cx));
  const y0 = Math.min(rows - 2, Math.floor(cy));
  const tx = cx - x0;
  const ty = cy - y0;

  const maxC = cols - 1;
  const maxR = rows - 1;
  const c0 = Math.max(0, x0 - 1);
  const c1 = x0;
  const c2 = Math.min(x0 + 1, maxC);
  const c3 = Math.min(x0 + 2, maxC);
  const r0 = Math.max(0, y0 - 1);
  const r1 = y0;
  const r2 = Math.min(y0 + 1, maxR);
  const r3 = Math.min(y0 + 2, maxR);

  const o0 = r0 * cols;
  const o1 = r1 * cols;
  const o2 = r2 * cols;
  const o3 = r3 * cols;

  const row0 = cubicCatmullRom(elev[o0 + c0], elev[o0 + c1], elev[o0 + c2], elev[o0 + c3], tx);
  const n00 = elev[o1 + c1];
  const n10 = elev[o1 + c2];
  const row1 = cubicCatmullRom(elev[o1 + c0], n00, n10, elev[o1 + c3], tx);
  const n01 = elev[o2 + c1];
  const n11 = elev[o2 + c2];
  const row2 = cubicCatmullRom(elev[o2 + c0], n01, n11, elev[o2 + c3], tx);
  const row3 = cubicCatmullRom(elev[o3 + c0], elev[o3 + c1], elev[o3 + c2], elev[o3 + c3], tx);

  // Clamp to the four nearest points so the spline never overshoots into a pit or a spike.
  const lo = Math.min(n00, n10, n01, n11);
  const hi = Math.max(n00, n10, n01, n11);
  return Math.max(lo, Math.min(hi, cubicCatmullRom(row0, row1, row2, row3, ty)));
}

function castleLandformHeight(part: VectorReliefCastleLandformPart, point: Point): number {
  const body = castleLandformBodyHeight(part, point);
  return part.front ? Math.max(body, castleLandformFrontHeight(part, part.front, point)) : body;
}

/** Distance from `point` to the landform's summit plateau: 0 on it. */
function castleSummitDistance(part: VectorReliefCastleLandformPart, point: Point): number {
  if (part.summitPolygon && part.summitPolygon.length >= 3) {
    if (pointInRing(point, part.summitPolygon)) return 0;
    return distanceToLine(point, part.summitPolygon, true);
  }
  return Math.max(0, Math.hypot(point[0] - part.center[0], point[1] - part.center[1]) - part.summitRadiusMeters);
}

/**
 * The level ground before a castle's gate (fort approach consistency §6): at the summit's height along the approach
 * axis for `lengthMeters` beyond the gate's side (`origin`; the summit's edge where absent), then falling to the foot
 * over what is left of the foot's span; to either side it falls as the landform's flanks do (a crag's as cliffs).
 */
function castleLandformFrontHeight(
  part: VectorReliefCastleLandformPart,
  front: NonNullable<VectorReliefCastleLandformPart["front"]>,
  point: Point
): number {
  const origin = front.origin ?? part.center,
    dx = point[0] - origin[0],
    dy = point[1] - origin[1],
    ux = Math.cos(part.approachRadians),
    uy = Math.sin(part.approachRadians);
  const along = dx * ux + dy * uy;
  if (along <= 0) return 0;
  const lateral = Math.abs(dx * uy - dy * ux),
    footSpan = Math.max(1e-6, part.baseRadiusMeters - part.summitRadiusMeters),
    // Measured from the gate's side where it is known: a summit drawn inside the precinct takes none of it.
    reach = front.origin ? along : castleSummitDistance(part, point),
    endRun = Math.max(4, footSpan - front.lengthMeters),
    sideRun =
      part.variant === "cliff-crag"
        ? Math.min(footSpan, Math.max(8, part.riseMeters * 0.4))
        : Math.max(6, footSpan * 0.6),
    tEnd = reach <= front.lengthMeters ? 0 : (reach - front.lengthMeters) / endRun,
    tSide = lateral <= front.halfWidthMeters ? 0 : (lateral - front.halfWidthMeters) / sideRun;
  if (tEnd >= 1 || tSide >= 1) return 0;
  // Down from its end the road runs on: an even fall (steepest 1.2 × rise / run against a smoothstep's 1.5 ×), eased
  // only a little into the plateau and the plain.
  return part.riseMeters * (0.6 * (1 - tEnd) + 0.4 * (1 - smoothstep(tEnd))) * (1 - smoothstep(tSide));
}

function castleLandformBodyHeight(part: VectorReliefCastleLandformPart, point: Point): number {
  const dx = point[0] - part.center[0],
    dy = point[1] - part.center[1];
  const footSpan = Math.max(1e-6, part.baseRadiusMeters - part.summitRadiusMeters);
  let distFromSummit: number;
  if (part.summitPolygon && part.summitPolygon.length >= 3) {
    if (pointInRing(point, part.summitPolygon)) return part.riseMeters;
    distFromSummit = distanceToLine(point, part.summitPolygon, true);
  } else {
    const r = Math.hypot(dx, dy);
    if (r <= part.summitRadiusMeters) return part.riseMeters;
    distFromSummit = r - part.summitRadiusMeters;
  }
  if (distFromSummit >= footSpan) return 0;
  let effectiveSpan = footSpan;
  if (part.variant === "cliff-crag") {
    // Asymmetric crag: three sides drop sharply as cliffs, while the approach sector forms a climbable ridge.
    const angle = Math.atan2(dy, dx),
      diff = Math.abs(Math.atan2(Math.sin(angle - part.approachRadians), Math.cos(angle - part.approachRadians))),
      ridgeBlend = 1 - smoothstep(Math.max(0, (diff - 0.35) / 0.55)),
      cliffSpan = Math.min(footSpan, Math.max(8, part.riseMeters * 0.4));
    effectiveSpan = cliffSpan + (footSpan - cliffSpan) * ridgeBlend;
    if (distFromSummit >= effectiveSpan) return 0;
  }
  const t = distFromSummit / Math.max(1e-6, effectiveSpan);
  if (part.variant === "low-hill") return part.riseMeters * (1 - smoothstep(t));
  if (part.variant === "steep-hill") {
    const linear = 1 - t;
    return part.riseMeters * (0.65 * linear + 0.35 * (1 - smoothstep(t)));
  }
  return part.riseMeters * (1 - smoothstep(t));
}

/** One additive part's height at `point`. A rock mass adds nothing: it is composed by `max` (`naturalReliefHeight`). */
export function reliefPartHeight(part: VectorReliefPart, point: Point): number {
  if (part.kind === "rock-mass") return 0;
  if (part.kind === "preset") return presetHeight(part, point);
  if (part.kind === "lattice") return latticeHeight(part, point);
  if (part.kind === "castle-landform") return castleLandformHeight(part, point);
  return partHeightAt(part, point);
}

function distanceToLine(point: Point, line: readonly Point[], closed: boolean): number {
  let best = Infinity;
  const n = line.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = line[i],
      b = line[(i + 1) % n],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      lengthSq = dx * dx + dy * dy,
      t = lengthSq ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lengthSq)) : 0;
    best = Math.min(best, Math.hypot(point[0] - a[0] - dx * t, point[1] - a[1] - dy * t));
  }
  return best;
}

/** Half the width of the earth ramp a road climbs to a cliff-edged platform on. */
const PLATFORM_RAMP_HALF_METERS = 4;
/** Each platform's outline bounds, so the ground far from it is read without walking its outline. */
const PLATFORM_BOUNDS = new WeakMap<object, [number, number, number, number]>();

/** The ground of a platform at `point`: its level inside, falling to `ground` over its edge's run; else `ground`. */
function platformHeight(e: Extract<VectorEarthwork, { kind: "platform" }>, ground: number, point: Point): number {
  let box = PLATFORM_BOUNDS.get(e);
  if (!box) {
    const xs = e.outline.map(p => p[0]),
      ys = e.outline.map(p => p[1]);
    box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    PLATFORM_BOUNDS.set(e, box);
  }
  const reach = Math.max(e.runMeters, e.rampRunMeters ?? 0);
  if (point[0] < box[0] - reach || point[1] < box[1] - reach) return ground;
  if (point[0] > box[2] + reach || point[1] > box[3] + reach) return ground;
  if (pointInRing(point, e.outline)) return e.levelMeters;
  const d = distanceToLine(point, e.outline, true);
  // Past every run the edge has, the ramp's line need not be read (it is long where a road winds up to the platform).
  if (d >= reach) return ground;
  const rampDist =
    e.ramp && e.ramp.length >= 2 && e.rampRunMeters !== undefined && nearRampBox(e.ramp, point)
      ? distanceToLine(point, e.ramp, false)
      : Infinity;
  let rampLevel = ground;
  if (rampDist < Infinity && d < e.rampRunMeters!) {
    const centreLevel = e.levelMeters + (ground - e.levelMeters) * (d / Math.max(1e-6, e.rampRunMeters!));
    if (rampDist <= PLATFORM_RAMP_HALF_METERS) rampLevel = centreLevel;
    else {
      // Ease the ramp's flanks down to the natural ground at a 1:1.5 bank rather than dropping as a vertical wall.
      const bank = Math.max(4, Math.abs(centreLevel - ground) * 1.5),
        side = rampDist - PLATFORM_RAMP_HALF_METERS;
      if (side < bank) rampLevel = centreLevel + (ground - centreLevel) * (side / bank);
    }
  }
  const slopeLevel =
    e.edge === "slope" && d < e.runMeters
      ? e.levelMeters + (ground - e.levelMeters) * (d / Math.max(1e-6, e.runMeters))
      : ground;
  return rampLevel !== ground ? Math.max(slopeLevel, rampLevel) : slopeLevel;
}

const RAMP_BOUNDS = new WeakMap<readonly Point[], [number, number, number, number]>();
/** Maximum lateral distance a ramp's bank may reach past its half width. */
const PLATFORM_RAMP_BANK_PAD_METERS = 30;
/** Whether `point` lies within a ramp's half width plus bank of its line's bounding box. */
function nearRampBox(ramp: readonly Point[], point: Point): boolean {
  let box = RAMP_BOUNDS.get(ramp);
  if (!box) {
    const xs = ramp.map(p => p[0]),
      ys = ramp.map(p => p[1]);
    box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    RAMP_BOUNDS.set(ramp, box);
  }
  const h = PLATFORM_RAMP_HALF_METERS + PLATFORM_RAMP_BANK_PAD_METERS;
  return point[0] >= box[0] - h && point[1] >= box[1] - h && point[0] <= box[2] + h && point[1] <= box[3] + h;
}

function pointInRing(point: Point, ring: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j];
    if (yi > point[1] !== yj > point[1] && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const ROAD_GRADE_BOUNDS = new WeakMap<object, [number, number, number, number]>();

/** Maximum bank slope (rise / run) for a `road-grade` earthwork: 1:2 (~26.6°) so road cuts never form cliff walls. */
const ROAD_GRADE_MAX_BANK_SLOPE = 0.5;
/** Maximum vertical cut/fill relative to local ground a `road-grade` earthwork may apply (m). */
const ROAD_GRADE_MAX_CUT_METERS = 1.5;

/**
 * Roadbed grading earthwork along a confirmed road polyline (redesign §4.3): levels the roadbed to the interpolated
 * elevation along `line` within `widthMeters / 2` (clamped so it never carves a deep trench into hills), and eases
 * cut/fill smoothly back to `ground` at no steeper than 1:2 (`ROAD_GRADE_MAX_BANK_SLOPE`).
 */
function roadGradeHeight(e: Extract<VectorEarthwork, { kind: "road-grade" }>, ground: number, point: Point): number {
  const n = e.line.length;
  if (n < 2 || e.elevationsMeters.length !== n) return ground;
  let box = ROAD_GRADE_BOUNDS.get(e);
  if (!box) {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const [x, y] of e.line) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    box = [minX, minY, maxX, maxY];
    ROAD_GRADE_BOUNDS.set(e, box);
  }
  const half = e.widthMeters / 2,
    maxReach =
      half +
      Math.max(
        e.bankWidthMeters,
        Math.max(ROAD_GRADE_MAX_CUT_METERS, e.maxFillMeters ?? 0) / ROAD_GRADE_MAX_BANK_SLOPE + 4
      );
  if (
    point[0] < box[0] - maxReach ||
    point[1] < box[1] - maxReach ||
    point[0] > box[2] + maxReach ||
    point[1] > box[3] + maxReach
  )
    return ground;
  let bestDistSq = Infinity,
    bestLevel = ground;
  const px = point[0],
    py = point[1];
  for (let i = 0; i < n - 1; i++) {
    const a = e.line[i],
      b = e.line[i + 1],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      lenSq = dx * dx + dy * dy,
      t = lenSq > 1e-12 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / lenSq)) : 0,
      ex = px - a[0] - dx * t,
      ey = py - a[1] - dy * t,
      dSq = ex * ex + ey * ey;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestLevel = e.elevationsMeters[i] + (e.elevationsMeters[i + 1] - e.elevationsMeters[i]) * t;
    }
  }
  const d = Math.sqrt(bestDistSq);
  // Clamp cut/fill relative to local ground so a road crossing a slope or knoll stays near the surface instead of
  // carving a canyon trench.
  const target = Math.max(
      ground - ROAD_GRADE_MAX_CUT_METERS,
      Math.min(ground + (e.maxFillMeters ?? ROAD_GRADE_MAX_CUT_METERS), bestLevel)
    ),
    diff = Math.abs(target - ground);
  if (diff < 1e-4) return ground;
  const bank = Math.max(e.bankWidthMeters, diff / ROAD_GRADE_MAX_BANK_SLOPE);
  if (d >= half + bank) return ground;
  if (d <= half || bank <= 1e-6) return target;
  const w = smoothstep((d - half) / bank);
  return target * (1 - w) + ground * w;
}

const DITCH_BOUNDS = new WeakMap<object, [number, number, number, number]>();

/** A ditch's line's box grown by half its width. */
function ditchBounds(e: Extract<VectorEarthwork, { kind: "ditch" }>): [number, number, number, number] {
  let box = DITCH_BOUNDS.get(e);
  if (!box) {
    const lip = e.widthMeters / 2;
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of e.line)
      box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    box = [box[0] - lip, box[1] - lip, box[2] + lip, box[3] + lip];
    DITCH_BOUNDS.set(e, box);
  }
  return box;
}

/**
 * The ground with the earthworks: platforms level it, mounds raise it (max), scarps cut it outside a curtain (min),
 * road-grades smooth roads, ditches cut it (min) (§4.2).
 */
export function earthworkHeight(earthworks: readonly VectorEarthwork[], natural: number, point: Point): number {
  let height = natural;
  for (const e of earthworks) if (e.kind === "platform") height = platformHeight(e, height, point);
  // A mound's flank falls to the ground it was raised on, a platform's where one is.
  const levelled = height;
  for (const e of earthworks)
    if (e.kind === "mound") {
      const d = Math.hypot(point[0] - e.center[0], point[1] - e.center[1]);
      if (d >= e.baseRadiusMeters) continue;
      const t = (d - e.summitRadiusMeters) / Math.max(1e-6, e.baseRadiusMeters - e.summitRadiusMeters),
        level = d <= e.summitRadiusMeters ? e.summitMeters : e.summitMeters + (levelled - e.summitMeters) * t;
      height = Math.max(height, level);
    }
  // A castle's scarp cuts the ground outside its curtain, platforms and mounds included, before roads are graded
  // across it (castle scarp §7.4).
  for (const e of earthworks) if (e.kind === "scarp") height = scarpHeight(e, height, point);
  for (const e of earthworks) if (e.kind === "road-grade") height = roadGradeHeight(e, height, point);
  for (const e of earthworks)
    if (e.kind === "ditch") {
      // Past its lip's box the ditch leaves the ground alone (a castle's neck ditches are many and long).
      const box = ditchBounds(e);
      if (point[0] < box[0] || point[1] < box[1] || point[0] > box[2] || point[1] > box[3]) continue;
      const d = distanceToLine(point, e.line, e.closed),
        lip = e.widthMeters / 2,
        floor = e.floorWidthMeters / 2;
      if (d >= lip) continue;
      const level =
        d <= floor ? e.floorMeters : e.floorMeters + (height - e.floorMeters) * ((d - floor) / (lip - floor));
      height = Math.min(height, level);
    }
  return height;
}

/**
 * Natural ground at `point`: the sum of the additive parts, then each rock mass taken where it stands higher
 * (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §6.2).
 */
export function naturalReliefHeight(parts: readonly VectorReliefPart[], point: Point): number {
  let natural = 0;
  for (const part of parts) if (part.kind !== "rock-mass") natural += reliefPartHeight(part, point);
  for (const part of parts) if (part.kind === "rock-mass") natural = rockMassHeight(part, natural, point);
  return natural;
}

/** The natural ground and earthworks as a function of the point. */
export function reliefHeightFunction(relief: VectorRelief): (point: Point) => number {
  const parts = relief.parts,
    earthworks = relief.earthworks;
  if (parts.length === 1 && parts[0].kind === "lattice" && !earthworks.length) {
    const onlyLattice = parts[0];
    return point => latticeHeight(onlyLattice, point);
  }
  return point => {
    const natural = naturalReliefHeight(parts, point);
    return earthworks.length ? earthworkHeight(earthworks, natural, point) : natural;
  };
}

/** Natural ground alone, before the earthworks. */
export function naturalHeightFunction(relief: VectorRelief): (point: Point) => number {
  return point => naturalReliefHeight(relief.parts, point);
}

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

const MOVED = new Set(["hill", "dome", "range", "trough", "pit", "crag", "spur", "scarp"]);
function translate(part: PointTerrainPart, by: Point): PointTerrainPart {
  if (!MOVED.has(part.kind)) return part;
  const move = (p: Point): Point => [p[0] + by[0], p[1] + by[1]];
  switch (part.kind) {
    case "hill":
    case "dome":
    case "pit":
    case "crag":
      return { ...part, center: move(part.center) };
    case "range":
    case "trough":
      return { ...part, points: part.points.map(move) };
    case "spur":
      return { ...part, root: move(part.root), tip: move(part.tip) };
    case "scarp":
      return { ...part, origin: move(part.origin) };
    default:
      return part;
  }
}

/** Downhill bearing of the first river in the city, start to end; rivers must run down the slope. */
/** Toward the sea from the town: a slope falls to it and a valley opens on it (P8i-2). */
function seaAzimuth(doc: VectorCityDocument): number | undefined {
  const center = doc.site?.center ?? [0, 0];
  let x = 0,
    y = 0;
  for (const w of doc.site?.water ?? [])
    if (!w.riverPathId && w.id.startsWith("fmg-coast:"))
      for (const g of w.polygons)
        for (const v of g.outer) {
          const d = Math.hypot(v[0] - center[0], v[1] - center[1]) || 1;
          x += (v[0] - center[0]) / d;
          y += (v[1] - center[1]) / d;
        }
  return Math.hypot(x, y) > 1e-6 ? Math.atan2(y, x) : undefined;
}

function riverAzimuth(doc: VectorCityDocument): number | undefined {
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "river") continue;
    const samples = samplePath(path);
    if (samples.length < 2) continue;
    const a = samples[0].point,
      b = samples[samples.length - 1].point;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1) return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
  return undefined;
}

export type ReliefTemplate = Exclude<TerrainTemplateId, "cells">;

/**
 * The relief the standalone settings ask for, or undefined for level ground. The mesh editor's presets become
 * smooth landforms over the frame; its terrain templates are natural landforms set back from the town, not
 * ground made for a castle (§3, §6.2).
 */
export function settingsRelief(
  doc: VectorCityDocument,
  settings: Pick<GenerationSettings, "elevationPreset" | "elevationRelief" | "elevationRotation" | "terrainField">,
  seedText: string,
  townRadiusMeters: number
): VectorRelief | undefined {
  const preset = settings.elevationPreset ?? "flat",
    template = settings.terrainField?.template;
  const landform = template && template !== "cells" ? (template as ReliefTemplate) : undefined;
  if (preset === "flat" && !landform) return undefined;
  const seed = hashSeed(`relief:${seedText}`),
    rng = makeRng(`relief:${seedText}`),
    // The landform is the town's: laid on the map its size gives, however wide the map it is generated on.
    extent = vectorTownExtent(doc),
    center = doc.site?.center ?? [0, 0],
    parts: VectorReliefPart[] = [{ kind: "offset", meters: 2 }];
  let amplitude = 0;
  if (preset !== "flat") {
    amplitude = presetAmplitude(extent, settings.elevationRelief);
    const rotation = elevationRotationDegrees(settings.elevationRotation),
      azimuth =
        rotation !== undefined
          ? (rotation * Math.PI) / 180
          : (seaAzimuth(doc) ?? riverAzimuth(doc) ?? ((hashSeed(seedText) % 360) * Math.PI) / 180);
    parts.push({
      kind: "preset",
      preset,
      center,
      azimuthRadians: azimuth,
      halfMeters: extent / 2,
      amplitudeMeters: amplitude
    });
  }
  // Rolling ground: a broad swell and a finer one, so no slope is a plane.
  const roll = Math.max(1.5, amplitude * 0.06);
  parts.push(
    { kind: "noise", amplitudeMeters: roll, wavelengthMeters: Math.max(120, extent / 5), octaves: 3, seed },
    { kind: "noise", amplitudeMeters: Math.min(1.2, roll / 2), wavelengthMeters: 70, octaves: 2, seed: seed + 7 }
  );
  if (landform) {
    const angle = rng.range(0, Math.PI * 2),
      reach = Math.min(extent * 0.38, townRadiusMeters + 110),
      by: Point = [center[0] + Math.cos(angle) * reach, center[1] + Math.sin(angle) * reach];
    for (const part of templateParts(landform, seed, extent))
      if (isPointTerrainPart(part) && part.kind !== "offset" && part.kind !== "noise") parts.push(translate(part, by));
  }
  return { version: 1, source: "settings", seed, ...(landform ? { template: landform } : {}), parts, earthworks: [] };
}

/**
 * FMG's heights as the low frequency, with rolling ground in proportion to them between the lattice points. The
 * exporter writes the lattice from its north edge (row 0 at local +y, `collectTerrain`); the lattice part counts its
 * rows from its origin at -y, so the rows are turned over.
 */
export function fmgRelief(
  heightfield: { size: number; spacingMeters: number; elevationsMeters: number[] },
  seedText: string
): VectorRelief | undefined {
  const { size, spacingMeters, elevationsMeters } = heightfield;
  if (size < 2 || elevationsMeters.length !== size * size) return undefined;
  const low = Math.min(...elevationsMeters),
    high = Math.max(...elevationsMeters);
  if (high - low < 1e-6) return undefined;
  const seed = hashSeed(`relief:${seedText}`),
    origin = -((size - 1) * spacingMeters) / 2;
  return {
    version: 1,
    source: "fmg",
    seed,
    parts: [
      {
        kind: "lattice",
        origin: [origin, origin],
        spacingMeters,
        columns: size,
        rows: size,
        elevationsMeters: Array.from({ length: size }, (_, row) =>
          elevationsMeters.slice((size - 1 - row) * size, (size - row) * size)
        ).flat()
      },
      {
        kind: "noise",
        amplitudeMeters: Math.min(4, Math.max(0.5, (high - low) * 0.03)),
        wavelengthMeters: Math.max(60, spacingMeters * 1.2),
        octaves: 3,
        seed
      }
    ],
    earthworks: []
  };
}

/** The relief class an FMG city's own heights give its stronghold (§10.2, the T design's scale bounds). */
function fmgStrongholdReliefClass(base: VectorRelief): FortReliefClass | undefined {
  const lattice = base.parts.find((p): p is VectorReliefLatticePart => p.kind === "lattice");
  if (!lattice?.elevationsMeters.length) return undefined;
  let minE = Infinity;
  let maxE = -Infinity;
  let sum = 0;
  for (const h of lattice.elevationsMeters) {
    if (h < minE) minE = h;
    if (h > maxE) maxE = h;
    sum += h;
  }
  const mean = sum / lattice.elevationsMeters.length;
  const span = maxE - minE;
  if (mean >= 350 || span >= 80) return "mountain";
  if (mean < 100 && span < 25) return "hill";
  return "upland";
}

export interface FortStrongholdReliefResult {
  relief: VectorRelief;
  archetype: FortTerrainArchetype;
  /** Where the castle stands, how high and how it is reached, decided before the ground (§7.3). */
  blueprint: StrongholdBlueprint;
  computeMs: number;
  totalJsonChars: number;
}

export interface FortStrongholdReliefOptions {
  baseFmgRelief?: VectorRelief;
  castleStyle?: string;
  /** Radius the castle's curtain reaches from its centre; its brow stands a little outside. */
  castleRadiusMeters?: number;
  /** Whether the castle has an outer ward (a lower terrace on the way up). */
  multiWard?: boolean;
}

/**
 * Build the stronghold `VectorRelief` of a CE meshless `fort` (docs/plan/ce-meshless-fort-steep-stronghold-relief.md
 * §7.1): the blueprint first, then the soft massif in the two-tier lattices, then the rock mass over it. Over an FMG
 * city the massif is a zero-mean residual on the map's 17x17 lattice (§10.2); an `elevationPreset` stays under it.
 */
export function fortStrongholdRelief(
  doc: VectorCityDocument,
  settings: Pick<
    GenerationSettings,
    | "fortTerrain"
    | "fortRelief"
    | "elevationPreset"
    | "elevationRelief"
    | "elevationRotation"
    | "terrainField"
    | "castle"
    | "descriptor"
  >,
  seedText: string,
  options: FortStrongholdReliefOptions = {}
): FortStrongholdReliefResult | undefined {
  const riverLines = Object.values(doc.paths)
    .filter(p => p.role === "river")
    .map(p => samplePath(p).map(s => s.point))
    .filter(pts => pts.length >= 2);
  const roadLines = Object.values(doc.paths)
    .filter(p => p.role === "road")
    .map(p => samplePath(p).map(s => s.point))
    .filter(pts => pts.length >= 2);
  const seaPolygons = (doc.site?.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons);

  const archetype = resolveFortTerrainArchetype({
    seed: seedText,
    fortTerrain: settings.fortTerrain,
    hasRivers: riverLines.length > 0,
    hasCoast: seaPolygons.length > 0,
    castleStyle: options.castleStyle ?? settings.castle?.style,
    siteTerrain: settings.castle?.siteTerrain,
    approachMode: settings.castle?.approachMode,
    elevationPreset: settings.elevationPreset,
    terrainTemplate: settings.terrainField?.template
  });
  if (!archetype) return undefined;

  const baseFmg =
    options.baseFmgRelief ?? (doc.environment?.relief?.source === "fmg" ? doc.environment.relief : undefined);
  const center = doc.site?.center ?? [0, 0];
  const townExtentMeters = vectorTownExtent(doc);
  const rangeExtentMeters = doc.frame.rangeExtentMeters ?? doc.frame.extentMeters;

  const baseParts: VectorReliefPart[] = baseFmg ? [...baseFmg.parts] : [];
  const preset = settings.elevationPreset ?? "flat";
  if (!baseFmg && preset !== "flat") {
    const rotation = elevationRotationDegrees(settings.elevationRotation);
    const azimuth =
      rotation !== undefined
        ? (rotation * Math.PI) / 180
        : (seaAzimuth(doc) ?? riverAzimuth(doc) ?? ((hashSeed(seedText) % 360) * Math.PI) / 180);
    baseParts.push({
      kind: "preset",
      preset,
      center,
      azimuthRadians: azimuth,
      halfMeters: townExtentMeters / 2,
      amplitudeMeters: presetAmplitude(townExtentMeters, settings.elevationRelief)
    });
  }

  const built = buildStrongholdRelief({
    seed: seedText,
    archetype,
    // The class asked for wins; an FMG city's own heights give it otherwise (§5.1).
    reliefClass:
      settings.fortRelief && settings.fortRelief !== "auto"
        ? settings.fortRelief
        : baseFmg
          ? fmgStrongholdReliefClass(baseFmg)
          : undefined,
    hub: center,
    townExtentMeters,
    rangeExtentMeters,
    castleRadiusMeters: options.castleRadiusMeters ?? DEFAULT_FORT_CASTLE_RADIUS_METERS,
    multiWard: options.multiWard,
    elevationRelief: settings.elevationRelief,
    seaPolygons,
    riverLines,
    roadLines,
    riverPolygons: (doc.site?.water ?? []).filter(w => w.riverPathId).flatMap(w => w.polygons),
    baseParts,
    ...(baseParts.length ? { baseHeightAt: (p: Point) => naturalReliefHeight(baseParts, p) } : {}),
    overlay: !!baseFmg
  });

  return {
    relief: {
      ...built.relief,
      source: baseFmg || settings.descriptor ? "fmg" : "settings",
      ...(baseFmg ? { seed: baseFmg.seed } : {})
    },
    archetype,
    blueprint: built.blueprint,
    computeMs: built.computeMs,
    totalJsonChars: built.totalJsonChars
  };
}

/** Attach `fortStrongholdRelief(...)` onto `doc.environment.relief` when resolved, and say on the document how high
 * its stronghold stands (`context.fortStronghold`, §13). */
export function applyFortStrongholdRelief(
  doc: VectorCityDocument,
  settings: Parameters<typeof fortStrongholdRelief>[1],
  seedText: string,
  options: Parameters<typeof fortStrongholdRelief>[3] = {}
): FortStrongholdReliefResult | undefined {
  const result = fortStrongholdRelief(doc, settings, seedText, options);
  if (!result) return undefined;
  doc.environment = {
    ...(doc.environment ?? { features: {}, hidden: [] }),
    relief: result.relief
  };
  const b = result.blueprint,
    m1 = (v: number) => Math.round(v * 10) / 10;
  doc.context.fortStronghold = {
    reliefClass: b.reliefClass,
    archetype: result.archetype,
    castleRiseMeters: m1(b.summitRise),
    ...(b.capped ? { askedRiseMeters: m1(b.askedRise) } : {})
  };
  return result;
}
