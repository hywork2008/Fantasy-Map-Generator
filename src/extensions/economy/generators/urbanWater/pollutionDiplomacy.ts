import { getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { setStateCash } from "../accounts";
import {
  applyPollutionDiplomaticAlert,
  buildInterstatePollutionEdges,
  settlePollutionCompensation
} from "../urbanWaterTech";
import type { UrbanWaterSystem } from "../urbanWaterTypes";
import { geographyOfBurg } from "./geography";
import { recomputeSystemPreservingState } from "./recomputeSystem";
import { collectBurgRiverMeta } from "./riverPollution";
import { actualUrbanPeople, clamp01 } from "./waterMath";

/** Phase 4: interstate pollution indemnity + soft diplomatic strain. */
export function applyPollutionDiplomacy(systems: UrbanWaterSystem[]): UrbanWaterSystem[] {
  const world = getWorldContext();
  const burgs = world.pack.burgs;
  const states = world.pack.states;
  if (!states?.length) return systems;

  const { burgRiver, burgUpstreamRank } = collectBurgRiverMeta(systems);
  const burgState = new Map<number, number>();
  for (const system of systems) {
    const stateId = burgs[system.burgId]?.state ?? 0;
    if (stateId) burgState.set(system.burgId, stateId);
  }

  const edges = buildInterstatePollutionEdges({
    systems,
    burgState,
    burgRiver,
    burgUpstreamRank
  });
  if (!edges.length) {
    return systems.map(s => ({ ...s, lastPollutionCompensationPaid: 0, lastPollutionCompensationReceived: 0 }));
  }

  const previousStrain = new Map(systems.map(s => [s.burgId, s.pollutionDiplomaticStrain]));
  const settlement = settlePollutionCompensation({
    edges,
    getStateTreasury: id => states[id]?.treasury ?? 0,
    setStateTreasury: (id, value) => {
      if (states[id]?.i) setStateCash(states[id], value, "water.restore");
    },
    getBurgProduct: id => burgs[id]?.product ?? 0,
    getBurgPeople: id => {
      const b = burgs[id];
      if (!b) return 0;
      return actualUrbanPeople(b, world.populationRate, world.urbanization);
    },
    previousStrain
  });

  applyPollutionDiplomaticAlert({
    unpaidStatePairs: settlement.unpaidStatePairs,
    getAlert: id => states[id]?.alert ?? 0,
    setAlert: (id, value) => {
      if (states[id]?.i) states[id].alert = value;
    }
  });

  return systems.map(system => {
    const paid = settlement.byBurgPaid.get(system.burgId) ?? 0;
    const received = settlement.byBurgReceived.get(system.burgId) ?? 0;
    const strain = settlement.byBurgStrain.get(system.burgId) ?? system.pollutionDiplomaticStrain * 0.55;
    if (paid === 0 && received === 0 && Math.abs(strain - system.pollutionDiplomaticStrain) < 0.001) {
      return {
        ...system,
        lastPollutionCompensationPaid: 0,
        lastPollutionCompensationReceived: 0,
        pollutionDiplomaticStrain: rn(strain, 4)
      };
    }
    const burg = burgs[system.burgId];
    if (!burg?.i) {
      return {
        ...system,
        lastPollutionCompensationPaid: paid,
        lastPollutionCompensationReceived: received,
        pollutionDiplomaticStrain: rn(strain, 4)
      };
    }
    const geography = geographyOfBurg(burg);
    const people = actualUrbanPeople(burg, world.populationRate, world.urbanization);
    // Strain slightly worsens health pressure via recompute using elevated contamination feel —
    // encoded by carrying strain on the system for score/UI; contamination already set.
    const next = recomputeSystemPreservingState(burg, geography, people, system, {
      lastPollutionCompensationPaid: paid,
      lastPollutionCompensationReceived: received,
      pollutionDiplomaticStrain: strain
    });
    // Soft health penalty when grievances go unpaid.
    if (strain > 0.35) {
      next.healthPressure = rn(clamp01(next.healthPressure + (strain - 0.35) * 0.2), 4);
    }
    return next;
  });
}
