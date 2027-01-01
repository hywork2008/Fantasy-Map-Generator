import type { WorldContext } from "@/context/worldContext";
import { mergeScheduledChronicleStates } from "@/generators/scheduledChronicle";
import type { Province, State } from "@/types/models";
import type { CommandTarget } from "./commandTarget";
import type { LegacyMutationOutcome } from "./commit";

export interface PatchStateRequest {
  readonly stateId: number;
  readonly name?: string;
  readonly fullName?: string;
  readonly form?: string;
  readonly formName?: string;
  readonly color?: string;
  readonly culture?: number;
  readonly type?: string;
  readonly expansionism?: number;
  readonly lock?: boolean;
}

export interface PatchStateCommand {
  readonly type: "state.patch";
  readonly payload: PatchStateRequest;
}

export interface RemoveStateRequest {
  readonly stateId: number;
}

export interface RemoveStateResult {
  readonly stateId: number;
  readonly removedProvinceIds: readonly number[];
  readonly removedRegimentIds: readonly number[];
  readonly formerCapitalBurgIds: readonly number[];
}

export interface RemoveStateCommand {
  readonly type: "state.remove";
  readonly payload: RemoveStateRequest;
}

export interface RegimentMerge {
  readonly fromStateId: number;
  readonly fromRegimentId: number;
  readonly toRegimentId: number;
}

export interface MergeStatesRequest {
  readonly rulingStateId: number;
  readonly absorbedStateIds: readonly number[];
}

export interface MergeStatesResult {
  readonly rulingStateId: number;
  readonly absorbedStateIds: readonly number[];
  readonly regimentMerges: readonly RegimentMerge[];
  readonly formerCapitalBurgIds: readonly number[];
}

export interface MergeStatesCommand {
  readonly type: "state.merge";
  readonly payload: MergeStatesRequest;
}

export function patchState(world: WorldContext, request: PatchStateRequest): LegacyMutationOutcome<void> {
  const state = world.pack.states[request.stateId];
  if (!state?.i || state.removed) throw new Error(`state.patch could not find active state ${request.stateId}`);

  let changed = false;
  const patchString = (
    field: "name" | "fullName" | "form" | "formName" | "color" | "type",
    value: string | undefined
  ) => {
    if (value === undefined) return;
    if (typeof value !== "string") throw new Error(`state.patch requires a string ${field}`);
    if (state[field] !== value) {
      state[field] = value;
      changed = true;
    }
  };
  patchString("name", request.name);
  patchString("fullName", request.fullName);
  patchString("form", request.form);
  patchString("formName", request.formName);
  patchString("color", request.color);
  patchString("type", request.type);

  if (request.culture !== undefined) {
    if (!Number.isInteger(request.culture) || request.culture < 0 || !world.pack.cultures[request.culture]) {
      throw new Error(`state.patch could not find culture ${request.culture}`);
    }
    if (state.culture !== request.culture) {
      state.culture = request.culture;
      changed = true;
    }
  }
  if (request.expansionism !== undefined) {
    if (!Number.isFinite(request.expansionism) || request.expansionism < 0) {
      throw new Error("state.patch requires a non-negative finite expansionism");
    }
    if (state.expansionism !== request.expansionism) {
      state.expansionism = request.expansionism;
      changed = true;
    }
  }
  if (request.lock !== undefined) {
    if (typeof request.lock !== "boolean") throw new Error("state.patch requires a boolean lock");
    if (Boolean(state.lock) !== request.lock) {
      state.lock = request.lock;
      changed = true;
    }
  }
  return { result: undefined, topics: changed ? ["map.politics"] : [] };
}

export function removeState(
  target: CommandTarget,
  request: RemoveStateRequest
): LegacyMutationOutcome<RemoveStateResult> {
  const { stateId } = request;
  const states = target.world.pack.states;
  const state = states[stateId];
  if (!Number.isInteger(stateId) || stateId <= 0 || !state || state.removed) {
    throw new Error(`state.remove could not find active state ${stateId}`);
  }

  // Do not trust the denormalized `state.provinces` list as the source of
  // truth. Legacy maps can contain a valid province whose owner list was not
  // refreshed; its foreign key still has to be cascaded on removal.
  const removedProvinceIds = target.world.pack.provinces.flatMap((province, provinceId) =>
    province?.i && !province.removed && province.state === stateId ? [provinceId] : []
  );
  const removedProvinceSet = new Set(removedProvinceIds);
  const formerCapitalBurgIds: number[] = [];
  const removedRegimentIds = (state.military ?? []).flatMap(regiment => (regiment.i === undefined ? [] : [regiment.i]));
  target.assertOpaqueDeletesAllowed([
    { kind: "state", id: stateId },
    ...removedProvinceIds.map(id => ({ kind: "province" as const, id }))
  ]);
  const handlerTopics = target.notifyCoreRemoval({ kind: "state", stateId, provinceIds: removedProvinceIds });

  for (const burg of target.world.pack.burgs) {
    if (burg.state !== stateId) continue;
    burg.state = 0;
    if (burg.capital) {
      burg.capital = 0;
      if (burg.i !== undefined) formerCapitalBurgIds.push(burg.i);
    }
  }

  target.world.pack.cells.state.forEach((assignedState, cellId) => {
    if (assignedState === stateId) target.world.pack.cells.state[cellId] = 0;
  });
  target.world.pack.cells.province.forEach((provinceId, cellId) => {
    if (removedProvinceSet.has(provinceId)) target.world.pack.cells.province[cellId] = 0;
  });

  for (const provinceId of removedProvinceIds) {
    if (target.world.pack.provinces[provinceId]) {
      target.world.pack.provinces[provinceId] = { i: provinceId, removed: true } as Province;
    }
  }

  const regimentIds = new Set(removedRegimentIds.map(regimentId => `regiment${stateId}-${regimentId}`));
  const retainedNotes = target.world.notes.filter(note => !regimentIds.has(note.id));
  target.world.notes.splice(0, target.world.notes.length, ...retainedNotes);
  for (const candidate of states) {
    if (!candidate.i || candidate.removed || !candidate.neighbors) continue;
    candidate.neighbors = candidate.neighbors.filter(neighborId => neighborId !== stateId);
  }
  states[stateId] = { i: stateId, removed: true } as State;

  return {
    result: { stateId, removedProvinceIds, removedRegimentIds, formerCapitalBurgIds },
    topics: ["map.politics", "map.settlements", "simulation.military", "map.annotations", ...handlerTopics]
  };
}

