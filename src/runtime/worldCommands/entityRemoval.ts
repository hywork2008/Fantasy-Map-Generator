import type { Province } from "@/types/models";
import type { CommandTarget } from "./commandTarget";
import type { LegacyMutationOutcome } from "./commit";

export type RemovableEntityKind = "province" | "culture" | "religion";

export interface RemoveEntityRequest {
  readonly kind: RemovableEntityKind;
  readonly entityId: number;
}

export interface RemoveEntityResult {
  readonly kind: RemovableEntityKind;
  readonly entityId: number;
}

export interface RemoveEntityCommand {
  readonly type: "entity.remove";
  readonly payload: RemoveEntityRequest;
}

export function removeEntity(
  target: CommandTarget,
  request: RemoveEntityRequest
): LegacyMutationOutcome<RemoveEntityResult> {
  const { kind, entityId } = request;
  if (!Number.isInteger(entityId) || entityId <= 0) {
    throw new Error(`entity.remove received invalid ${kind} id ${entityId}`);
  }

  if (kind === "province") {
    const province = target.world.pack.provinces[entityId];
    if (!province || province.removed) throw new Error(`entity.remove could not find active province ${entityId}`);
    target.assertOpaqueDeletesAllowed([{ kind, id: entityId }]);
    const handlerTopics = target.notifyCoreRemoval({ kind: "province", provinceId: entityId });

    target.world.pack.cells.province.forEach((provinceId, cellId) => {
      if (provinceId === entityId) target.world.pack.cells.province[cellId] = 0;
    });
    const owner = target.world.pack.states[province.state];
    if (owner?.provinces) owner.provinces = owner.provinces.filter(provinceId => provinceId !== entityId);
    target.world.pack.provinces[entityId] = { i: entityId, removed: true } as Province;
    return { result: { kind, entityId }, topics: ["map.politics", ...handlerTopics] };
  }

  if (kind === "culture") {
    const culture = target.world.pack.cultures[entityId];
    if (!culture || culture.removed) throw new Error(`entity.remove could not find active culture ${entityId}`);
    target.assertOpaqueDeletesAllowed([{ kind, id: entityId }]);

    target.world.pack.cells.culture.forEach((cultureId, cellId) => {
      if (cultureId === entityId) target.world.pack.cells.culture[cellId] = 0;
    });
    for (const burg of target.world.pack.burgs) {
      if (burg.culture === entityId) burg.culture = 0;
    }
    for (const state of target.world.pack.states) {
      if (state.culture === entityId) state.culture = 0;
    }
    culture.removed = true;
    for (const candidate of target.world.pack.cultures) {
      if (!candidate?.i || candidate.removed) continue;
      candidate.origins = (candidate.origins ?? []).filter(origin => origin !== null && origin !== entityId);
      if (!candidate.origins.length) candidate.origins = [0];
    }
    return { result: { kind, entityId }, topics: ["map.politics", "map.settlements"] };
  }

  const religion = target.world.pack.religions[entityId];
  if (!religion || religion.removed) throw new Error(`entity.remove could not find active religion ${entityId}`);
  target.assertOpaqueDeletesAllowed([{ kind, id: entityId }]);

  target.world.pack.cells.religion.forEach((religionId, cellId) => {
    if (religionId === entityId) target.world.pack.cells.religion[cellId] = 0;
  });
  religion.removed = true;
  for (const candidate of target.world.pack.religions) {
    if (!candidate?.i || candidate.removed) continue;
    candidate.origins = (candidate.origins ?? []).filter(origin => origin !== entityId);
    if (!candidate.origins.length) candidate.origins = [0];
  }
  return { result: { kind, entityId }, topics: ["map.politics"] };
}
