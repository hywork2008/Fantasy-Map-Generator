import type { WorldContext } from "@/context/worldContext";
import type { River } from "@/types/models";
import { mapUnitMeters } from "@/utils/mapUnitMeters";
import { objectId } from "@/utils/objectId";
import { meanderRiverPoints, physicalRiverWidth, riverDisplayOffset, riverExitPoint } from "@/utils/riverShape";
import { PhysicalWaterIndex, PhysicalWaterValidationCache } from "./physicalWaterIndex";
import { findRiverCoastCut, riverCenterline, riverMouthAtCoast } from "./riverCoastCut";
import { buildCubicRiverAxis } from "./riverCurveGeometry";
import type { RiverPoint } from "./riverGeometry";
import type { RiverGeometryBounds } from "./riverGeometryBounds";
import type { PhysicalWaterPolygon } from "./riverPhysicalGeometry";
import { buildPhysicalRiverGeometry, type RiverWidthSurvey } from "./riverPhysicalGeometryBuilder";
import type { WorldRiverGeometryResult, WorldRiverGeometrySettings } from "./worldRiverGeometry.types";

interface WorldRiverSource {
  points: RiverPoint[];
  flux: number[];
  heights: number[];
  cells: number[];
  widthFactor: number;
  sourceWidth: number;
  source: "points" | "cells";
  warnings: "points-length-mismatch"[];
  /** Harbour-model maps: see meanderRiverPoints. Absent elsewhere, so legacy source keys stay. */
  dropCoincidentExit?: boolean;
}
function resolveSource(
  world: Readonly<WorldContext>,
  river: Readonly<River>,
  maxPoints: number
): WorldRiverSource | { reason: "invalid-source" | "source-budget" } {
  if (
    !Number.isSafeInteger(maxPoints) ||
    maxPoints < 2 ||
    !Array.isArray(river.cells) ||
    river.cells.length < 2 ||
    !Number.isSafeInteger(river.i) ||
    river.i < 0 ||
    !Number.isFinite(river.widthFactor) ||
    river.widthFactor < 0 ||
    !Number.isFinite(river.sourceWidth) ||
    river.sourceWidth < 0
  )
    return { reason: "invalid-source" };
  if (river.cells.length > maxPoints) return { reason: "source-budget" };
  const { p, fl, h } = world.pack.cells;
  // Harbour-model maps (§21.3 of docs/plan/fmg-harbour-model.md): the exit continues the last reach,
  // and an exit on top of the last centre is dropped (meanderSource).
  const alongCourse = world.options?.harbourModel === true;
  const source = river.points?.length === river.cells.length ? "points" : "cells";
  const warnings: "points-length-mismatch"[] = river.points && source === "cells" ? ["points-length-mismatch"] : [];
  const points: RiverPoint[] = [],
    flux: number[] = [],
    heights: number[] = [],
    cells: number[] = [];
  // Compact cell indices isolate the pure meander helper from mutable world arrays.
  for (let i = 0; i < river.cells.length; i++) {
    const cell = river.cells[i];
    let point: RiverPoint | undefined;
    if (cell === -1) {
      if (
        i !== river.cells.length - 1 ||
        i === 0 ||
        !Number.isFinite(world.graphWidth) ||
        world.graphWidth <= 0 ||
        !Number.isFinite(world.graphHeight) ||
        world.graphHeight <= 0
      )
        return { reason: "invalid-source" };
      if (source === "points") point = river.points![i];
      else {
        const previous = p[river.cells[i - 1]];
        if (!previous) return { reason: "invalid-source" };
        const [x, y] = previous;
        const distances = [y, world.graphHeight - y, x, world.graphWidth - x];
        if (distances.some(d => !Number.isFinite(d) || d < 0)) return { reason: "invalid-source" };
        // The same exit as the drawn river (Rivers.getBorderPoint).
        const before = i >= 2 && river.cells[i - 2] >= 0 ? p[river.cells[i - 2]] : undefined;
        point = riverExitPoint(previous, before, world.graphWidth, world.graphHeight, alongCourse);
      }
      cells.push(-1);
      flux.push(fl[river.cells[i - 1]]);
      heights.push(h[river.cells[i - 1]]);
    } else {
      // Older saves repeat a lake cell (inlet == outlet); a zero-length reach has no tangent.
      if (i && cell === river.cells[i - 1]) continue;
      if (
        !Number.isSafeInteger(cell) ||
        cell < 0 ||
        !Number.isFinite(fl[cell]) ||
        fl[cell] < 0 ||
        !Number.isFinite(h[cell])
      )
        return { reason: "invalid-source" };
      point = source === "points" ? river.points![i] : p[cell];
      cells.push(cells.length);
      flux.push(fl[cell]);
      heights.push(h[cell]);
    }
    if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return { reason: "invalid-source" };
    points.push([point[0], point[1]]);
  }
  return {
    points,
    flux,
    heights,
    cells,
    widthFactor: river.widthFactor,
    sourceWidth: river.sourceWidth,
    source,
    warnings,
    ...(alongCourse ? { dropCoincidentExit: true } : {})
  };
}
const meanderSource = (source: WorldRiverSource) =>
  meanderRiverPoints({
    cells: source.cells,
    points: source.points,
    flux: source.flux,
    heights: source.heights,
    dropCoincidentExit: source.dropCoincidentExit
  });