export function mergeStates(
  target: CommandTarget,
  request: MergeStatesRequest
): LegacyMutationOutcome<MergeStatesResult> {
  const { rulingStateId } = request;
  const rulingState = target.world.pack.states[rulingStateId];
  if (!Number.isInteger(rulingStateId) || rulingStateId <= 0 || !rulingState || rulingState.removed) {
    throw new Error(`state.merge could not find active ruling state ${rulingStateId}`);
  }

  const absorbedStateIds = [...new Set(request.absorbedStateIds)];
  if (!absorbedStateIds.length) {
    return {
      result: { rulingStateId, absorbedStateIds, regimentMerges: [], formerCapitalBurgIds: [] },
      topics: []
    };
  }
  for (const stateId of absorbedStateIds) {
    const state = target.world.pack.states[stateId];
    if (!Number.isInteger(stateId) || stateId <= 0 || stateId === rulingStateId || !state || state.removed) {
      throw new Error(`state.merge could not find active absorbed state ${stateId}`);
    }
  }
  target.assertOpaqueDeletesAllowed(absorbedStateIds.map(id => ({ kind: "state" as const, id })));
  const handlerTopics = target.notifyCoreRemoval({ kind: "stateMerge", rulingStateId, absorbedStateIds });

  mergeScheduledChronicleStates(target.simulation, rulingStateId, absorbedStateIds);

  const absorbedSet = new Set(absorbedStateIds);
  const regimentMerges: RegimentMerge[] = [];
  const formerCapitalBurgIds: number[] = [];
  const mergedNeighborIds = new Set<number>();
  rulingState.military ??= [];

  for (const stateId of absorbedStateIds) {
    const state = target.world.pack.states[stateId];
    for (const neighborId of state.neighbors ?? []) mergedNeighborIds.add(neighborId);
    for (const regiment of state.military ?? []) {
      if (regiment.i === undefined) continue;
      const toRegimentId = rulingState.military.length;
      rulingState.military.push({ ...regiment, i: toRegimentId });
      regimentMerges.push({ fromStateId: stateId, fromRegimentId: regiment.i, toRegimentId });
    }
    state.removed = true;
  }
  for (const neighborId of rulingState.neighbors ?? []) mergedNeighborIds.add(neighborId);

  const newRegimentIds = new Map(
    regimentMerges.map(regiment => [
      `regiment${regiment.fromStateId}-${regiment.fromRegimentId}`,
      `regiment${rulingStateId}-${regiment.toRegimentId}`
    ])
  );
  for (const note of target.world.notes) {
    const newId = newRegimentIds.get(note.id);
    if (newId) note.id = newId;
  }

  for (const burg of target.world.pack.burgs) {
    if (burg.state === undefined || !absorbedSet.has(burg.state)) continue;
    if (burg.capital) {
      burg.capital = 0;
      if (burg.i !== undefined) formerCapitalBurgIds.push(burg.i);
    }
    burg.state = rulingStateId;
  }
  for (const province of target.world.pack.provinces) {
    if (province?.i && !province.removed && absorbedSet.has(province.state)) province.state = rulingStateId;
  }
  target.world.pack.cells.state.forEach((stateId, cellId) => {
    if (absorbedSet.has(stateId)) target.world.pack.cells.state[cellId] = rulingStateId;
  });

  rulingState.provinces = target.world.pack.provinces.flatMap((province, provinceId) =>
    province?.i && !province.removed && province.state === rulingStateId ? [provinceId] : []
  );
  rulingState.neighbors = [...mergedNeighborIds].filter(neighborId => {
    const neighbor = target.world.pack.states[neighborId];
    return neighborId !== rulingStateId && !absorbedSet.has(neighborId) && !!neighbor?.i && !neighbor.removed;
  });
  for (const state of target.world.pack.states) {
    if (!state?.i || state.removed || state.i === rulingStateId || !state.neighbors) continue;
    state.neighbors = [
      ...new Set(state.neighbors.map(neighborId => (absorbedSet.has(neighborId) ? rulingStateId : neighborId)))
    ].filter(neighborId => neighborId !== state.i);
  }

  return {
    result: { rulingStateId, absorbedStateIds, regimentMerges, formerCapitalBurgIds },
    topics: ["map.politics", "map.settlements", "simulation.military", "map.annotations", ...handlerTopics]
  };
}
