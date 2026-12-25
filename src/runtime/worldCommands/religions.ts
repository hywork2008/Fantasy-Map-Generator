import type { WorldContext } from "@/context/worldContext";
import type { Religion } from "@/types/models";
import type { LegacyMutationOutcome } from "./commit";

export interface PatchReligionRequest {
  readonly religionId: number;
  readonly name?: string;
  readonly code?: string;
  readonly type?: Religion["type"];
  readonly form?: string;
  readonly deity?: string | null;
  readonly color?: string;
  readonly expansion?: string;
  readonly expansionism?: number;
  readonly lock?: boolean;
  readonly center?: number;
}

export interface PatchReligionCommand {
  readonly type: "religion.patch";
  readonly payload: PatchReligionRequest;
}

export function patchReligion(world: WorldContext, request: PatchReligionRequest): LegacyMutationOutcome<void> {
  const religion = world.pack.religions[request.religionId];
  if (!religion?.i || religion.removed) {
    throw new Error(`religion.patch could not find active religion ${request.religionId}`);
  }

  let changed = false;
  const patchString = (field: "name" | "code" | "form" | "color" | "expansion", value: string | undefined) => {
    if (value === undefined) return;
    if (typeof value !== "string") throw new Error(`religion.patch requires a string ${field}`);
    if (religion[field] !== value) {
      religion[field] = value;
      changed = true;
    }
  };
  patchString("name", request.name);
  patchString("code", request.code);
  patchString("form", request.form);
  patchString("color", request.color);
  patchString("expansion", request.expansion);

  if (request.type !== undefined) {
    if (!["Folk", "Organized", "Cult", "Heresy"].includes(request.type)) {
      throw new Error(`religion.patch received invalid type ${request.type}`);
    }
    if (religion.type !== request.type) {
      religion.type = request.type;
      changed = true;
    }
  }
  if (request.deity !== undefined) {
    if (request.deity !== null && typeof request.deity !== "string") {
      throw new Error("religion.patch requires a string or null deity");
    }
    if (religion.deity !== request.deity) {
      religion.deity = request.deity;
      changed = true;
    }
  }
  if (request.expansionism !== undefined) {
    if (!Number.isFinite(request.expansionism) || request.expansionism < 0) {
      throw new Error("religion.patch requires a non-negative finite expansionism");
    }
    if (religion.expansionism !== request.expansionism) {
      religion.expansionism = request.expansionism;
      changed = true;
    }
  }
  if (request.lock !== undefined) {
    if (typeof request.lock !== "boolean") throw new Error("religion.patch requires a boolean lock");
    if (Boolean(religion.lock) !== request.lock) {
      religion.lock = request.lock;
      changed = true;
    }
  }
  if (request.center !== undefined) {
    const cellCount = world.pack.cells.i.length;
    if (!Number.isInteger(request.center) || request.center < 0 || request.center >= cellCount) {
      throw new Error(`religion.patch received invalid center ${request.center}`);
    }
    if (religion.center !== request.center) {
      religion.center = request.center;
      changed = true;
    }
  }
  return { result: undefined, topics: changed ? ["map.politics"] : [] };
}
