// Glacis in front of the curtain (docs/city-editor/plan/suburban-landuse-redesign.md).
// A plain gate measures the approach profile from the wall. A barbican gate measures
// the same profile from the outer face of the outwork. The barbican is the defense.

import type { CityDocument, HistoricalPeriod, Id, Point } from "@/city-editor/types/document";
import { HISTORICAL_PERIODS, isHistoricalPeriod } from "@/types/historicalPeriod";
import { nearestOnPolyline, pointInPolygon, segmentsIntersect } from "./geom";

/** Trade and granary approaches in late medieval towns. Rural is 30 m and a frontier road is 70 m. */
export const STANDARD_GLACIS_METERS = 25;

/** Minimum glacis kept outside a town wall so lots clear the curtain thickness and gate openings. */
export const MIN_GLACIS_METERS = 8;

export type GlacisKind = "standard" | "rural" | "frontier";

export interface GlacisPeriodPolicy {
  readonly standard: number;
  readonly rural: number;
  readonly frontier: number;
  readonly jitter: number;
}

/**
 * Period-appropriate clearance outside town walls and gates, before seeded jitter.
 * Early/high medieval walls kept ditches, berms and modest sightlines (suburbs often hugged the ditch in peacetime);
 * late medieval to maritime artillery eras mandated wide clear fields of fire; modern eras retained only narrow strips.
 */
export const GLACIS_POLICY_BY_PERIOD: Readonly<Record<HistoricalPeriod, GlacisPeriodPolicy>> = {
  classicalAntiquity: { standard: 12, rural: 15, frontier: 30, jitter: 0.2 },
  lateAntiquity: { standard: 15, rural: 18, frontier: 40, jitter: 0.2 },
  earlyMedieval: { standard: 10, rural: 12, frontier: 25, jitter: 0.25 },
  highMedieval: { standard: 15, rural: 18, frontier: 45, jitter: 0.25 },
  lateMedieval: { standard: 25, rural: 30, frontier: 70, jitter: 0.2 },
  ageOfExploration: { standard: 28, rural: 32, frontier: 75, jitter: 0.15 },
  maritimeEra: { standard: 32, rural: 38, frontier: 85, jitter: 0.15 },
  preIndustrialEra: { standard: 20, rural: 24, frontier: 60, jitter: 0.25 },
  steamEra: { standard: 12, rural: 15, frontier: 30, jitter: 0.2 },
  industrialChemistryEra: { standard: 10, rural: 12, frontier: 20, jitter: 0.15 },
  petroleumEra: { standard: 10, rural: 12, frontier: 15, jitter: 0.15 },
  rocketryEra: { standard: 10, rural: 12, frontier: 15, jitter: 0.15 }
};

/** Glacis policy for a historical period; unset or unknown values keep the late medieval baseline (25 / 30 / 70 m). */
export function glacisPolicyForPeriod(period?: HistoricalPeriod): GlacisPeriodPolicy {
  return period && isHistoricalPeriod(period) ? GLACIS_POLICY_BY_PERIOD[period] : GLACIS_POLICY_BY_PERIOD.lateMedieval;
}

/** Deterministic FNV-1a 32-bit hash mapped to [-1, 1]. */
function signedUnitHash(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) / 0xffffffff) * 2 - 1;
}

export interface GlacisClearanceOptions {
  seed?: string;
  approachKey?: string;
}

/**
 * Compute the defense clearance distance (in metres) for an approach kind and period.
 * When `options.seed` is provided, applies deterministic jitter combining city-wide tendency (70%)
 * and per-approach variation (30%), clamped to `MIN_GLACIS_METERS`.
 */
