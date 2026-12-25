import type { WorldContext } from "@/context/worldContext";
import { refreshRiverHydrology } from "@/generators/riverHydrology";
import { updateAllBurgWaterAccess } from "@/services/burgWaterAccess";
import type { River } from "@/types/models";
import type { CommandTarget } from "./commandTarget";
import type { LegacyMutationOutcome } from "./commit";

export interface RiverPatchRequest {
  readonly riverId: number;
  readonly name?: string;
  readonly type?: string;
  readonly parentId?: number;
  readonly sourceWidth?: number;
  readonly widthFactor?: number;
  readonly sourceElevation?: number;
  readonly sourceWaterTemperature?: number;
}

export interface PatchRiverCommand {
  readonly type: "river.patch";
  readonly payload: RiverPatchRequest;
}

export interface ReplaceRiverGeometryRequest {
  readonly riverId: number;
  readonly points: readonly (readonly [number, number])[];
  readonly cellIds: readonly number[];
}

export interface ReplaceRiverGeometryCommand {
  readonly type: "river.replaceGeometry";
  readonly payload: ReplaceRiverGeometryRequest;
}

export interface CreateRiverRequest {
  readonly river: River;
}

export interface CreateRiverCommand {
  readonly type: "river.create";
  readonly payload: CreateRiverRequest;
}

export interface SetRiverFluxRequest {
  readonly cellId: number;
  readonly value: number;
}

export interface SetRiverFluxCommand {
  readonly type: "river.setFlux";
  readonly payload: SetRiverFluxRequest;
}

export interface RemoveRiverRequest {
  readonly riverId: number;
}

export interface RemoveRiverResult {
  /** The selected river and every tributary removed with it. */
  readonly riverIds: readonly number[];
}

export interface RemoveRiverCommand {
  readonly type: "river.remove";
  readonly payload: RemoveRiverRequest;
}

export interface ClearRiversResult {
  readonly riverIds: readonly number[];
}

export interface ClearRiversCommand {
  readonly type: "river.clear";
}

export function patchRiver(world: WorldContext, request: RiverPatchRequest): LegacyMutationOutcome<void> {
  const river = findRiver(world, request.riverId);
  let changed = false;
  let hydrologyChanged = false;
  if (request.name !== undefined && river.name !== request.name) {
    river.name = request.name;
    changed = true;
  }
  if (request.type !== undefined && river.type !== request.type) {
    river.type = request.type;
    changed = true;
  }
  if (request.parentId !== undefined) {
    const parent = findRiver(world, request.parentId);
    const basin = parent.basin ?? parent.i;
    if (river.parent !== request.parentId || river.basin !== basin) {
      river.parent = request.parentId;
      river.basin = basin;
      changed = true;
    }
  }
  if (request.sourceWidth !== undefined) {
    if (!Number.isFinite(request.sourceWidth) || request.sourceWidth < 0) {
      throw new Error("river.patch requires a non-negative finite source width");
    }
    if (river.sourceWidth !== request.sourceWidth) {
      river.sourceWidth = request.sourceWidth;
      changed = true;
    }
  }
  if (request.widthFactor !== undefined) {
    if (!Number.isFinite(request.widthFactor) || request.widthFactor < 0) {
      throw new Error("river.patch requires a non-negative finite width factor");
    }
    if (river.widthFactor !== request.widthFactor) {
      river.widthFactor = request.widthFactor;
      changed = true;
    }
  }
  if (request.sourceElevation !== undefined) {
    if (!Number.isFinite(request.sourceElevation) || request.sourceElevation < 0) {
      throw new Error("river.patch requires a non-negative finite source elevation");
    }
    if (river.sourceElevation !== request.sourceElevation) {
      river.sourceElevation = request.sourceElevation;
      changed = true;
      hydrologyChanged = true;
    }
    if (river.sourceElevationMode !== "manual") {
      river.sourceElevationMode = "manual";
      changed = true;
    }
  }
  if (request.sourceWaterTemperature !== undefined) {
    if (!Number.isFinite(request.sourceWaterTemperature)) {
      throw new Error("river.patch requires a finite source water temperature");
    }
    if (river.sourceWaterTemperature !== request.sourceWaterTemperature) {
      river.sourceWaterTemperature = request.sourceWaterTemperature;
      changed = true;
      hydrologyChanged = true;
    }
  }
  if (hydrologyChanged) {
    refreshRiverHydrology(river, world);
    updateAllBurgWaterAccess(world.pack);
  }
  return { result: undefined, topics: changed ? ["map.networks"] : [] };
}

function findRiver(world: WorldContext, riverId: number): River {
  if (!Number.isInteger(riverId)) throw new Error(`river command received invalid river ${riverId}`);
  const river = world.pack.rivers.find(candidate => candidate.i === riverId);
  if (!river) throw new Error(`river command could not find river ${riverId}`);
  return river;
}

