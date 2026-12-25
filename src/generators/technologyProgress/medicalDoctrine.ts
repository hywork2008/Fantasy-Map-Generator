import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { isErroneousKnowledgeEnabled } from "@/simulation/erroneousKnowledgeSettings";
import { type MedicalDoctrineShares, mercuryAvailability, practiceShare } from "@/utils/medicalDoctrinePolicy";
import { progressKey, type TechnologySignals } from "../technologyTypes";
import { stateContactMobility } from "./contactMobility";
import { asNumber, asStockArray, isRecord } from "./sliceReaders";
import { getProgressIndex, getTechnologyAdoptionShare, getTechnologyState } from "./stageQueries";

/** Which technology each practice share comes from (State.medicalDoctrine). */
const MEDICAL_DOCTRINE_TECHNOLOGIES: Readonly<Record<keyof MedicalDoctrineShares, string>> = {
  bloodletting: "therapeuticBloodletting",
  mercurialTherapy: "mercurialTherapy",
  miasma: "miasmaTheory",
  arsphenamine: "arsenicalChemotherapy"
};

/**
 * Practice shares of the medical doctrines for one State (§6.1). All 0 when the
 * erroneous-knowledge setting is off or the node does not exist yet. Mercurial therapy is scaled
 * by how easily mercury is had (§6.3), read from `signals` (none = no material limit).
 */
export function getStateMedicalDoctrine(stateId: number, signals?: TechnologySignals): MedicalDoctrineShares {
  const shares: MedicalDoctrineShares = {};
  if (!isErroneousKnowledgeEnabled()) return shares;
  const progress = getProgressIndex(getTechnologyState().progress);
  for (const [field, technologyId] of Object.entries(MEDICAL_DOCTRINE_TECHNOLOGIES) as [
    keyof MedicalDoctrineShares,
    string
  ][]) {
    const entry = progress.get(progressKey(technologyId, "state", stateId));
    if (!entry) continue;
    let value = practiceShare(
      getTechnologyAdoptionShare({ id: technologyId, minimum: "adopted" }, stateId),
      entry.abandonment
    );
    if (field === "mercurialTherapy" && value > 0) {
      value *= mercuryAvailability({
        economy: isRecord(simulationContext.extensions?.economy),
        cinnabarAccess: signals?.cinnabarAccess ?? 1,
        mercuryPlantInstallations: signals?.mercuryPlantInstallations ?? 0,
        supplyCoverage: mercurialSupplyCoverage(stateId)
      });
    }
    if (value > 0) shares[field] = value;
  }
  return shares;
}

/**
 * Share of practitioners in a State still treating the great pox with mercury, before any
 * material limit (§6.3 Phase 4). Economy sizes its apothecaries' Cinnabar/Mercury need from it.
 * 0 while erroneous knowledge is off.
 */
export function getStateMercurialPractice(stateId: number): number {
  if (!isErroneousKnowledgeEnabled()) return 0;
  const entry = getProgressIndex(getTechnologyState().progress).get(progressKey("mercurialTherapy", "state", stateId));
  if (!entry) return 0;
  return practiceShare(
    getTechnologyAdoptionShare({ id: "mercurialTherapy", minimum: "adopted" }, stateId),
    entry.abandonment
  );
}

/**
 * Share of a State's apothecary need its markets supplied at Economy's last settlement
 * (economy.mercurialTherapySupply). Undefined without a record or without need.
 */
function mercurialSupplyCoverage(stateId: number): number | undefined {
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return undefined;
  let need = 0;
  let supplied = 0;
  for (const row of asStockArray(economy.mercurialTherapySupply)) {
    if (asNumber(row.stateId) !== stateId) continue;
    need += asNumber(row.patients);
    supplied += asNumber(row.suppliedPatients);
  }
  return need > 0 ? supplied / need : undefined;
}

/**
 * Characters cannot import host modules (blob URL — charactersContext.ts), so the shares go on
 * the State in the pack. Removed when the setting is off, so such worlds save as before.
 */
export function writeStateMedicalDoctrines(
  liveStateIds: ReadonlySet<number>,
  signalsByState: ReadonlyMap<number, TechnologySignals>
): void {
  const states = worldContext.pack?.states ?? [];
  const enabled = isErroneousKnowledgeEnabled();
  for (const state of states) {
    if (!state?.i) continue;
    if (!enabled || !liveStateIds.has(state.i)) {
      if (state.medicalDoctrine !== undefined) delete state.medicalDoctrine;
      if (state.contactMobility !== undefined) delete state.contactMobility;
    } else {
      const signals = signalsByState.get(state.i);
      state.medicalDoctrine = getStateMedicalDoctrine(state.i, signals);
      // Characters multiply this by their town's size for the great-pox pressure (§6.3).
      state.contactMobility = stateContactMobility(state.i, signals?.atWar ?? false);
    }
    // Debug pins win over the recalculation (docs/plan/simulation-debug-commands.md §3.3).
    const pins = liveStateIds.has(state.i) ? simulationContext.debug?.pins?.states?.[state.i] : undefined;
    if (pins?.medicalDoctrine) state.medicalDoctrine = { ...pins.medicalDoctrine };
    if (pins?.contactMobility !== undefined) state.contactMobility = pins.contactMobility;
  }
}
