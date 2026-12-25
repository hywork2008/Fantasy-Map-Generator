import type { WorldContext } from "@/context/worldContext";
import type { Zone } from "@/types/models";
import type { CommandTarget } from "./commandTarget";
import type { LegacyMutationOutcome } from "./commit";

export interface CreateZoneRequest {
  readonly name: string;
  readonly type: string;
  readonly color: string;
}

export interface CreateZoneCommand {
  readonly type: "zone.create";
  readonly payload: CreateZoneRequest;
}

export interface PatchZoneRequest {
  readonly zoneId: number;
  readonly name?: string;
  readonly type?: string;
  readonly color?: string;
  readonly hidden?: boolean;
  readonly cells?: readonly number[];
}

export interface PatchZoneCommand {
  readonly type: "zone.patch";
  readonly payload: PatchZoneRequest;
}

export interface RemoveZoneRequest {
  readonly zoneId: number;
}

export interface RemoveZoneCommand {
  readonly type: "zone.remove";
  readonly payload: RemoveZoneRequest;
}

export function createZone(world: WorldContext, request: CreateZoneRequest): LegacyMutationOutcome<Zone> {
  if (typeof request.name !== "string" || typeof request.type !== "string" || typeof request.color !== "string") {
    throw new Error("zone.create requires string name, type and color");
  }
  const zones = world.pack.zones;
  const zoneId = zones.length ? Math.max(...zones.map(zone => zone.i)) + 1 : 0;
  const zone: Zone = { i: zoneId, name: request.name, type: request.type, color: request.color, cells: [] };
  zones.push(zone);
  return { result: zone, topics: ["map.annotations"] };
}

export function patchZone(world: WorldContext, request: PatchZoneRequest): LegacyMutationOutcome<void> {
  const zone = world.pack.zones.find(candidate => candidate.i === request.zoneId);
  if (!zone) throw new Error(`zone.patch could not find zone ${request.zoneId}`);

  let changed = false;
  if (request.name !== undefined) {
    if (typeof request.name !== "string") throw new Error("zone.patch requires a string name");
    if (zone.name !== request.name) {
      zone.name = request.name;
      changed = true;
    }
  }
  if (request.type !== undefined) {
    if (typeof request.type !== "string") throw new Error("zone.patch requires a string type");
    if (zone.type !== request.type) {
      zone.type = request.type;
      changed = true;
    }
  }
  if (request.color !== undefined) {
    if (typeof request.color !== "string") throw new Error("zone.patch requires a string color");
    if (zone.color !== request.color) {
      zone.color = request.color;
      changed = true;
    }
  }
  if (request.hidden !== undefined) {
    if (typeof request.hidden !== "boolean") throw new Error("zone.patch requires a boolean hidden flag");
    if (Boolean(zone.hidden) !== request.hidden) {
      if (request.hidden) zone.hidden = true;
      else delete zone.hidden;
      changed = true;
    }
  }
  if (request.cells !== undefined) {
    const cellCount = world.pack.cells.i.length;
    const cells = [...new Set(request.cells)];
    if (cells.some(cellId => !Number.isInteger(cellId) || cellId < 0 || cellId >= cellCount)) {
      throw new Error("zone.patch received invalid cell ids");
    }
    if (zone.cells.length !== cells.length || zone.cells.some((cellId, index) => cellId !== cells[index])) {
      zone.cells = cells;
      changed = true;
    }
  }
  return { result: undefined, topics: changed ? ["map.annotations"] : [] };
}

export function removeZone(target: CommandTarget, request: RemoveZoneRequest): LegacyMutationOutcome<void> {
  const zoneIndex = target.world.pack.zones.findIndex(candidate => candidate.i === request.zoneId);
  if (zoneIndex === -1) throw new Error(`zone.remove could not find zone ${request.zoneId}`);
  target.assertOpaqueDeletesAllowed([{ kind: "zone", id: request.zoneId }]);
  target.world.pack.zones.splice(zoneIndex, 1);
  return { result: undefined, topics: ["map.annotations"] };
}
