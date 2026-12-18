import {
  applyTerrainWoodland,
  classifyReliefRange
} from "@/city-editor/generators/vector/generation/terrainGeneration";
import { Heap } from "@/city-editor/generators/vector/geometry/heap";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { gridToLatticePart, type HeightmapGrid } from "@/city-editor/generators/vector/terrain/heightmapEngine";
import {
  buildRiverFromCenterline,
  computePriorityFloodFlow,
  type ExtractedRiver,
  type ExtractedWaterBody,
  extractHeightmapRivers,
  extractStandingWaterBodies,
  extractWaterPolygonsFromCellMask,
  measureRiverHydrologyMetrics,
  type PriorityFloodResult,
  type RiverHydrologyMetrics
} from "@/city-editor/generators/vector/terrain/heightmapHydrology";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorReliefLatticePart, VectorWaterSource } from "@/city-editor/types/vector/relief";
import { commitVectorBeside } from "./objects";
import { extractSculptableGrid, MAX_SCULPT_ELEVATION_METERS, MIN_SCULPT_ELEVATION_METERS } from "./terrainSculpt";

export const MAX_TERRAIN_WATER_SOURCES = 16;
export const DEFAULT_WATER_SOURCE_DISCHARGE = 5.0;
export const MIN_WATER_SOURCE_DISCHARGE = 0.1;
export const MAX_WATER_SOURCE_DISCHARGE = 200;
/** Equilibrium evaporation/seepage rate per m²: discharge 1.0 balances ~3,500 m² endorheic lake. */
export const WATER_SOURCE_EVAP_PER_M2 = 1 / 3500;
export const MIN_SOURCE_LAKE_AREA_M2 = 400;

export type TerrainHydrologyRiverMode = "from-sources" | "retrace-existing" | "drainage" | "keep-rivers";

export interface TerrainHydrologyRecalcOptions {
  /** Global flood level (m). Pass `null` to clear an existing flood level, or omit to preserve. */
  floodLevelMeters?: number | null;
  /** Whether to re-extract standing waterbodies (sea / lakes). Default true. */
  updateStandingWater?: boolean;
  /** Minimum depression depth (m) for non-source elevated lakes. */
  minDepressionDepthMeters?: number;
  /** River derivation strategy. Auto-resolved when omitted. */
  riverMode?: TerrainHydrologyRiverMode;
  /** Target river count in `drainage` mode (0..2). Default 1. */
  riverCount?: 0 | 1 | 2;
  /** River width multiplier (0.5..2.0). Default 1.0. */
  riverWidthScale?: number;
  /** Lateral search band half-width (m) in `retrace-existing` mode. Default 64. */
  guideSearchHalfWidthMeters?: number;
  /** Whether to update woodland patches after hydrology recalculation. Default true. */
  updateWoodland?: boolean;
  /** Explicitly allow running full river/shore replacement on an urban/walled document. Default false. */
  allowUrbanOverride?: boolean;
}

export type TerrainHydrologySafetyCheck = { safe: true } | { safe: false; reason: "urban" | "walls" | "bridges" };

export interface WaterSourceSimulationResult {
  waterBodies: ExtractedWaterBody[];
  waterLevels: Record<string, number>;
  rivers: ExtractedRiver[];
  metrics: RiverHydrologyMetrics;
  elapsedMs: number;
}

export interface TerrainHydrologyRecalcResult {
  document: VectorCityDocument;
  riverCount: number;
  lakeCount: number;
  hasCoast: boolean;
  riverMode: TerrainHydrologyRiverMode;
  elapsedMs: number;
  metrics: RiverHydrologyMetrics;
}

const DC8 = new Int32Array([-1, 1, 0, 0, -1, 1, -1, 1]);
const DR8 = new Int32Array([0, 0, -1, 1, -1, -1, 1, 1]);
const STEP8 = new Float64Array([1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2]);

const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));
const round2 = (value: number): number => Math.round(value * 100) / 100 || 0;

function cellToWorld(grid: HeightmapGrid, idx: number): Point {
  const col = idx % grid.columns;
  const row = (idx - col) / grid.columns;
  return [round2(grid.origin[0] + col * grid.spacingMeters), round2(grid.origin[1] + row * grid.spacingMeters)];
}

