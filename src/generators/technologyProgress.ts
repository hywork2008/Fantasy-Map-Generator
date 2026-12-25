/**
 * Host-owned annual technology graph evaluator.
 * Design: docs/plan/technology-development-roadmap.md §12–§13 (Phases 1–3).
 *
 * Reads pack + optional extension slices as plain data (no extension module imports).
 * This file is the public entry and keeps the order of the yearly steps; the steps are in `technologyProgress/`.
 * Effects are exposed via pure query helpers consumed by Economy / Shipbuilding.
 */

import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { evaluateStateGremlinStatus } from "./gremlins";
import { getActiveTechnologyDefinitions, getTechnologyDefinition } from "./technologyDefinitions";
import { advanceStage, prerequisitesMet } from "./technologyProgress/advanceStage";
import { bringTechnologiesFromAbroad } from "./technologyProgress/arrivalsFromAbroad";
import { writeStateMedicalDoctrines } from "./technologyProgress/medicalDoctrine";
import { buildStateSignals } from "./technologyProgress/signals/buildStateSignals";
import { emptySignals } from "./technologyProgress/signals/emptySignals";
import { seedTechnologyStartProfile } from "./technologyProgress/startProfile";
import { ensureTechnologyState } from "./technologyProgress/stateStore";
import { settleSupersededKnowledge } from "./technologyProgress/supersededKnowledge";
import { collectLiveTechnologyHintKeys } from "./technologyProgress/technologyHints";
import { currentTechnologyWorldGates } from "./technologyProgress/worldGates";
import { progressKey, type TechnologyStage, technologyStageRank } from "./technologyTypes";

export { explainTechnologyGate } from "./technologyProgress/explainTechnologyGate";
export { getHospitalCareEffect, getIndustrialSulfuricAcidEffect } from "./technologyProgress/installationEffects";
export { getStateMaritimeAptitude } from "./technologyProgress/maritimeStart";
export { getStateMedicalDoctrine, getStateMercurialPractice } from "./technologyProgress/medicalDoctrine";
export { buildStateSignals } from "./technologyProgress/signals/buildStateSignals";
export {
  getTechnologyAdoptionShare,
  getTechnologyProgressEntries,
  getTechnologyStage,
  getTechnologyState,
  isTechnologyAtLeast
} from "./technologyProgress/stageQueries";
export { getPeriodStartStage, seedTechnologyStartProfile } from "./technologyProgress/startProfile";
export {
  getArcherLevyShare,
  getAtmosphericSteamDrainageBonus,
  getAtmosphericSteamPumpingEffect,
  getFourCourseRotationEffect,
  getGunpowderDemandTechMultiplier,
  getInternalCombustionEngineEffect,
  getMaxShipClassTierForState,
  getMechanizedTextilesEffect,
  getMechanizedTextilesOutputMultiplier,
  getMilitarySignalRocketsEffect,
  getStagingAndOrbitalInsertionEffect,
  getStateBridgeSkewLimit,
  getStateBridgeSkewTier,
  getStateLivestockTechTarget,
  isApothecaryCompoundingAdopted,
  isDistillationKnown,
  isLaboratoryGlasswareKnown
} from "./technologyProgress/stateEffects";
export { resetTechnologyProgress, setTechnologyProgressForTests } from "./technologyProgress/stateStore";
export { HINTABLE_KNOWN_RATIO_KEYS } from "./technologyProgress/technologyHints";
export { followsTechnologyPath } from "./technologyProgress/technologyPath";
export { IRON_TOOLS_TECHNOLOGY_ID } from "./technologyProgress/traditionStartStages";
export { currentTechnologyWorldGates } from "./technologyProgress/worldGates";

/**
 * Annual evaluation. Self-gates to once per simulation year.
 * Call from a host simulation system after economy knowledge stocks update.
 */
export function settleTechnologyAnnual(year = simulationContext.currentYear): boolean {
  const tech = ensureTechnologyState();
  if (tech.lastEvaluatedYear === year) return false;
  tech.lastEvaluatedYear = year;

  // Ensure every live state has rows for active definitions (new conquests / first run).
  seedTechnologyStartProfile(year);

  const gates = currentTechnologyWorldGates();
  const active = getActiveTechnologyDefinitions(gates);
  const activeIds = new Set(active.map(d => d.id));
  const signalsByState = buildStateSignals();

  // Drop progress for inactive world-gated techs and removed states.
  const liveStateIds = new Set(
    (worldContext.pack?.states ?? []).filter(s => s?.i && !s.removed).map(s => s.i as number)
  );
  tech.progress = tech.progress.filter(p => {
    if (p.scope === "state" && !liveStateIds.has(p.ownerId)) return false;
    if (!activeIds.has(p.technologyId) && !getTechnologyDefinition(p.technologyId)?.startStage) {
      // Keep start-profile rows even if somehow filtered; drop gated techs when world disables them.
      const def = getTechnologyDefinition(p.technologyId);
      if (def?.worldGates?.length) return false;
    }
    if (!activeIds.has(p.technologyId)) {
      const def = getTechnologyDefinition(p.technologyId);
      return Boolean(def && !def.worldGates?.length);
    }
    return true;
  });

  const byKey = new Map(tech.progress.map(p => [progressKey(p.technologyId, p.scope, p.ownerId), p]));
  bringTechnologiesFromAbroad(year, byKey, liveStateIds, signalsByState);
  const liveHintKeys = collectLiveTechnologyHintKeys(year);

  for (const stateId of liveStateIds) {
    const signals = signalsByState.get(stateId) ?? emptySignals();
    const stageOf = (id: string): TechnologyStage => byKey.get(progressKey(id, "state", stateId))?.stage ?? "locked";

    for (const def of active) {
      if (def.scope !== "state") continue;
      const key = progressKey(def.id, "state", stateId);
      let entry = byKey.get(key);
      // A start-profile node already at its profile stage never re-evaluates. Earlier periods seed
      // some of them lower (EARLY_PERIOD_START_STAGE), and those climb like any other node.
      if (
        def.startStage &&
        technologyStageRank(def.startStage) >= technologyStageRank("adopted") &&
        (!entry || technologyStageRank(entry.stage) >= technologyStageRank(def.startStage))
      ) {
        continue;
      }
      if (!entry) {
        entry = {
          technologyId: def.id,
          scope: "state",
          ownerId: stateId,
          stage: "locked",
          diffusion: 0
        };
        byKey.set(key, entry);
      }

      if (!prerequisitesMet(def, stageOf)) {
        // Knowledge can stall but does not forget past demonstrated/adopted stages.
        continue;
      }

      const gremlinStatus = evaluateStateGremlinStatus(stateId, worldContext, signals);

      // Hints waive allowlisted knowledge ratios on the known climb only.
      entry.stage = advanceStage(
        entry,
        def,
        signals,
        year,
        stageOf,
        liveHintKeys.has(`${stateId}:${def.id}`),
        gremlinStatus.reproducibilityFactor
      );
    }
  }

  tech.progress = [...byKey.values()];
  settleSupersededKnowledge(year, active, byKey, liveStateIds, signalsByState);
  writeStateMedicalDoctrines(liveStateIds, signalsByState);
  return true;
}
