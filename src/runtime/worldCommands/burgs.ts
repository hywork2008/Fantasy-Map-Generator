import type { SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import { updateBurgWaterAccess } from "@/services/burgWaterAccess";
import { CULTURE_TYPES, type CultureType } from "@/types/models";
import type { UrbanMorphologyProfile } from "@/types/urbanMorphology";
import { validUrbanMorphology } from "@/utils/urbanMorphology";
import type { CommandTarget } from "./commandTarget";
import type { LegacyMutationOutcome } from "./commit";

export interface MoveBurgRequest {
  readonly burgId: number;
  readonly cellId: number;
  readonly stateId: number;
  readonly x: number;
  readonly y: number;
}

export interface MoveBurgCommand {
  readonly type: "burg.move";
  readonly payload: MoveBurgRequest;
}

export const BURG_FACILITIES = ["citadel", "walls", "plaza", "temple", "shanty"] as const;

export type BurgFacility = (typeof BURG_FACILITIES)[number];

/** Fields edited in place by the burg editor without changing its location. */
export interface PatchBurgRequest {
  readonly burgId: number;
  readonly name?: string;
  readonly type?: string;
  readonly culture?: number;
  readonly lock?: boolean;
  /** `null` removes a custom preview link. */
  readonly link?: string | null;
  readonly facilities?: Partial<Record<BurgFacility, boolean>>;
}

export interface InitializeBurgMorphologyCommand {
  readonly type: "burg.morphology.initialize";
  readonly payload: { burgId: number; profile: UrbanMorphologyProfile };
}

export interface PatchBurgCommand {
  readonly type: "burg.patch";
  readonly payload: PatchBurgRequest;
}

export interface RemoveBurgRequest {
  readonly burgId: number;
}

export interface RemoveBurgResult {
  readonly burgId: number;
  readonly removedCoa: boolean;
}

export interface RemoveBurgCommand {
  readonly type: "burg.remove";
  readonly payload: RemoveBurgRequest;
}

export function moveBurg(world: WorldContext, request: MoveBurgRequest): LegacyMutationOutcome<void> {
  const { burgId, cellId, stateId, x, y } = request;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("burg.move requires finite coordinates");
  const burg = world.pack.burgs[burgId];
  const cells = world.pack.cells;
  if (!burg?.i) throw new Error(`burg.move could not find burg ${burgId}`);
  if (!Number.isInteger(cellId) || cellId < 0 || cellId >= cells.burg.length) {
    throw new Error(`burg.move received invalid cell ${cellId}`);
  }
  if (!world.pack.states[stateId]) throw new Error(`burg.move could not find state ${stateId}`);

  cells.burg[burg.cell] = 0;
  cells.burg[cellId] = burgId;
  burg.cell = cellId;
  delete burg.riverPlacement;
  updateBurgWaterAccess(burg, world.pack);
  burg.state = stateId;
  burg.x = x;
  burg.y = y;
  if (burg.capital) world.pack.states[stateId].center = cellId;
  // Moving a burg also changes the cell→burg political column and, for a
  // capital, the state's label center. Both topics must invalidate their
  // dependent renderer projections.
  return { result: undefined, topics: ["map.settlements", "map.politics"] };
}

export function initializeBurgMorphology(
  world: WorldContext,
  simulation: SimulationContext,
  request: InitializeBurgMorphologyCommand["payload"]
): LegacyMutationOutcome<void> {
  const { burgId, profile } = request;
  if (!world.pack.burgs[burgId]?.i || !validUrbanMorphology(profile)) throw new Error("Invalid burg urban morphology");
  simulation.burgs[burgId] ??= {};
  const state = simulation.burgs[burgId];
  if (state.urbanMorphology) return { result: undefined, topics: [] };
  state.urbanMorphology = structuredClone(profile);
  return { result: undefined, topics: ["simulation.burgs"] };
}

export function patchBurg(world: WorldContext, request: PatchBurgRequest): LegacyMutationOutcome<void> {
  const burg = world.pack.burgs[request.burgId];
  if (!burg?.i) throw new Error(`burg.patch could not find burg ${request.burgId}`);

  let changed = false;
  if (request.name !== undefined) {
    if (typeof request.name !== "string") throw new Error("burg.patch requires a string name");
    if (burg.name !== request.name) {
      burg.name = request.name;
      changed = true;
    }
  }
  if (request.type !== undefined) {
    if (typeof request.type !== "string") throw new Error("burg.patch requires a string type");
    if (!CULTURE_TYPES.includes(request.type as CultureType)) {
      throw new Error(`burg.patch received invalid type ${request.type}`);
    }
    if (burg.type !== request.type) {
      burg.type = request.type as CultureType;
      changed = true;
    }
  }
  if (request.culture !== undefined) {
    if (!Number.isInteger(request.culture) || request.culture < 0) {
      throw new Error("burg.patch requires a non-negative integer culture");
    }
    const cultures = world.pack.cultures;
    if (cultures && !cultures[request.culture]) {
      throw new Error(`burg.patch could not find culture ${request.culture}`);
    }
    if (burg.culture !== request.culture) {
      burg.culture = request.culture;
      changed = true;
    }
  }
  if (request.lock !== undefined) {
    if (typeof request.lock !== "boolean") throw new Error("burg.patch requires a boolean lock");
    if (Boolean(burg.lock) !== request.lock) {
      burg.lock = request.lock;
      changed = true;
    }
  }
  if (request.link !== undefined) {
    if (request.link !== null && typeof request.link !== "string") {
      throw new Error("burg.patch requires a string or null link");
    }
    if (request.link === null) {
      if (burg.link !== undefined) {
        delete burg.link;
        changed = true;
      }
    } else if (burg.link !== request.link) {
      burg.link = request.link;
      changed = true;
    }
  }
  if (request.facilities !== undefined) {
    for (const [key, enabled] of Object.entries(request.facilities)) {
      if (!BURG_FACILITIES.includes(key as BurgFacility) || typeof enabled !== "boolean") {
        throw new Error(`burg.patch received invalid facility ${key}`);
      }
      const facility = key as BurgFacility;
      const value = enabled ? 1 : 0;
      if (burg[facility] !== value) {
        burg[facility] = value;
        changed = true;
      }
    }
  }
  return { result: undefined, topics: changed ? ["map.settlements"] : [] };
}

export function removeBurg(target: CommandTarget, request: RemoveBurgRequest): LegacyMutationOutcome<RemoveBurgResult> {
  const burg = target.world.pack.burgs[request.burgId];
  if (!burg?.i || burg.removed) throw new Error(`burg.remove could not find active burg ${request.burgId}`);
  if (burg.capital) throw new Error("burg.remove cannot remove a capital burg");
  target.assertOpaqueDeletesAllowed([{ kind: "burg", id: request.burgId }]);
  const handlerTopics = target.notifyCoreRemoval({ kind: "burg", burgId: request.burgId });

  target.world.pack.cells.burg[burg.cell] = 0;
  burg.removed = true;
  const noteIndex = target.world.notes.findIndex(note => note.id === `burg${request.burgId}`);
  if (noteIndex !== -1) target.world.notes.splice(noteIndex, 1);
  const removedCoa = Boolean(burg.coa);
  if (removedCoa) delete burg.coa;

  return {
    result: { burgId: request.burgId, removedCoa },
    topics: ["map.settlements", "map.annotations", "simulation.burgs", ...handlerTopics]
  };
}