function worldToCellIndex(grid: HeightmapGrid, point: Point): number {
  const col = clamp(Math.round((point[0] - grid.origin[0]) / grid.spacingMeters), 0, grid.columns - 1);
  const row = clamp(Math.round((point[1] - grid.origin[1]) / grid.spacingMeters), 0, grid.rows - 1);
  return row * grid.columns + col;
}

function resamplePointsUniform(pts: readonly Point[], spacingMeters: number): Point[] {
  if (pts.length <= 2) return pts.map(p => [p[0], p[1]]);
  const out: Point[] = [[pts[0][0], pts[0][1]]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    acc += seg;
    if (acc >= spacingMeters || i === pts.length - 1) {
      out.push([pts[i][0], pts[i][1]]);
      acc = 0;
    }
  }
  return out;
}

/** Checks whether replacing rivers and shorelines on `doc` is safe without breaking urban fabric, walls, or bridges. */
export function canRecalculateHydrologySafely(doc: Readonly<VectorCityDocument>): TerrainHydrologySafetyCheck {
  if (doc.urban) return { safe: false, reason: "urban" };
  if (Object.values(doc.paths).some(p => p.role === "wall")) return { safe: false, reason: "walls" };
  if (Object.keys(doc.connections.bridges).length > 0) return { safe: false, reason: "bridges" };
  return { safe: true };
}

function ensureSculptRelief(source: VectorCityDocument, doc: VectorCityDocument): void {
  doc.environment = doc.environment ?? { features: {}, hidden: [] };
  if (!doc.environment.relief) {
    const { grid } = extractSculptableGrid(source);
    doc.environment.relief = {
      version: 1,
      source: "settings",
      seed: 1,
      parts: [gridToLatticePart(grid)],
      earthworks: []
    };
  }
}

/** Adds a new terrain water source (`VectorWaterSource`) at `position`. */
export function addTerrainWaterSource(
  source: VectorCityDocument,
  position: Point,
  discharge = DEFAULT_WATER_SOURCE_DISCHARGE,
  kind: "spring" | "inflow" = "spring"
): { document: VectorCityDocument; sourceId: string } {
  const half = source.frame.extentMeters / 2;
  if (
    !Array.isArray(position) ||
    position.length !== 2 ||
    !Number.isFinite(position[0]) ||
    !Number.isFinite(position[1]) ||
    Math.abs(position[0]) > half ||
    Math.abs(position[1]) > half
  ) {
    throw new Error("water-source-position");
  }
  const existing = source.environment?.relief?.waterSources ?? [];
  if (existing.length >= MAX_TERRAIN_WATER_SOURCES) {
    throw new Error("water-source-limit");
  }
  const usedIds = new Set(existing.map(s => s.id));
  let n = 1;
  while (usedIds.has(`source-${n}`)) n++;
  const sourceId = `source-${n}`;
  const clampedDischarge = round2(
    clamp(
      Number.isFinite(discharge) ? discharge : DEFAULT_WATER_SOURCE_DISCHARGE,
      MIN_WATER_SOURCE_DISCHARGE,
      MAX_WATER_SOURCE_DISCHARGE
    )
  );
  const entry: VectorWaterSource = {
    id: sourceId,
    position: [round2(position[0]), round2(position[1])],
    discharge: clampedDischarge,
    kind
  };
  const document = commitVectorBeside(source, doc => {
    ensureSculptRelief(source, doc);
    const list = [...(doc.environment!.relief!.waterSources ?? []), entry];
    doc.environment!.relief = {
      ...doc.environment!.relief!,
      waterSources: list
    };
    return undefined;
  });
  return { document, sourceId };
}

/** Updates an existing water source's position, discharge, or kind. */
export function updateTerrainWaterSource(
  source: VectorCityDocument,
  id: string,
  patch: { position?: Point; discharge?: number; kind?: "spring" | "inflow" }
): VectorCityDocument {
  const existing = source.environment?.relief?.waterSources ?? [];
  if (!existing.some(s => s.id === id)) return source;
  const half = source.frame.extentMeters / 2;
  if (
    patch.position &&
    (!Number.isFinite(patch.position[0]) ||
      !Number.isFinite(patch.position[1]) ||
      Math.abs(patch.position[0]) > half ||
      Math.abs(patch.position[1]) > half)
  ) {
    throw new Error("water-source-position");
  }

  return commitVectorBeside(source, doc => {
    const prev = doc.environment?.relief?.waterSources ?? [];
    doc.environment!.relief = {
      ...doc.environment!.relief!,
      waterSources: prev.map(item => {
        if (item.id !== id) return item;
        return {
          ...item,
          ...(patch.position ? { position: [round2(patch.position[0]), round2(patch.position[1])] as Point } : {}),
          ...(patch.discharge !== undefined
            ? {
                discharge: round2(
                  clamp(
                    Number.isFinite(patch.discharge) ? patch.discharge : item.discharge,
                    MIN_WATER_SOURCE_DISCHARGE,
                    MAX_WATER_SOURCE_DISCHARGE
                  )
                )
              }
            : {}),
          ...(patch.kind ? { kind: patch.kind } : {})
        };
      })
    };
    return undefined;
  });
}

