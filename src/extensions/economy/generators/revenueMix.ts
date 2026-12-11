import {
  getSimulationCharacters as getCharacters,
  hasCharactersContext
} from "@/extensions/characters/charactersContext";
import { stateHasActiveConflict } from "@/extensions/hostCore";
import type { State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getRulerId } from "@/extensions/nobility/nobilityContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postCharacterCash, postDepartmentCash, postStateCash, setStateCash } from "./accounts";
import { ensureDepartmentBalances } from "./treasuryAllocation";

/**
 * Multi-ledger PR-6 — thin form-differentiated revenue mix.
 * docs/plan/multi-ledger-fiscal-architecture.md / polity-fiscal-regimes-historical.md P2.
 *
 * Applied after this cycle's domestic income is credited to L2 and before allocateTreasury.
 * Does not invent new tax kinds; only routes already-collected cash differently by form.
 */

/** Theocracy: share of this cycle's domestic income taken as tithe straight into L3a.ecclesiastica. */
export const THEOCRACY_TITHE_SHARE = 0.2;

/** Anarchy: share of this cycle's domestic income skimmed L2 → living ruler L0 (war-chest proximity). */
export const ANARCHY_PLUNDER_SHARE = 0.35;

export interface RevenueMixResult {
  /** Domestic income plus the wartime Monarchy subsidy (input to allocateTreasury %). */
  adjustedDomesticIncome: number;
  /** Cash moved L2 → L3a.ecclesiastica (Theocracy tithe). */
  titheToEcclesiastica: number;
  /** Cash moved L2 → ruler L0 (Anarchy plunder share). */
  plunderToRuler: number;
  /** Movables subsidy a Monarchy at war raised from its households and credited to L2. */
  wartimeSubsidy: number;
}

/**
 * Whether this State levies the extraordinary movables subsidy this month: a Monarchy at war
 * (docs/plan/war-status-review.md §5.1), unless its council has refused the extraordinary tax
 * (PR-11). Other forms levy none.
 */
export function isWarSubsidyLevied(state: Pick<State, "i" | "form" | "councilApprovals">): boolean {
  if (state.form !== "Monarchy" || !stateHasActiveConflict(state)) return false;
  return !(state.councilApprovals && !state.councilApprovals.extraordinaryTax);
}

export interface WarSubsidyDemand {
  urban: number;
  rural: number;
}

/**
 * This month's movables subsidy asked of a State's households: the year's tenth of the towns' cash
 * and fifteenth of the countryside's (`warSubsidyUrbanShare` / `warSubsidyRuralShare`), one twelfth
 * a month. 0 when the State does not levy it (docs/plan/workshop-toll-war-subsidy.md §2.2).
 */
export function getWarSubsidyDemand(
  state: Pick<State, "i" | "form" | "councilApprovals">,
  urbanHouseholdWealth: number,
  ruralHouseholdWealth: number
): WarSubsidyDemand {
  if (!isWarSubsidyLevied(state)) return { urban: 0, rural: 0 };
  const settings = getMarketSettings();
  return {
    urban: rn((Math.max(0, urbanHouseholdWealth) * Math.max(0, settings.warSubsidyUrbanShare)) / 12, 2),
    rural: rn((Math.max(0, ruralHouseholdWealth) * Math.max(0, settings.warSubsidyRuralShare)) / 12, 2)
  };
}

/**
 * Route this cycle's domestic income by form:
 * 1. Wartime Monarchy movables subsidy, levied from its households (extra L2 credit)
 * 2. Theocracy tithe → L3a.ecclesiastica off the top of L2
 * 3. Anarchy plunder share → ruler L0 off the top of L2
 *
 * Caller must have already added the *raw* domestic income to `state.treasury`.
 * Returns adjusted income for allocateTreasury nominal % (includes the wartime subsidy).
 */
export function applyFormRevenueMix(
  state: State,
  rawDomesticIncome: number,
  /**
   * Collects the movables subsidy from the State's households and returns what was raised. Only
   * called when the State levies it (`isWarSubsidyLevied`). Omitted (unit fixtures), nothing is raised.
   */
  levyWarSubsidy: () => number = () => 0
): RevenueMixResult {
  const raw = Math.max(0, rawDomesticIncome);
  let adjustedDomesticIncome = raw;
  let wartimeSubsidy = 0;
  let titheToEcclesiastica = 0;
  let plunderToRuler = 0;

  if (isWarSubsidyLevied(state)) {
    wartimeSubsidy = rn(Math.max(0, levyWarSubsidy()), 2);
    if (wartimeSubsidy > 0) {
      postStateCash(state, wartimeSubsidy, "revenue.wartimeSubsidy");
      adjustedDomesticIncome = rn(raw + wartimeSubsidy, 2);
    }
  }

  if (state.form === "Theocracy" && adjustedDomesticIncome > 0) {
    const desired = rn(adjustedDomesticIncome * THEOCRACY_TITHE_SHARE, 2);
    const available = state.treasury || 0;
    titheToEcclesiastica = rn(Math.min(desired, available), 2);
    if (titheToEcclesiastica > 0) {
      setStateCash(state, rn(available - titheToEcclesiastica, 2), "revenue.tithe");
      const balances = ensureDepartmentBalances(state);
      postDepartmentCash(balances, "ecclesiastica", titheToEcclesiastica, "revenue.tithe");
    }
  }

  if (state.form === "Anarchy" && adjustedDomesticIncome > 0 && hasCharactersContext()) {
    const rulerId = getRulerId(state);
    if (rulerId !== undefined) {
      const ruler = getCharacters().find(c => c.i === rulerId && !c.dead);
      if (ruler) {
        const desired = rn(adjustedDomesticIncome * ANARCHY_PLUNDER_SHARE, 2);
        const available = state.treasury || 0;
        plunderToRuler = rn(Math.min(desired, available), 2);
        if (plunderToRuler > 0) {
          setStateCash(state, rn(available - plunderToRuler, 2), "revenue.plunderToRuler");
          postCharacterCash(ruler, plunderToRuler, "revenue.plunderToRuler");
        }
      }
    }
  }

  return { adjustedDomesticIncome, titheToEcclesiastica, plunderToRuler, wartimeSubsidy };
}