/** Points and metre cubics the physical geometry is built from: the river ends at the drawn
 * coast on maps with `riverMouthAtCoast` (riverCoastCut), else the full meandered river. */
function centerline(
  world: Readonly<WorldContext>,
  river: Readonly<River>,
  source: WorldRiverSource,
  scale: number,
  alpha: number
) {
  const { points, cubics, end } = riverCenterline(world, river, meanderSource(source), alpha, scale);
  return { points, cubics, end };
}

/** The last point of a coast-cut river stands inside its original reach: interpolate its width
 * (computed as the dropped next point's) back to that position. */
function settleEndWidth(widths: number[], end: { arcFraction: number } | null | undefined): number[] {
  if (end && widths.length >= 2) {
    const last = widths.length - 1;
    widths[last] = widths[last - 1] + (widths[last] - widths[last - 1]) * end.arcFraction;
  }
  return widths;
}

/** Cache-key part for the coast cut; empty on maps without `riverMouthAtCoast`, so legacy keys stay. */
/**
 * The coast cut of each river input already measured, per pack. The cut follows the river's own input (its
 * cells, points, flux and heights) and the coastline (features, heights, cell sites and map size), so the
 * settlement geometry's input check (SettlementGeometrySession.prepare) no longer meanders every river and
 * walks its mouth against the coast each time it is called: about 125 ms a call on a world map of 155 rivers.
 * Only each river's latest input is kept, so a river whose flux changes does not grow the cache.
 */
const coastCuts = new WeakMap<object, Map<number, { key: string; result: unknown[] }>>();

function coastCutKey(
  world: Readonly<WorldContext>,
  river: Readonly<River>,
  source: WorldRiverSource | { reason: string }
): unknown[] {
  if (!riverMouthAtCoast(world) || "reason" in source) return [];
  const { pack } = world;
  let cuts = coastCuts.get(pack);
  if (!cuts) {
    cuts = new Map();
    coastCuts.set(pack, cuts);
  }
  const key = JSON.stringify([
    river.i,
    river.cells,
    source,
    objectId(pack.features),
    objectId(pack.cells.h),
    objectId(pack.cells.f),
    objectId(pack.cells.p),
    pack.cells.i.length,
    world.graphWidth,
    world.graphHeight
  ]);
  const cached = cuts.get(river.i);
  if (cached?.key === key) return cached.result;
  const cut = findRiverCoastCut(world, river, meanderSource(source));
  const result = [["coast-cut", cut ? [cut.segment, cut.point] : null]];
  cuts.set(river.i, { key, result });
  return result;
}

/** Exact physical inputs, before meandering and curve construction. Metadata such as
 * name, basin and type does not participate. Resolve only this river's cells so
 * unrelated cell edits retain its sampled sections. Legacy in-place edits remain visible. */
export function worldRiverGeometrySourceKey(
  world: Readonly<WorldContext>,
  river: Readonly<River>,
  unit: string,
  settings: WorldRiverGeometrySettings
): string {
  const source = resolveSource(world, river, settings.maxSourcePoints);
  return JSON.stringify([
    river.i,
    source,
    mapUnitMeters(world.distanceScale, unit),
    settings,
    ...coastCutKey(world, river, source)
  ]);
}