/** Removes a water source by id. */
export function removeTerrainWaterSource(source: VectorCityDocument, id: string): VectorCityDocument {
  const existing = source.environment?.relief?.waterSources ?? [];
  if (!existing.some(s => s.id === id)) return source;
  return commitVectorBeside(source, doc => {
    const next = (doc.environment?.relief?.waterSources ?? []).filter(s => s.id !== id);
    const relief = { ...doc.environment!.relief! };
    if (next.length > 0) relief.waterSources = next;
    else delete relief.waterSources;
    doc.environment!.relief = relief;
    return undefined;
  });
}

/** Sets or clears the document's `floodLevelMeters` setting. */
export function setTerrainFloodLevel(
  source: VectorCityDocument,
  floodLevelMeters: number | undefined
): VectorCityDocument {
  return commitVectorBeside(source, doc => {
    ensureSculptRelief(source, doc);
    const relief = { ...doc.environment!.relief! };
    if (floodLevelMeters === undefined) {
      delete relief.floodLevelMeters;
    } else {
      relief.floodLevelMeters = round2(
        clamp(floodLevelMeters, MIN_SCULPT_ELEVATION_METERS, MAX_SCULPT_ELEVATION_METERS)
      );
    }
    doc.environment!.relief = relief;
    return undefined;
  });
}

interface FillBasinOutcome {
  cells: number[];
  waterLevel: number;
  areaM2: number;
  spilled: boolean;
  spillCell: number;
  spillFromCell: number;
  outflowQ: number;
}

/**
 * Fills a local terrain depression from `startIdx` upward using a min-heap until either:
 * - evaporative/seepage equilibrium `areaM2 * WATER_SOURCE_EVAP_PER_M2 >= inflowQ` is reached (endorheic lake), or
 * - water spills over the lowest rim onto an exterior downhill cell / base water / grid border (exorheic lake).
 */
function fillBasinFromCell(
  startIdx: number,
  inflowQ: number,
  baseMask: Uint8Array,
  grid: HeightmapGrid,
  flow: PriorityFloodResult,
  visitedStamp: Int32Array,
  stamp: number
): FillBasinOutcome {
  const cols = grid.columns;
  const rows = grid.rows;
  const elev = grid.elevations;
  const cellArea = grid.spacingMeters * grid.spacingMeters;

  const heap = new Heap();
  visitedStamp[startIdx] = stamp;
  heap.push(startIdx, elev[startIdx]);

  const cells: number[] = [];
  let currentLevel = elev[startIdx];
  let spilled = false;
  let spillCell = -1;
  let spillFromCell = startIdx;

  for (;;) {
    const u = heap.pop();
    if (u === undefined) break;

    const c = u % cols;
    const r = (u - c) / cols;
    const isBorder = c === 0 || c === cols - 1 || r === 0 || r === rows - 1;
    const hu = elev[u];

    if (cells.length > 0) {
      if (isBorder || baseMask[u] === 1) {
        spilled = true;
        spillCell = u;
        break;
      }
      // Priority-Flood's `filled[u]` is the minimax elevation required to escape `u` to the border/sea.
      // Once `u` is strictly below `currentLevel` AND its escape elevation is below `currentLevel`, `u` is outside the rim.
      if (hu < currentLevel - 1e-4 && flow.filled[u] < currentLevel - 1e-3) {
        spilled = true;
        spillCell = u;
        break;
      }
    }

    if (hu > currentLevel) currentLevel = hu;
    cells.push(u);
    spillFromCell = u;

    const areaM2 = cells.length * cellArea;
    if (cells.length >= 4 && areaM2 * WATER_SOURCE_EVAP_PER_M2 >= inflowQ) {
      spilled = false;
      break;
    }

    for (let k = 0; k < 8; k++) {
      const nc = c + DC8[k];
      const nr = r + DR8[k];
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nb = nr * cols + nc;
      if (visitedStamp[nb] === stamp) continue;
      visitedStamp[nb] = stamp;
      heap.push(nb, elev[nb]);
    }
  }

  const areaM2 = cells.length * cellArea;
  const outflowQ = spilled ? Math.max(0.5, inflowQ - areaM2 * WATER_SOURCE_EVAP_PER_M2) : 0;
  return {
    cells,
    waterLevel: currentLevel,
    areaM2,
    spilled,
    spillCell,
    spillFromCell,
    outflowQ
  };
}

