/**
 * Apothecaries' mercury for the great pox (docs/plan/technology-tree-and-erroneous-knowledge.md
 * §6.3 Phase 4). Each year every town of a State practising mercurial therapy treats a share of its
 * people, and its market gives what it holds: Mercury first, Cinnabar for fumigation after. The
 * share of the need supplied becomes the State's mercury availability next year (the host reads
 * these rows), and the same need is asked of trade (markets-generator.ts), so merchants carry
 * cinnabar from the mining districts.
 *
 * Nothing runs, and nothing is written, while erroneous knowledge is off.
 */

import {
  ANNUAL_GATE,
  getMercurialTherapySupply,
  getSimulationYear,
  getWorldContext,
  setMercurialTherapySupply,
  settleAnnualOnce
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getStateMercurialPractice } from "@/generators/technologyProgress";
import { isErroneousKnowledgeEnabled } from "@/simulation/erroneousKnowledgeSettings";
import {
  CINNABAR_KG_PER_PATIENT_YEAR,
  MERCURY_KG_PER_PATIENT_YEAR,
  mercurialPatients,
  venerealDiseasePressure
} from "@/utils/medicalDoctrinePolicy";
import type { MercurialTherapySupplyRow } from "./chemistryTypes";
import { consumeNamed, findGood } from "./chemMedCommon";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import { isGoodEnabled } from "./goods-generator";

const unitKg = (name: "Mercury" | "Cinnabar") => GOOD_MEASURES[name]?.kg ?? (name === "Mercury" ? 34.5 : 1000);

/** Market units of `name` one patient needs for a year. */
export function mercurialUnitsPerPatient(name: "Mercury" | "Cinnabar"): number {
  return (name === "Mercury" ? MERCURY_KG_PER_PATIENT_YEAR : CINNABAR_KG_PER_PATIENT_YEAR) / unitKg(name);
}

function isMercuryInUse(): boolean {
  const mercury = findGood("Mercury");
  return Boolean(mercury && isGoodEnabled(mercury));
}

/** Patients per (State, market): every live town's people × its great-pox pressure × practice. */
function collectPatients(): Map<string, { stateId: number; marketId: number; patients: number }> {
  const world = getWorldContext();
  const states = world.pack.states ?? [];
  const practiceByState = new Map<number, number>();
  const byKey = new Map<string, { stateId: number; marketId: number; patients: number }>();
  for (const burg of world.pack.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.state || !burg.market) continue;
    const state = states[burg.state];
    if (!state?.i || state.removed || state.contactMobility === undefined) continue;
    let practice = practiceByState.get(burg.state);
    if (practice === undefined) {
      practice = getStateMercurialPractice(burg.state);
      practiceByState.set(burg.state, practice);
    }
    if (practice <= 0) continue;
    const people = (Number(burg.population) || 0) * (world.populationRate || 0);
    const pressure = venerealDiseasePressure({
      people,
      port: (burg.port ?? 0) > 0,
      contactMobility: state.contactMobility
    });
    const patients = mercurialPatients({ people, pressure, practice });
    if (patients <= 0) continue;
    const key = `${burg.state}:${burg.market}`;
    const entry = byKey.get(key) ?? { stateId: burg.state, marketId: burg.market, patients: 0 };
    entry.patients += patients;
    byKey.set(key, entry);
  }
  return byKey;
}

export class MercurialTherapySupplyModule {
  settleAnnual(): boolean {
    if (!isErroneousKnowledgeEnabled()) {
      // Turned off: forget last settlement so neither trade nor the host reads stale need.
      if (getMercurialTherapySupply().length) setMercurialTherapySupply([]);
      return false;
    }
    if (!settleAnnualOnce(ANNUAL_GATE.mercurialTherapySupply)) return false;

    const year = getSimulationYear();
    const mercuryInUse = isMercuryInUse();
    const mercuryPerPatient = mercurialUnitsPerPatient("Mercury");
    const cinnabarPerPatient = mercurialUnitsPerPatient("Cinnabar");
    const rows: MercurialTherapySupplyRow[] = [];
    for (const { stateId, marketId, patients } of collectPatients().values()) {
      let covered = 0;
      let mercuryUsed = 0;
      if (mercuryInUse) {
        mercuryUsed = consumeNamed(marketId, "Mercury", patients * mercuryPerPatient);
        covered += mercuryUsed / mercuryPerPatient;
      }
      const remaining = Math.max(0, patients - covered);
      const cinnabarUsed = remaining > 0 ? consumeNamed(marketId, "Cinnabar", remaining * cinnabarPerPatient) : 0;
      covered += cinnabarUsed / cinnabarPerPatient;
      const goodName = mercuryInUse ? "Mercury" : "Cinnabar";
      rows.push({
        stateId,
        marketId,
        year,
        patients: rn(patients, 2),
        suppliedPatients: rn(Math.min(patients, covered), 2),
        needUnits: rn(patients * (mercuryInUse ? mercuryPerPatient : cinnabarPerPatient), 6),
        goodName,
        mercuryUsed: rn(mercuryUsed, 6),
        cinnabarUsed: rn(cinnabarUsed, 6)
      });
    }
    setMercurialTherapySupply(rows);
    return true;
  }
}

export const MercurialTherapySupply = new MercurialTherapySupplyModule();

/** Units of each Good the apothecaries of each market ask of trade (last settlement's need). */
export function getMercurialTherapyTradeDemand(): Map<number, Map<string, number>> {
  const demand = new Map<number, Map<string, number>>();
  if (!isErroneousKnowledgeEnabled()) return demand;
  for (const row of getMercurialTherapySupply()) {
    if (!(row.needUnits > 0)) continue;
    const byGood = demand.get(row.marketId) ?? new Map<string, number>();
    byGood.set(row.goodName, (byGood.get(row.goodName) ?? 0) + row.needUnits);
    demand.set(row.marketId, byGood);
  }
  return demand;
}
