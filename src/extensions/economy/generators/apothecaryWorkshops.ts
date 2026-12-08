/**
 * Annual apothecary workshops and compounding trials.
 * Design: docs/plan/chemistry-medicine-knowledge-accumulation.md §4–7
 */

import {
  ANNUAL_GATE,
  getApothecaryWorkshops,
  getChemistryTrials,
  getSimulationYear,
  getWorldContext,
  setApothecaryWorkshops,
  setChemistryTrials,
  settleAnnualOnce
} from "@/extensions/economy/economyContext";
import { applyKnowledgeEwma, rn } from "@/extensions/hostUtils";
import { getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import type { ChemistryTrial } from "./chemistryTypes";
import {
  APOTHECARY_BUDGET,
  consumeNamed,
  debitTreasury,
  FACILITY_MAINTENANCE_RATE,
  marketIdForBurg,
  pickSponsorBurg
} from "./chemMedCommon";
import { recordObsidianPractice } from "./chemMedPractice";
import { nominal } from "./moneyScale";

const ADJUNCTS = ["Honey", "Vinegar", "Salt", "Alum", "Soap"] as const;
const PRACTITIONERS = 2;

function trialKey(stateId: number): (trial: ChemistryTrial) => boolean {
  return trial => trial.kind === "compounding" && trial.stateId === stateId && trial.status === "running";
}

export class ApothecaryWorkshopsModule {
  settleAnnual(): boolean {
    const year = getSimulationYear();
    if (!settleAnnualOnce(ANNUAL_GATE.apothecaryWorkshops)) return false;

    const workshops = [...getApothecaryWorkshops()];
    const trials = [...getChemistryTrials()];
    const states = getWorldContext().pack.states ?? [];

    for (const state of states) {
      if (!state?.i || state.removed) continue;
      const stage = getTechnologyStage("apothecaryCompounding", state.i);
      if (!isTechnologyStageAtLeast(stage, "known")) continue;

      let workshop = workshops.find(entry => entry.sponsorStateId === state.i && entry.active);
      if (!workshop) {
        const burgId = pickSponsorBurg(state.i);
        if (!burgId || !debitTreasury(state.i, nominal(APOTHECARY_BUDGET), burgId)) continue;
        workshop = {
          burgId,
          sponsorStateId: state.i,
          active: true,
          practitioners: PRACTITIONERS,
          annualBudget: nominal(APOTHECARY_BUDGET),
          compoundingRecord: 0,
          lastFundedYear: year
        };
        workshops.push(workshop);
      } else if (
        !debitTreasury(state.i, rn(nominal(APOTHECARY_BUDGET) * FACILITY_MAINTENANCE_RATE, 2), workshop.burgId)
      ) {
        workshop.active = false;
        const trial = trials.find(trialKey(state.i));
        if (trial) {
          trial.status = "failed";
          trial.lastFailureReason = "fundingCut";
          trial.failureCount += 1;
        }
        continue;
      } else {
        workshop.lastFundedYear = year;
        workshop.active = true;
      }

      const marketId = marketIdForBurg(workshop.burgId);
      const herbs = consumeNamed(marketId, "Medicinal herbs", 0.4, state.i);
      let adjunct = 0;
      for (const name of ADJUNCTS) {
        adjunct = consumeNamed(marketId, name, 0.15, state.i);
        if (adjunct > 0) break;
      }
      const sulfur = consumeNamed(marketId, "Sulfur", 0.05, state.i);
      const obsidian = consumeNamed(marketId, "Obsidian", 0.02, state.i);
      const consumed = herbs + adjunct + sulfur + obsidian;
      const viable = herbs >= 0.2 && adjunct > 0;

      let trial = trials.find(trialKey(state.i));
      if (!trial) {
        trial = {
          kind: "compounding",
          burgId: workshop.burgId,
          stateId: state.i,
          status: "running",
          operatingYears: 0,
          documentedRuns: 0,
          failureCount: 0,
          inputsConsumed: 0,
          outputsDelivered: 0
        };
        trials.push(trial);
      }
      trial.operatingYears += 1;
      trial.inputsConsumed = rn(trial.inputsConsumed + consumed, 4);
      if (viable) {
        trial.documentedRuns += 1;
        trial.status = "running";
        workshop.compoundingRecord = rn(applyKnowledgeEwma(workshop.compoundingRecord, 1, 0.15), 4);
        if (obsidian > 0) recordObsidianPractice(state.i, year);
      } else {
        trial.failureCount += 1;
        trial.lastFailureReason = herbs < 0.2 ? "materialShortage" : "invalidFormula";
        workshop.compoundingRecord = rn(applyKnowledgeEwma(workshop.compoundingRecord, 0, 0.15), 4);
      }
    }

    setApothecaryWorkshops(workshops);
    setChemistryTrials(trials);
    return true;
  }
}

export const ApothecaryWorkshops = new ApothecaryWorkshopsModule();