interface SimulatedLakeRecord {
  id: string;
  seedCell: number;
  cells: number[];
  waterLevel: number;
  inflowQ: number;
  outflowQ: number;
  spilled: boolean;
  spillCell: number;
  spillFromCell: number;
}

interface RawRiverTrace {
  cells: number[];
  cellQs: number[];
}

function steepestDownhillNeighbor(grid: HeightmapGrid, idx: number): number {
  const cols = grid.columns;
  const rows = grid.rows;
  const c = idx % cols;
  const r = (idx - c) / cols;
  const h = grid.elevations[idx];
  let bestNb = -1;
  let bestSlope = 0;
  for (let k = 0; k < 8; k++) {
    const nc = c + DC8[k];
    const nr = r + DR8[k];
    if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
    const nb = nr * cols + nc;
    const slope = (h - grid.elevations[nb]) / STEP8[k];
    if (slope > bestSlope) {
      bestSlope = slope;
      bestNb = nb;
    }
  }
  return bestNb;
}

/**
 * Simulates physical Fill-Spill lake and river formation from placed `VectorWaterSource`s
 * (and optional `floodLevelMeters` base standing water).
 */
export function simulateWaterSourcesHydrology(
  grid: HeightmapGrid,
  sources: readonly VectorWaterSource[],
  options?: {
    floodLevelMeters?: number;
    riverWidthScale?: number;
    lattice?: VectorReliefLatticePart;
  }
): WaterSourceSimulationResult {
  const startMs = performance.now();
  const cols = grid.columns;
  const rows = grid.rows;
  const total = cols * rows;
  const lattice = options?.lattice ?? gridToLatticePart(grid);
  const widthScale = clamp(options?.riverWidthScale ?? 1.0, 0.3, 3.0);

  const baseBodies: ExtractedWaterBody[] =
    options?.floodLevelMeters !== undefined
      ? extractStandingWaterBodies(grid, {
          waterLevelMeters: options.floodLevelMeters,
          minLakeAreaMeters2: 600,
          minIslandAreaMeters2: 200
        })
      : [];
  const baseMask = new Uint8Array(total);
  for (const body of baseBodies) {
    for (const idx of body.cellIndices) baseMask[idx] = 1;
  }

  if (!sources.length) {
    const waterLevels: Record<string, number> = {};
    for (const b of baseBodies) waterLevels[b.id] = b.waterLevelMeters;
    return {
      waterBodies: baseBodies,
      waterLevels,
      rivers: [],
      metrics: {
        riverCount: 0,
        monotonicDownstream: true,
        meanThalwegOffsetMeters: 0,
        maxThalwegOffsetMeters: 0
      },
      elapsedMs: performance.now() - startMs
    };
  }

  const flow = computePriorityFloodFlow(grid, baseMask);
  const visitedStamp = new Int32Array(total);
  let stamp = 0;

  let lakes: SimulatedLakeRecord[] = [];
  let lakeOwner = new Int32Array(total).fill(-1);
  let finalTraces: RawRiverTrace[] = [];

  const maxTraceSteps = cols + rows;
  const maxPasses = 3;

  for (let pass = 0; pass < maxPasses; pass++) {
    const nextTraces: RawRiverTrace[] = [];
    const lakeInflows = new Float64Array(lakes.length);
    const lakeSpillTraced = new Uint8Array(lakes.length);
    let createdNewLake = false;

    const traceFlowFrom = (startCell: number, initialQ: number, initialSkipLakeId = -1) => {
      let cur = startCell;
      let q = initialQ;
      let skipLakeId = initialSkipLakeId;
      let chain = 0;
      const segCells: number[] = [];
      const segQs: number[] = [];
      const localVisited = new Set<number>();

      for (let step = 0; step < maxTraceSteps; step++) {
        segCells.push(cur);
        segQs.push(q);
        localVisited.add(cur);

        const c = cur % cols;
        const r = (cur - c) / cols;
        const isBorder = c === 0 || c === cols - 1 || r === 0 || r === rows - 1;
        if (isBorder || baseMask[cur] === 1) break;

        const existingLakeId = lakeOwner[cur];
        if (existingLakeId >= 0 && existingLakeId !== skipLakeId) {
          lakeInflows[existingLakeId] += q;
          const lake = lakes[existingLakeId];
          if (lake.spilled && lake.spillCell >= 0 && !lakeSpillTraced[existingLakeId] && chain < 8) {
            lakeSpillTraced[existingLakeId] = 1;
            if (segCells.length >= 2) nextTraces.push({ cells: [...segCells], cellQs: [...segQs] });
            segCells.length = 0;
            segQs.length = 0;
            chain++;
            cur = lake.spillCell;
            q = lake.outflowQ;
            skipLakeId = existingLakeId;
            continue;
          }
          break;
        }

        const nextCell = steepestDownhillNeighbor(grid, cur);
        if (nextCell >= 0 && !localVisited.has(nextCell)) {
          cur = nextCell;
          skipLakeId = -1;
          continue;
        }

        // Local depression bottom: run Fill-Spill from `cur`.
        const outcome = fillBasinFromCell(cur, q, baseMask, grid, flow, visitedStamp, ++stamp);
        if (outcome.cells.length >= 2) {
          const lid = lakes.length;
          lakes.push({
            id: `source-lake:${lid + 1}`,
            seedCell: cur,
            cells: outcome.cells,
            waterLevel: outcome.waterLevel,
            inflowQ: q,
            outflowQ: outcome.outflowQ,
            spilled: outcome.spilled,
            spillCell: outcome.spillCell,
            spillFromCell: outcome.spillFromCell
          });
          for (const cell of outcome.cells) {
            if (lakeOwner[cell] === -1) lakeOwner[cell] = lid;
          }
          createdNewLake = true;
          if (segCells.length >= 2) nextTraces.push({ cells: [...segCells], cellQs: [...segQs] });
          segCells.length = 0;
          segQs.length = 0;

          if (outcome.spilled && outcome.spillCell >= 0 && chain < 8) {
            chain++;
            if (outcome.spillFromCell !== outcome.spillCell) {
              segCells.push(outcome.spillFromCell);
              segQs.push(outcome.outflowQ);
            }
            cur = outcome.spillCell;
            q = outcome.outflowQ;
            skipLakeId = lid;
            continue;
          }
        }
        break;
      }

      if (segCells.length >= 2) {
        nextTraces.push({ cells: segCells, cellQs: segQs });
      }
    };

    for (const src of sources) {
      const startIdx = worldToCellIndex(grid, src.position);
      traceFlowFrom(startIdx, src.discharge);
    }

    finalTraces = nextTraces;

    let inflowUpdated = false;
    const rebuiltLakes: SimulatedLakeRecord[] = [];
    for (let lid = 0; lid < lakes.length; lid++) {
      const prev = lakes[lid];
      const mergedInflow = Math.max(prev.inflowQ, lakeInflows[lid]);
      if (Math.abs(mergedInflow - prev.inflowQ) > 0.05) {
        inflowUpdated = true;
        const outcome = fillBasinFromCell(prev.seedCell, mergedInflow, baseMask, grid, flow, visitedStamp, ++stamp);
        rebuiltLakes.push({
          ...prev,
          cells: outcome.cells,
          waterLevel: outcome.waterLevel,
          inflowQ: mergedInflow,
          outflowQ: outcome.outflowQ,
          spilled: outcome.spilled,
          spillCell: outcome.spillCell,
          spillFromCell: outcome.spillFromCell
        });
      } else {
        rebuiltLakes.push(prev);
      }
    }

    if (!createdNewLake && !inflowUpdated) break;
    lakes = rebuiltLakes;
    lakeOwner = new Int32Array(total).fill(-1);
    for (let lid = 0; lid < lakes.length; lid++) {
      for (const cell of lakes[lid].cells) {
        if (lakeOwner[cell] === -1) lakeOwner[cell] = lid;
      }
    }
  }

  // Extract lake polygons from finalized lake cells.
  const waterBodies: ExtractedWaterBody[] = [...baseBodies];
  const waterLevels: Record<string, number> = {};
  for (const b of baseBodies) waterLevels[b.id] = b.waterLevelMeters;

  const occupiedLakeCells = new Uint8Array(baseMask);
  for (const lake of lakes) {
    const mask = new Uint8Array(total);
    let usableCount = 0;
    for (const cell of lake.cells) {
      if (occupiedLakeCells[cell]) continue;
      mask[cell] = 1;
      usableCount++;
    }
    if (usableCount < 3) continue;
    const extracted = extractWaterPolygonsFromCellMask(grid, mask, round2(lake.waterLevel), {
      minAreaMeters2: MIN_SOURCE_LAKE_AREA_M2,
      minIslandAreaMeters2: 180
    });
    if (!extracted) continue;
    for (const cell of extracted.cellIndices) occupiedLakeCells[cell] = 1;
    const level = round2(lake.waterLevel);
    waterBodies.push({
      id: lake.id,
      kind: "lake",
      waterLevelMeters: level,
      areaMeters2: extracted.areaMeters2,
      polygons: extracted.polygons,
      cellIndices: extracted.cellIndices
    });
    waterLevels[lake.id] = level;
  }

  // Accumulate discharge across merged river traces so downstream trunks widen naturally.
  const cellFlowQ = new Float32Array(total);
  for (const trace of finalTraces) {
    const seenInTrace = new Set<number>();
    for (let i = 0; i < trace.cells.length; i++) {
      const cell = trace.cells[i];
      if (seenInTrace.has(cell)) continue;
      seenInTrace.add(cell);
      cellFlowQ[cell] += trace.cellQs[i];
    }
  }

  // Deduplicate overlapping downstream segments at confluences (tributary stops at the junction).
  const occupiedStreamCell = new Uint8Array(total);
  const rivers: ExtractedRiver[] = [];
  const halfWidthForQ = (q: number) => clamp(1.2 + Math.sqrt(Math.max(0.1, q)) * 1.45 * widthScale, 1.5, 22.0);

  const sortedTraces = [...finalTraces].sort((a, b) => b.cells.length - a.cells.length);
  for (const trace of sortedTraces) {
    const trimmedCells: number[] = [];
    for (let i = 0; i < trace.cells.length; i++) {
      const cell = trace.cells[i];
      trimmedCells.push(cell);
      if (i > 0 && occupiedStreamCell[cell]) break;
      occupiedStreamCell[cell] = 1;
    }
    if (trimmedCells.length < 3) continue;

    const rawPts = trimmedCells.map(cell => cellToWorld(grid, cell));
    const qStart = cellFlowQ[trimmedCells[0]] || trace.cellQs[0] || 1;
    const qEnd = cellFlowQ[trimmedCells[trimmedCells.length - 1]] || trace.cellQs[trace.cellQs.length - 1] || qStart;
    const upHalf = halfWidthForQ(qStart);
    const downHalf = Math.max(upHalf, halfWidthForQ(qEnd));

    const river = buildRiverFromCenterline(`terrain-river:${rivers.length}`, rawPts, lattice, grid.spacingMeters, {
      upstreamHalfWidthMeters: upHalf,
      downstreamHalfWidthMeters: downHalf,
      role: rivers.length === 0 ? "main" : "tributary",
      minLengthMeters: Math.max(24, grid.spacingMeters * 2.5)
    });
    if (river) rivers.push(river);
  }

  const metrics = measureRiverHydrologyMetrics(grid, rivers, lattice);
  return {
    waterBodies,
    waterLevels,
    rivers,
    metrics,
    elapsedMs: performance.now() - startMs
  };
}