export function glacisClearanceMeters(
  kind: GlacisKind,
  period?: HistoricalPeriod,
  options?: GlacisClearanceOptions
): number {
  const policy = glacisPolicyForPeriod(period);
  const base = policy[kind];
  const seed = options?.seed;
  if (!seed) return base;
  const cityUnit = signedUnitHash(`glacis:city:${seed}`);
  const approachKey = options?.approachKey;
  const offset = approachKey
    ? (cityUnit * 0.7 + signedUnitHash(`glacis:approach:${seed}:${approachKey}`) * 0.3) * policy.jitter
    : cityUnit * policy.jitter;
  return Math.max(MIN_GLACIS_METERS, Math.round(base * (1 + offset) * 10) / 10);
}

/** Standard (non-frontier, non-rural) glacis distance for a period and optional city seed. */
export function standardGlacisMeters(period?: HistoricalPeriod, seed?: string): number {
  return glacisClearanceMeters("standard", period, seed ? { seed } : undefined);
}

/**
 * Room kept in the roadside window until the real barbican is known.
 * A 12 m wall, a 40 m moat and the longest front tower still land inside this.
 */
export const MAX_BARBICAN_REACH_METERS = 90;

const PERIOD_ORDER: readonly HistoricalPeriod[] = HISTORICAL_PERIODS;

/** Same default as barbican placement: an unset period is the age of exploration. */
export function barbicanEra(period: HistoricalPeriod | undefined): boolean {
  const at = PERIOD_ORDER.indexOf(period ?? "ageOfExploration");
  return at >= PERIOD_ORDER.indexOf("highMedieval");
}

export interface GlacisBarbican {
  gateId: Id;
  curtain: [Point[], Point[]];
  frontTowers: Point[][];
}

export interface GlacisBand {
  points: Point[];
  clearance: number;
  gateVertexId?: Id;
}

export interface GlacisOutwork {
  gateId: Id;
  gateVertexId: Id;
  lines: Point[][];
  /** Metres from the gate point to the outermost tower or curtain face. */
  reachMeters: number;
  clearance: number;
}

export interface GlacisField {
  active: boolean;
  walls: Point[][];
  bands: readonly GlacisBand[];
  outworks: readonly GlacisOutwork[];
  defaultClearance?: number;
}

export function curtainSegments(document: CityDocument): Point[][] {
  return document.featureGroups.flatMap(group =>
    group.kind === "wall"
      ? group.segments.flatMap(ref => {
          const edge = document.mesh.edges[ref.edgeId];
          const a = edge && document.mesh.vertices[edge.a]?.point;
          const b = edge && document.mesh.vertices[edge.b]?.point;
          return a && b ? [[a, b] as Point[]] : [];
        })
      : []
  );
}

function pointSeg(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

function segmentGap(a: Point, b: Point, c: Point, d: Point): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(pointSeg(a, c, d), pointSeg(b, c, d), pointSeg(c, a, b), pointSeg(d, a, b));
}

/** Smallest gap between a polygon's boundary and a set of polylines. */
export function gapToLines(polygon: Point[], lines: readonly Point[][]): number {
  return scanGap(polygon, lines, Infinity, false);
}

/** `gapToLines(polygon, lines) < limit`, stopping at the first segment nearer than `limit`. */
export function gapBelow(polygon: Point[], lines: readonly Point[][], limit: number): boolean {
  return scanGap(polygon, lines, limit, true) < limit;
}

function scanGap(polygon: Point[], lines: readonly Point[][], limit: number, stopEarly: boolean): number {
  let gap = limit;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of polygon) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const c = line[i - 1];
      const d = line[i];
      // The polygon's bounding box is a lower bound on any segment's gap to it.
      // A segment no nearer than the best so far cannot lower the result.
      const dx = Math.max(minX - Math.max(c[0], d[0]), Math.min(c[0], d[0]) - maxX, 0);
      const dy = Math.max(minY - Math.max(c[1], d[1]), Math.min(c[1], d[1]) - maxY, 0);
      const boxGap = Math.hypot(dx, dy);
      // Boundary distance alone misses a defense segment wholly enclosed by
      // a large lot: its boundary can be farther away than the clearance.
      // A segment whose box misses the polygon's box has both ends outside it.
      if (boxGap === 0 && (pointInPolygon(c, polygon) || pointInPolygon(d, polygon))) return 0;
      if (boxGap >= gap) continue;
      for (let j = 0; j < polygon.length; j++) {
        const next = segmentGap(polygon[j], polygon[(j + 1) % polygon.length], c, d);
        if (next < gap) {
          gap = next;
          if (stopEarly) return gap;
        }
        if (gap === 0) return 0;
      }
    }
  }
  return gap;
}