/** Cheap source preparation shared by region queries: no bank sampling or arc inversion. */
export function prepareWorldRiverGeometry(
  world: Readonly<WorldContext>,
  river: Readonly<River>,
  unit: string,
  settings: WorldRiverGeometrySettings
) {
  const source = resolveSource(world, river, settings.maxSourcePoints);
  const scale = mapUnitMeters(world.distanceScale, unit);
  if (!Number.isFinite(scale) || scale <= 0) return { reason: "invalid-scale" as const };
  if ("reason" in source) return source;
  const { points, cubics: curves, end } = centerline(world, river, source, scale, settings.curveAlpha);
  if (points.length > settings.maxSourcePoints) return { reason: "source-budget" as const };
  if (!curves?.length) return { reason: "invalid-curve" as const };
  let flux = 0;
  const widths = settleEndWidth(
    points.map((p, i) => {
      flux = Math.max(flux, p[2]);
      return (
        physicalRiverWidth(
          riverDisplayOffset({
            flux,
            pointIndex: i,
            widthFactor: source.widthFactor,
            startingWidth: source.sourceWidth
          })
        ) * scale
      );
    }),
    end
  );
  if (widths.some(w => !Number.isFinite(w) || w < 0) || !widths.some(w => w > 0))
    return { reason: "invalid-width" as const };
  return { curves, widths, scale, source: source.source, warnings: source.warnings };
}
function buildResolvedGeometry(
  line: (
    source: WorldRiverSource,
    scale: number,
    alpha: number
  ) => {
    points: [number, number, number][];
    cubics: import("./riverCurveGeometry").RiverCubic[] | null;
    end: { arcFraction: number } | null;
  },
  riverId: number,
  geometryVersion: number,
  source: ReturnType<typeof resolveSource>,
  metersPerMapUnit: number,
  settings: WorldRiverGeometrySettings
): WorldRiverGeometryResult {
  const base = {
    riverId,
    geometryVersion,
    metersPerMapUnit,
    source: "reason" in source ? ("cells" as const) : source.source,
    warnings: "reason" in source ? [] : source.warnings
  };
  if (!Number.isFinite(metersPerMapUnit) || metersPerMapUnit <= 0) return { ...base, reason: "invalid-scale" };
  if ("reason" in source) return { ...base, reason: source.reason };
  const { points: meandered, cubics, end } = line(source, metersPerMapUnit, settings.curveAlpha);
  if (meandered.length > settings.maxSourcePoints) return { ...base, reason: "source-budget" };
  const widths: number[] = [];
  let flux = 0;
  for (let i = 0; i < meandered.length; i++) {
    flux = Math.max(flux, meandered[i][2]);
    const offset = riverDisplayOffset({
      flux,
      pointIndex: i,
      widthFactor: source.widthFactor,
      startingWidth: source.sourceWidth
    });
    const widthMeters = physicalRiverWidth(offset) * metersPerMapUnit;
    if (!Number.isFinite(widthMeters) || widthMeters < 0 || (widthMeters === 0 && !settings.banks.allowDrySource))
      return { ...base, reason: "invalid-width" };
    widths.push(widthMeters);
  }
  settleEndWidth(widths, end);
  if (!widths.some(width => width > 0)) return { ...base, reason: "invalid-width" };
  const built = cubics
    ? buildCubicRiverAxis(riverId, geometryVersion, cubics, settings.precision)
    : ({ reason: "invalid-curve" } as const);
  if (!("axis" in built)) return { ...base, reason: built.reason };
  const axis = built.axis;
  // Widths depend on the original meander samples, never on display subdivisions.
  const survey: RiverWidthSurvey[] = meandered.map((_, i) => ({
    arcLengthMeters: i === axis.segments.length ? axis.length : axis.segments[i].arcStart,
    widthMeters: widths[i]
  }));
  const physical = buildPhysicalRiverGeometry(axis, survey, settings.banks);
  if (!("geometry" in physical)) return { ...base, reason: physical.reason };
  const bounds: RiverGeometryBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const ring of physical.geometry.water.rings)
    for (const p of ring) {
      bounds.minX = Math.min(bounds.minX, p[0]);
      bounds.minY = Math.min(bounds.minY, p[1]);
      bounds.maxX = Math.max(bounds.maxX, p[0]);
      bounds.maxY = Math.max(bounds.maxY, p[1]);
    }
  return { ...base, ...physical, bounds };
}
/** Pure entry point with an explicitly allocated version; never writes the world. */
export function buildWorldRiverGeometry(
  world: Readonly<WorldContext>,
  river: Readonly<River>,
  distanceUnit: string,
  geometryVersion: number,
  settings: WorldRiverGeometrySettings
): WorldRiverGeometryResult {
  return buildResolvedGeometry(
    (resolved, scale, alpha) => centerline(world, river, resolved, scale, alpha),
    river.i,
    geometryVersion,
    resolveSource(world, river, settings.maxSourcePoints),
    mapUnitMeters(world.distanceScale, distanceUnit),
    settings
  );
}
/** Conservative occupied bounds even when an offset polygon is unresolved.
 * The Bézier convex hull plus maximum physical half-width encloses every reach.
 * Missing/corrupt source remains unbounded; it cannot be ignored during placement. */