/**
 * Recalculates standing water (from `floodLevelMeters` / depressions), rivers (`from-sources`,
 * `retrace-existing`, `drainage`, or `keep-rivers`), and woodland for a sculpted document.
 */
export function recalculateTerrainHydrology(
  source: VectorCityDocument,
  options: TerrainHydrologyRecalcOptions = {}
): TerrainHydrologyRecalcResult {
  const startMs = performance.now();
  if (!options.allowUrbanOverride && !canRecalculateHydrologySafely(source).safe) {
    throw new Error("hydrology-urban-protected");
  }

  const { grid } = extractSculptableGrid(source);
  const lattice = gridToLatticePart(grid);
  const existingRelief = source.environment?.relief;
  const waterSources = existingRelief?.waterSources ?? [];
  const resolvedFloodLevel =
    options.floodLevelMeters === null ? undefined : (options.floodLevelMeters ?? existingRelief?.floodLevelMeters);

  const autoRivers = Object.values(source.paths).filter(
    p => p.role === "river" && p.origin === "automatic" && p.editPolicy !== "fixed"
  );
  const riverMode: TerrainHydrologyRiverMode =
    options.riverMode ??
    (waterSources.length > 0 ? "from-sources" : autoRivers.length > 0 ? "retrace-existing" : "drainage");
  const riverWidthScale = clamp(options.riverWidthScale ?? 1.0, 0.4, 2.5);
  const updateStandingWater = options.updateStandingWater !== false;

  let waterBodies: ExtractedWaterBody[] = [];
  let waterLevels: Record<string, number> = { ...(existingRelief?.waterLevels ?? {}) };
  let rivers: ExtractedRiver[] = [];
  let metrics: RiverHydrologyMetrics = {
    riverCount: 0,
    monotonicDownstream: true,
    meanThalwegOffsetMeters: 0,
    maxThalwegOffsetMeters: 0
  };

  if (riverMode === "from-sources") {
    const sim = simulateWaterSourcesHydrology(grid, waterSources, {
      floodLevelMeters: updateStandingWater ? resolvedFloodLevel : undefined,
      riverWidthScale,
      lattice
    });
    waterBodies = sim.waterBodies;
    waterLevels = sim.waterLevels;
    rivers = sim.rivers;
    metrics = sim.metrics;
  } else {
    if (updateStandingWater) {
      const clearingFlood = options.floodLevelMeters === null;
      const existingLevels = clearingFlood ? [] : Object.values(existingRelief?.waterLevels ?? {});
      const hadLake = !clearingFlood && (source.site?.water ?? []).some(w => !w.riverPathId && w.id.includes("lake"));
      const baseLevel = resolvedFloodLevel ?? (existingLevels.length ? Math.min(...existingLevels) : undefined);
      const minDepDepth = options.minDepressionDepthMeters ?? (hadLake ? 2.5 : undefined);
      if (baseLevel !== undefined || minDepDepth !== undefined) {
        waterBodies = extractStandingWaterBodies(grid, {
          waterLevelMeters: baseLevel ?? -1000,
          ...(minDepDepth !== undefined ? { minDepressionDepthMeters: minDepDepth } : {})
        });
        waterLevels = {};
        for (const body of waterBodies) waterLevels[body.id] = body.waterLevelMeters;
      } else {
        waterBodies = [];
        waterLevels = {};
      }
    }

    if (riverMode === "retrace-existing" && autoRivers.length > 0) {
      const guideLines = autoRivers
        .map(path =>
          resamplePointsUniform(
            samplePath(path, false).map(s => s.point),
            16
          )
        )
        .filter(line => line.length >= 2);
      rivers = extractHeightmapRivers(grid, {
        mode: "guided",
        guideLines,
        guideSearchHalfWidthMeters: options.guideSearchHalfWidthMeters ?? 64,
        widthScale: riverWidthScale,
        waterBodies,
        lattice
      });
      metrics = measureRiverHydrologyMetrics(grid, rivers, lattice);
    } else if (riverMode === "drainage") {
      const targetCount = options.riverCount ?? 1;
      if (targetCount > 0) {
        const hasLakes = waterBodies.some(b => b.kind === "lake");
        rivers = extractHeightmapRivers(grid, {
          mode: hasLakes ? "lake-connected" : "drainage",
          riverCount: targetCount,
          widthScale: riverWidthScale,
          waterBodies,
          lattice
        });
        metrics = measureRiverHydrologyMetrics(grid, rivers, lattice);
      }
    }
  }

  const hasSea = waterBodies.some(b => b.kind === "sea");
  const lakeCount = waterBodies.filter(b => b.kind === "lake").length;
  const rangeStats = classifyReliefRange(Float32Array.from(lattice.elevationsMeters));

  const document = commitVectorBeside(source, doc => {
    // 1) Update automatic rivers while preserving all manual and fixed rivers.
    if (riverMode !== "keep-rivers") {
      for (const [id, path] of Object.entries(doc.paths)) {
        if (path.role === "river" && path.origin === "automatic" && path.editPolicy !== "fixed") {
          delete doc.paths[id];
        }
      }
      for (const r of rivers) {
        let nextId = r.path.id;
        let suffix = 1;
        while (Object.hasOwn(doc.paths, nextId)) {
          nextId = `${r.path.id}:${suffix++}`;
        }
        const path: VectorPath = nextId === r.path.id ? r.path : { ...r.path, id: nextId };
        doc.paths[nextId] = path;
      }
    }

    // 2) Update standing waterbodies on `doc.site`.
    if (updateStandingWater) {
      if (doc.site || waterBodies.length > 0) {
        const half = doc.frame.extentMeters / 2;
        doc.site = doc.site ?? {
          kind: "synthetic",
          id: `terrain:${doc.recipe.seed}`,
          revision: 0,
          transform: { originMapUnits: [0, 0], metersPerMapUnit: 1, localAxes: "east-north" },
          center: [0, 0],
          domain: doc.context.terrainSummary
            ? []
            : [
                {
                  outer: [
                    [-half, -half],
                    [half, -half],
                    [half, half],
                    [-half, half]
                  ],
                  holes: []
                }
              ],
          water: [],
          fixedPaths: [],
          crossings: []
        };
        const riverWater = doc.site.water.filter(w => Boolean(w.riverPathId && doc.paths[w.riverPathId]));
        doc.site.water = [...waterBodies.map(w => ({ id: w.id, polygons: w.polygons })), ...riverWater];
      }
    }

    // 3) Sync `doc.environment.relief` hydrology modes and waterLevels.
    ensureSculptRelief(source, doc);
    const relief = { ...doc.environment!.relief! };
    const rockMasses = relief.parts.filter(p => p.kind === "rock-mass");
    relief.parts = [lattice, ...rockMasses];
    relief.channelMode = "follow-heightmap";
    if (updateStandingWater) {
      if (Object.keys(waterLevels).length > 0) {
        relief.shoreMode = "heightmap-level";
        relief.waterLevels = waterLevels;
      } else {
        delete relief.shoreMode;
        delete relief.waterLevels;
      }
    }
    if (options.floodLevelMeters === null) {
      delete relief.floodLevelMeters;
    } else if (options.floodLevelMeters !== undefined) {
      relief.floodLevelMeters = round2(
        clamp(options.floodLevelMeters, MIN_SCULPT_ELEVATION_METERS, MAX_SCULPT_ELEVATION_METERS)
      );
    }
    doc.environment!.relief = relief;

    // 4) Update woodland if enabled.
    const existingForest = doc.environment?.forest;
    const shouldUpdateWoodland =
      options.updateWoodland !== false &&
      (existingForest ? existingForest.mode !== "off" : Boolean(doc.context.terrainSummary));
    if (shouldUpdateWoodland) {
      const forestSettings = existingForest
        ? { mode: existingForest.mode, density: existingForest.density }
        : undefined;
      applyTerrainWoodland(doc, grid, doc.recipe.seed, forestSettings);
    }

    // 5) Sync `terrainSummary` if present.
    const totalRiverCount = Object.values(doc.paths).filter(p => p.role === "river").length;
    if (doc.context.terrainSummary) {
      doc.context.terrainSummary = {
        ...doc.context.terrainSummary,
        minElevationMeters: rangeStats.minMeters,
        maxElevationMeters: rangeStats.maxMeters,
        reliefClass: rangeStats.reliefClass,
        riverCount: totalRiverCount,
        lakeCount,
        hasCoast: hasSea
      };
    }

    return undefined;
  });

  return {
    document,
    riverCount: Object.values(document.paths).filter(p => p.role === "river").length,
    lakeCount,
    hasCoast: hasSea,
    riverMode,
    elapsedMs: performance.now() - startMs,
    metrics
  };
}

/** Recomputes woodland patches on the current sculpted terrain while avoiding water and steep cliffs. */
export function recalculateTerrainWoodland(source: VectorCityDocument): VectorCityDocument {
  const existingForest = source.environment?.forest;
  if (existingForest?.mode === "off") return source;
  const { grid } = extractSculptableGrid(source);
  return commitVectorBeside(source, doc => {
    const forestSettings = existingForest ? { mode: existingForest.mode, density: existingForest.density } : undefined;
    applyTerrainWoodland(doc, grid, doc.recipe.seed, forestSettings);
    return undefined;
  });
}
