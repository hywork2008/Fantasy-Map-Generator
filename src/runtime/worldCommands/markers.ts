import type { WorldContext } from "@/context/worldContext";
import type { Marker } from "@/types/models";
import type { WorldNote } from "@/types/WorldState";
import type { CommandTarget } from "./commandTarget";
import type { LegacyMutationOutcome } from "./commit";

export interface MoveMarkerRequest {
  readonly markerId: number;
  readonly x: number;
  readonly y: number;
  /** Omit during an in-progress drag; commit the cell on drag end. */
  readonly cellId?: number;
}

export interface MoveMarkerCommand {
  readonly type: "marker.move";
  readonly payload: MoveMarkerRequest;
}

export interface CreateMarkerRequest {
  readonly marker: Marker;
  /** Optional annotation created atomically with the marker. */
  readonly note?: WorldNote;
}

export interface CreateMarkerCommand {
  readonly type: "marker.create";
  readonly payload: CreateMarkerRequest;
}

export interface PatchMarkerRequest {
  readonly markerId: number;
  readonly pinned?: boolean;
  readonly lock?: boolean;
}

export interface PatchMarkerCommand {
  readonly type: "marker.patch";
  readonly payload: PatchMarkerRequest;
}

export interface InvertMarkerFlagsRequest {
  readonly field: "pinned" | "lock";
}

export interface InvertMarkerFlagsCommand {
  readonly type: "marker.invertFlags";
  readonly payload: InvertMarkerFlagsRequest;
}

export interface RemoveMarkerRequest {
  readonly markerId: number;
}

export interface RemoveMarkerCommand {
  readonly type: "marker.remove";
  readonly payload: RemoveMarkerRequest;
}

export interface RemoveUnlockedMarkersCommand {
  readonly type: "marker.removeUnlocked";
}

export function moveMarker(world: WorldContext, request: MoveMarkerRequest): LegacyMutationOutcome<void> {
  const { markerId, x, y, cellId } = request;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("marker.move requires finite coordinates");
  const marker = world.pack.markers.find(item => item.i === markerId);
  if (!marker) throw new Error(`marker.move could not find marker ${markerId}`);

  marker.x = x;
  marker.y = y;
  if (cellId !== undefined) marker.cell = cellId;
  return { result: undefined, topics: ["map.annotations"] };
}

export function createMarker(world: WorldContext, request: CreateMarkerRequest): LegacyMutationOutcome<Marker> {
  const { marker, note } = request;
  const cellCount = world.pack.cells.i.length;
  if (!Number.isInteger(marker.i) || marker.i < 0) throw new Error("marker.create requires a non-negative integer ID");
  if (world.pack.markers.some(candidate => candidate.i === marker.i)) {
    throw new Error(`marker.create received duplicate marker ${marker.i}`);
  }
  if (!Number.isInteger(marker.cell) || marker.cell < 0 || marker.cell >= cellCount) {
    throw new Error(`marker.create received invalid cell ${marker.cell}`);
  }
  if (typeof marker.type !== "string" || typeof marker.icon !== "string") {
    throw new Error("marker.create requires string type and icon values");
  }
  if (
    (marker.x !== undefined && !Number.isFinite(marker.x)) ||
    (marker.y !== undefined && !Number.isFinite(marker.y))
  ) {
    throw new Error("marker.create requires finite coordinates when provided");
  }
  if (note) {
    if (!note.id || !note.name || typeof note.legend !== "string") {
      throw new Error("marker.create received an invalid note");
    }
    if (world.notes.some(candidate => candidate.id === note.id)) {
      throw new Error(`marker.create received duplicate note ${note.id}`);
    }
  }

  const createdMarker = { ...marker };
  world.pack.markers.push(createdMarker);
  if (note) world.notes.push({ ...note });
  return { result: createdMarker, topics: ["map.annotations"] };
}

export function patchMarker(world: WorldContext, request: PatchMarkerRequest): LegacyMutationOutcome<void> {
  const marker = world.pack.markers.find(candidate => candidate.i === request.markerId);
  if (!marker) throw new Error(`marker.patch could not find marker ${request.markerId}`);

  let changed = false;
  if (request.pinned !== undefined && Boolean(marker.pinned) !== request.pinned) {
    if (request.pinned) marker.pinned = true;
    else delete marker.pinned;
    changed = true;
  }
  if (request.lock !== undefined && Boolean(marker.lock) !== request.lock) {
    if (request.lock) marker.lock = true;
    else delete marker.lock;
    changed = true;
  }
  return { result: undefined, topics: changed ? ["map.annotations"] : [] };
}

export function invertMarkerFlags(world: WorldContext, request: InvertMarkerFlagsRequest): LegacyMutationOutcome<void> {
  if (request.field !== "pinned" && request.field !== "lock") {
    throw new Error(`marker.invertFlags received invalid field ${request.field}`);
  }
  if (!world.pack.markers.length) return { result: undefined, topics: [] };

  for (const marker of world.pack.markers) {
    if (marker[request.field]) delete marker[request.field];
    else marker[request.field] = true;
  }
  return { result: undefined, topics: ["map.annotations"] };
}

export function removeMarker(
  target: CommandTarget,
  request: RemoveMarkerRequest
): LegacyMutationOutcome<{ removedMarkerIds: readonly number[] }> {
  const markerIndex = target.world.pack.markers.findIndex(marker => marker.i === request.markerId);
  if (markerIndex === -1) return { result: { removedMarkerIds: [] }, topics: [] };

  target.assertOpaqueDeletesAllowed([{ kind: "marker", id: request.markerId }]);

  target.world.pack.markers.splice(markerIndex, 1);
  removeMarkerNotes(target.world, [request.markerId]);
  return { result: { removedMarkerIds: [request.markerId] }, topics: ["map.annotations"] };
}

export function removeUnlockedMarkers(
  target: CommandTarget
): LegacyMutationOutcome<{ removedMarkerIds: readonly number[] }> {
  const removedMarkerIds = target.world.pack.markers.filter(marker => !marker.lock).map(marker => marker.i);
  if (!removedMarkerIds.length) return { result: { removedMarkerIds }, topics: [] };
  target.assertOpaqueDeletesAllowed(removedMarkerIds.map(id => ({ kind: "marker" as const, id })));

  const retainedMarkers = target.world.pack.markers.filter(marker => marker.lock);
  target.world.pack.markers.splice(0, target.world.pack.markers.length, ...retainedMarkers);
  removeMarkerNotes(target.world, removedMarkerIds);
  return { result: { removedMarkerIds }, topics: ["map.annotations"] };
}

function removeMarkerNotes(world: WorldContext, markerIds: readonly number[]): void {
  const noteIds = new Set(markerIds.map(markerId => `marker${markerId}`));
  const retainedNotes = world.notes.filter(note => !noteIds.has(note.id));
  world.notes.splice(0, world.notes.length, ...retainedNotes);
}