export function worldRiverOccupiedBounds(
  world: Readonly<WorldContext>,
  river: Readonly<River>,
  unit: string,
  settings: WorldRiverGeometrySettings
): RiverGeometryBounds | null {
  const source = resolveSource(world, river, settings.maxSourcePoints);
  const scale = mapUnitMeters(world.distanceScale, unit);
  if ("reason" in source || !Number.isFinite(scale) || scale <= 0) return null;
  const { points, cubics: curves } = centerline(world, river, source, scale, settings.curveAlpha);
  if (points.length > settings.maxSourcePoints) return null;
  if (!curves?.length) return null;
  let flux = 0,
    halfWidth = 0;
  for (let i = 0; i < points.length; i++) {
    flux = Math.max(flux, points[i][2]);
    const width =
      physicalRiverWidth(
        riverDisplayOffset({ flux, pointIndex: i, widthFactor: source.widthFactor, startingWidth: source.sourceWidth })
      ) * scale;
    if (!Number.isFinite(width) || width < 0) return null;
    halfWidth = Math.max(halfWidth, width / 2);
  }
  const controls = curves.flat();
  return {
    minX: Math.min(...controls.map(p => p[0])) - halfWidth,
    minY: Math.min(...controls.map(p => p[1])) - halfWidth,
    maxX: Math.max(...controls.map(p => p[0])) + halfWidth,
    maxY: Math.max(...controls.map(p => p[1])) + halfWidth
  };
}

function freezeResult<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeResult(child);
    Object.freeze(value);
  }
  return value;
}
/** Session-scoped cache. Versions are explicit monotonic IDs, not coordinate hashes.
 * Geometry, physical widths, units and precision changes invalidate success AND failure.
 * Archives preserve versions only when current source and precision match exactly.
 */
export class WorldRiverGeometryRegistry {
  private waterValidation = new PhysicalWaterValidationCache();
  private waterIndex: PhysicalWaterIndex | undefined;
  get waterValidationStats() {
    return this.waterValidation.stats;
  }
  getWaterIndex(waters: readonly PhysicalWaterPolygon[]): PhysicalWaterIndex | null {
    const index = PhysicalWaterIndex.build(waters, this.waterValidation, this.waterIndex);
    this.waterIndex = index ?? undefined;
    return index;
  }