export function replaceRiverGeometry(
  world: WorldContext,
  request: ReplaceRiverGeometryRequest
): LegacyMutationOutcome<void> {
  const river = findRiver(world, request.riverId);
  if (request.points.length < 2 || request.points.length !== request.cellIds.length) {
    throw new Error("river.replaceGeometry requires matching point and cell lists with at least two entries");
  }
  const cellCount = world.pack.cells.i.length;
  for (const [index, point] of request.points.entries()) {
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      throw new Error("river.replaceGeometry requires finite point coordinates");
    }
    const cellId = request.cellIds[index];
    if (!Number.isInteger(cellId) || cellId < 0 || cellId >= cellCount) {
      throw new Error(`river.replaceGeometry received invalid cell ${cellId}`);
    }
  }
  const points = request.points.map(point => [...point] as [number, number]);
  const cellIds = [...request.cellIds];
  const unchanged =
    river.points?.length === points.length &&
    river.points.every((point, index) => point[0] === points[index][0] && point[1] === points[index][1]) &&
    river.cells.length === cellIds.length &&
    river.cells.every((cellId, index) => cellId === cellIds[index]);
  if (unchanged) return { result: undefined, topics: [] };

  const previousCells = new Set(river.cells);
  const nextCells = new Set(cellIds);
  for (const cellId of previousCells) {
    if (!nextCells.has(cellId) && world.pack.cells.r[cellId] === river.i) world.pack.cells.r[cellId] = 0;
  }
  for (const cellId of nextCells) world.pack.cells.r[cellId] = river.i;
  river.points = points;
  river.cells = cellIds;
  refreshRiverHydrology(river, world);
  updateAllBurgWaterAccess(world.pack);
  return { result: undefined, topics: ["map.networks"] };
}

export function createRiver(world: WorldContext, request: CreateRiverRequest): LegacyMutationOutcome<void> {
  const { river } = request;
  if (!Number.isInteger(river.i) || river.i <= 0 || world.pack.rivers.some(existing => existing.i === river.i)) {
    throw new Error(`river.create received duplicate or invalid river ${river.i}`);
  }
  if (river.cells.length < 2 || new Set(river.cells).size !== river.cells.length) {
    throw new Error("river.create requires at least two unique cells");
  }
  const cellCount = world.pack.cells.i.length;
  for (const cellId of river.cells) {
    if (!Number.isInteger(cellId) || cellId < 0 || cellId >= cellCount) {
      throw new Error(`river.create received invalid cell ${cellId}`);
    }
  }
  if (!river.cells.includes(river.source) || !river.cells.includes(river.mouth)) {
    throw new Error("river.create source and mouth must be part of the river cells");
  }
  if (river.parent !== river.i && !world.pack.rivers.some(existing => existing.i === river.parent)) {
    throw new Error(`river.create could not find parent river ${river.parent}`);
  }

  const created = structuredClone(river);
  refreshRiverHydrology(created, world);
  updateAllBurgWaterAccess(world.pack);
  world.pack.rivers.push(created);
  for (const cellId of created.cells) {
    if (!world.pack.cells.r[cellId]) world.pack.cells.r[cellId] = created.i;
  }
  return { result: undefined, topics: ["map.networks"] };
}

export function setRiverFlux(world: WorldContext, request: SetRiverFluxRequest): LegacyMutationOutcome<void> {
  const { cellId, value } = request;
  const cellCount = world.pack.cells.i.length;
  if (!Number.isInteger(cellId) || cellId < 0 || cellId >= cellCount || !Number.isFinite(value) || value < 0) {
    throw new Error("river.setFlux requires a valid cell and non-negative finite value");
  }
  if (world.pack.cells.fl[cellId] === value) return { result: undefined, topics: [] };
  world.pack.cells.fl[cellId] = value;
  return { result: undefined, topics: ["map.networks"] };
}

export function removeRiver(
  target: CommandTarget,
  request: RemoveRiverRequest
): LegacyMutationOutcome<RemoveRiverResult> {
  const selected = findRiver(target.world, request.riverId);
  const riverIds = target.world.pack.rivers
    .filter(river => river.i === selected.i || river.parent === selected.i || river.basin === selected.i)
    .map(river => river.i);
  target.assertOpaqueDeletesAllowed(riverIds.map(id => ({ kind: "river" as const, id })));
  resetRiverCells(target.world, new Set(riverIds));
  target.world.pack.rivers = target.world.pack.rivers.filter(river => !riverIds.includes(river.i));
  return { result: { riverIds }, topics: ["map.networks"] };
}

export function clearRivers(target: CommandTarget): LegacyMutationOutcome<ClearRiversResult> {
  const riverIds = target.world.pack.rivers.map(river => river.i);
  if (!riverIds.length) return { result: { riverIds }, topics: [] };
  target.assertOpaqueDeletesAllowed(riverIds.map(id => ({ kind: "river" as const, id })));
  resetRiverCells(target.world, new Set(riverIds));
  target.world.pack.rivers = [];
  return { result: { riverIds }, topics: ["map.networks"] };
}

function resetRiverCells(world: WorldContext, riverIds: ReadonlySet<number>): void {
  const { cells } = world.pack;
  const precipitation = world.grid.cells.prec;
  cells.r.forEach((riverId, cellId) => {
    if (!riverIds.has(riverId)) return;
    cells.r[cellId] = 0;
    cells.fl[cellId] = precipitation[cells.g[cellId]];
    cells.conf[cellId] = 0;
  });
}