function centroid(points: Point[]): Point {
  return [
    points.reduce((sum, point) => sum + point[0], 0) / points.length,
    points.reduce((sum, point) => sum + point[1], 0) / points.length
  ];
}

function clearanceAt(point: Point, bands: readonly GlacisBand[], fallback = STANDARD_GLACIS_METERS): number {
  if (!bands.length) return fallback;
  let best = bands[0];
  let dist = nearestOnPolyline(point, best.points).dist;
  for (let i = 1; i < bands.length; i++) {
    const next = nearestOnPolyline(point, bands[i].points).dist;
    if (next < dist) {
      dist = next;
      best = bands[i];
    }
  }
  return best.clearance;
}

export function requiredClearance(
  polygon: Point[],
  bands: readonly GlacisBand[],
  fallback = STANDARD_GLACIS_METERS
): number {
  let required = clearanceAt(centroid(polygon), bands, fallback);
  for (const point of polygon) required = Math.max(required, clearanceAt(point, bands, fallback));
  return required;
}

function outwardReach(origin: Point, lines: readonly Point[][]): number {
  let reach = 0;
  for (const line of lines)
    for (const point of line) reach = Math.max(reach, Math.hypot(point[0] - origin[0], point[1] - origin[1]));
  return reach;
}

/** Outer curtain and front towers of each barbican, with that gate's profile clearance. */
export function glacisOutworks(
  document: CityDocument,
  barbicans: readonly GlacisBarbican[],
  bands: readonly GlacisBand[]
): GlacisOutwork[] {
  const out: GlacisOutwork[] = [];
  for (const barbican of barbicans) {
    const gate = (document.gates ?? []).find(item => item.id === barbican.gateId && !item.ownerCastleId);
    const origin = gate && document.mesh.vertices[gate.vertexId]?.point;
    if (!gate || !origin) continue;
    const lines = [
      ...barbican.curtain.filter(line => line.length >= 2),
      ...barbican.frontTowers.filter(tower => tower.length >= 2).map(tower => [...tower, tower[0]] as Point[])
    ];
    if (!lines.length) continue;
    const band = bands.find(item => item.gateVertexId === gate.vertexId);
    out.push({
      gateId: barbican.gateId,
      gateVertexId: gate.vertexId,
      lines,
      reachMeters: outwardReach(origin, lines),
      clearance:
        band?.clearance ??
        standardGlacisMeters(document.historicalPeriod, document.generationSeed ?? document.fabric?.seed)
    });
  }
  return out;
}

/**
 * True when `polygon` stays outside the glacis.
 * `minClearance` raises the wall distance for a building tied to one approach,
 * so a nearer quiet road cannot pull it into that approach's field of fire.
 */
export function polygonClearsGlacis(polygon: Point[], field: GlacisField, minClearance = 0): boolean {
  if (!field.active || polygon.length < 3) return true;
  const need = Math.max(minClearance, requiredClearance(polygon, field.bands, field.defaultClearance));
  if (gapToLines(polygon, field.walls) + 1e-6 < need) return false;
  return polygonClearsOutworks(polygon, field.outworks);
}

/** True when `polygon` is at least the outwork's own profile beyond every barbican. */
export function polygonClearsOutworks(polygon: Point[], outworks: readonly GlacisOutwork[]): boolean {
  if (polygon.length < 3) return true;
  return outworks.every(work => gapToLines(polygon, work.lines) + 1e-6 >= work.clearance);
}