  private entries = new WeakMap<object, Map<number, { key: string; result: WorldRiverGeometryResult }>>();
  private nextVersion = 1;
  private buildCount = 0;
  private cacheHits = 0;
  get stats() {
    return { builds: this.buildCount, cacheHits: this.cacheHits };
  }
  /** Save all current rivers; functions and mutable world arrays are never archived. */
  saveVersions(
    world: Readonly<WorldContext>,
    distanceUnit: string,
    settings: WorldRiverGeometrySettings,
    worldIdentity: string,
    budgets: { maxJsonCharacters: number; maxRivers: number }
  ): string | null {
    if (!validVersionArchiveBudgets(budgets) || !worldIdentity || world.pack.rivers.length > budgets.maxRivers)
      return null;
    const ids = new Set<number>();
    const rivers: { riverId: number; geometryVersion: number; sourceKey: string }[] = [];
    for (const river of world.pack.rivers) {
      if (ids.has(river.i)) return null;
      ids.add(river.i);
      const result = this.get(world, river, distanceUnit, settings);
      if (!("geometry" in result)) return null;
      rivers.push({
        riverId: river.i,
        geometryVersion: result.geometryVersion,
        sourceKey: this.entries.get(world.pack)!.get(river.i)!.key
      });
    }
    const json = JSON.stringify({
      schemaVersion: 1,
      algorithmVersion: 1,
      worldIdentity,
      nextVersion: this.nextVersion,
      rivers
    });
    return json.length <= budgets.maxJsonCharacters ? json : null;
  }
  /** Build a new registry atomically; saved data never changes the supplied world. */
  static restoreVersions(
    json: string,
    world: Readonly<WorldContext>,
    distanceUnit: string,
    settings: WorldRiverGeometrySettings,
    worldIdentity: string,
    budgets: { maxJsonCharacters: number; maxRivers: number }
  ): WorldRiverGeometryRegistry | null {
    if (
      !validVersionArchiveBudgets(budgets) ||
      !worldIdentity ||
      json.length > budgets.maxJsonCharacters ||
      world.pack.rivers.length > budgets.maxRivers
    )
      return null;
    let saved: {
      schemaVersion: number;
      algorithmVersion: number;
      worldIdentity: string;
      nextVersion: number;
      rivers: { riverId: number; geometryVersion: number; sourceKey: string }[];
    };
    try {
      saved = JSON.parse(json);
    } catch {
      return null;
    }
    if (
      !saved ||
      Object.keys(saved).sort().join() !== "algorithmVersion,nextVersion,rivers,schemaVersion,worldIdentity" ||
      saved.schemaVersion !== 1 ||
      saved.algorithmVersion !== 1 ||
      saved.worldIdentity !== worldIdentity ||
      !Number.isSafeInteger(saved.nextVersion) ||
      saved.nextVersion < 1 ||
      !Array.isArray(saved.rivers) ||
      saved.rivers.length !== world.pack.rivers.length
    )
      return null;
    const currentRivers = new Map(world.pack.rivers.map(river => [river.i, river]));
    if (currentRivers.size !== world.pack.rivers.length) return null;
    const registry = new WorldRiverGeometryRegistry();
    const ids = new Set<number>(),
      versions = new Set<number>();
    const entries = new Map<number, { key: string; result: WorldRiverGeometryResult }>();
    for (const record of saved.rivers) {
      if (
        !record ||
        Object.keys(record).sort().join() !== "geometryVersion,riverId,sourceKey" ||
        !Number.isSafeInteger(record.riverId) ||
        record.riverId < 0 ||
        ids.has(record.riverId) ||
        !Number.isSafeInteger(record.geometryVersion) ||
        record.geometryVersion < 1 ||
        record.geometryVersion >= saved.nextVersion ||
        versions.has(record.geometryVersion) ||
        typeof record.sourceKey !== "string"
      )
        return null;
      ids.add(record.riverId);
      versions.add(record.geometryVersion);
      const river = currentRivers.get(record.riverId);
      if (!river) return null;
      const current = registry.get(world, river, distanceUnit, settings);
      const key = registry.entries.get(world.pack)!.get(river.i)!.key;
      if (!("geometry" in current) || key !== record.sourceKey) return null;
      const result = freezeResult(
        buildWorldRiverGeometry(world, river, distanceUnit, record.geometryVersion, settings)
      );
      if (!("geometry" in result)) return null;
      entries.set(river.i, { key, result });
    }
    registry.entries.set(world.pack, entries);
    registry.nextVersion = saved.nextVersion;
    return registry;
  }
  get(
    world: Readonly<WorldContext>,
    river: Readonly<River>,
    distanceUnit: string,
    settings: WorldRiverGeometrySettings
  ): WorldRiverGeometryResult {
    const source = resolveSource(world, river, settings.maxSourcePoints);
    const scale = mapUnitMeters(world.distanceScale, distanceUnit);
    const key = JSON.stringify([
      source,
      scale,
      settings.curveAlpha,
      settings.precision.arcToleranceMeters,
      settings.precision.maxIntegrationDepth,
      settings.precision.maxEvaluations,
      settings.banks.maxStepMeters,
      settings.banks.maxChordErrorMeters,
      settings.banks.maxSamples,
      settings.maxSourcePoints,
      ...(settings.banks.allowDrySource ? ["dry-source-tip"] : []),
      ...coastCutKey(world, river, source)
    ]);
    let entries = this.entries.get(world.pack);
    if (!entries) {
      entries = new Map();
      this.entries.set(world.pack, entries);
    }
    const previous = entries.get(river.i);
    if (previous?.key === key) {
      this.cacheHits++;
      return previous.result;
    }
    if (!Number.isSafeInteger(this.nextVersion) || this.nextVersion >= Number.MAX_SAFE_INTEGER)
      throw new RangeError("River geometry version allocator exhausted");
    const result = freezeResult(
      buildResolvedGeometry(
        (resolved, metres, alpha) => centerline(world, river, resolved, metres, alpha),
        river.i,
        this.nextVersion++,
        source,
        scale,
        settings
      )
    );
    entries.set(river.i, { key, result });
    this.buildCount++;
    return result;
  }
}

function validVersionArchiveBudgets(budgets: { maxJsonCharacters: number; maxRivers: number }): boolean {
  return (
    Number.isSafeInteger(budgets.maxJsonCharacters) &&
    budgets.maxJsonCharacters > 0 &&
    Number.isSafeInteger(budgets.maxRivers) &&
    budgets.maxRivers >= 0
  );
}

export type { RiverGeometryBounds } from "./riverGeometryBounds";
export type { WorldRiverGeometryResult, WorldRiverGeometrySettings } from "./worldRiverGeometry.types";
