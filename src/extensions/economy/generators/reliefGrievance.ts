/**
 * The towns' grievance at famine relief that falls short of custom
 * (docs/plan/famine-relief-and-discontent.md §4.4, §4.6, Phase P2).
 *
 * When a State's famine relief is settled, each of its towns compares the share of the shortfall
 * its people expect their rulers to make good (`e`, form and period only) with the share they got
 * (`r`). The gap `max(0, e - r)`, scaled by `getReliefGrievanceReference()`, is the town's
 * `reliefGrievance` for the next 12 months; burgDiscontent.ts turns it into monthly discontent.
 * - Monarchy, Republic, Theocracy: the State's coverage, the same for every town.
 * - Union: each town's own, from what it paid and its share of the remission, against the need of
 *   its people and its hinterland (the State's land cells nearest to it).
 * A town also compares its relief with that of the foreign States its people hear of
 * (burgHinterlands.ts `getForeignViews()`), when they too are in famine this year (§4.5, decision 6):
 * `g_foreign = max over S (w_S × max(0, r_S − r))` adds to the gap, and the State with the largest
 * one is kept on the town for the migration queue (§4.7). Better relief at home lowers nothing
 * (decision 7).
 */

import { getSimulationYear, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg, State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getFamineReliefBaseCover } from "@/simulation/famineReliefSettings";
import { RELIEF_GRIEVANCE_MONTHS } from "./burgDiscontent";
import { getBurgHinterlands, getForeignViews } from "./burgHinterlands";
import { type FamineReliefOutcome, getPeopleReliefNeed, getReliefExpectation } from "./famineRelief";

/**
 * `e_ref`: a gap of this much shortfall share counts as full grievance (§4.6). It is the relief
 * base cover itself (decision 15), so the setting moves giving and expecting together.
 */
export function getReliefGrievanceReference(): number {
  return getFamineReliefBaseCover();
}

/** Rural population points of each town's hinterland, for the towns of one State. */
function hinterlandRural(stateId: number): Map<number, number> {
  const { cells } = getWorldContext().pack;
  const owner = getBurgHinterlands();
  const rural = new Map<number, number>();
  for (let cellId = 0; cellId < owner.length; cellId++) {
    const burgId = owner[cellId];
    if (!burgId || cells.state[cellId] !== stateId) continue;
    rural.set(burgId, (rural.get(burgId) ?? 0) + (cells.pop[cellId] ?? 0));
  }
  return rural;
}

/** How strongly the gap to foreign relief counts against the gap to custom (§4.6). Provisional. */
export const FOREIGN_RELIEF_WEIGHT = 1;

/**
 * The gap between expected and received relief, plus the weighted gap to foreign relief, scaled
 * to 0..1 (§4.6).
 */
export function getReliefGrievanceValue(expected: number, received: number, foreignGap = 0): number {
  const reference = getReliefGrievanceReference();
  if (!(reference > 0)) return 0;
  const own = expected > 0 ? Math.max(0, expected - received) : 0;
  return rn(Math.min(1, (own + FOREIGN_RELIEF_WEIGHT * Math.max(0, foreignGap)) / reference), 3);
}

/** A State in famine whose relief was settled this year, and so is compared across borders. */
function isStrickenThisYear(state: State | undefined): boolean {
  if (!state || state.removed) return false;
  const stage = state.droughtStage;
  return (stage === "active" || stage === "severe") && state.lastReliefByMeans?.year === getSimulationYear();
}

/** The largest weighted lead of a foreign stricken State's relief over `received` (§4.5). */
function foreignGapOf(burg: Burg, received: number): { gap: number; stateId?: number } {
  const states = getWorldContext().pack.states as State[];
  let best: { gap: number; stateId?: number } = { gap: 0 };
  for (const [stateId, weight] of getForeignViews().get(burg.i as number) ?? []) {
    const other = states[stateId];
    if (!isStrickenThisYear(other)) continue;
    const gap = weight * Math.max(0, (other.reliefCoverage ?? 0) - received);
    if (gap > best.gap) best = { gap, stateId };
  }
  return best;
}

/**
 * Sets the grievance of every town of a State whose famine relief was just settled. Outside a
 * famine stage it leaves the towns' running grievance to run out.
 */
export function settleStateReliefGrievance(
  state: State,
  stage: string,
  shortfall: number,
  outcome: FamineReliefOutcome
): void {
  if (stage !== "active" && stage !== "severe") return;
  const towns = ((getWorldContext().pack.burgs ?? []) as Burg[]).filter(
    burg => burg?.i && !burg.removed && burg.state === state.i
  );
  if (!towns.length) return;
  const expected = getReliefExpectation(state);
  const perTown = outcome.paidByTown ? unionCoverage(state, towns, shortfall, outcome) : undefined;
  for (const burg of towns) {
    const received = perTown ? (perTown.get(burg.i as number) ?? 0) : (state.reliefCoverage ?? 0);
    const foreign = foreignGapOf(burg, received);
    const value = getReliefGrievanceValue(expected, received, foreign.gap);
    burg.reliefGrievance =
      value > 0
        ? {
            value,
            months: RELIEF_GRIEVANCE_MONTHS,
            ...(foreign.stateId
              ? {
                  foreignStateId: foreign.stateId,
                  foreignGap: rn(Math.min(1, foreign.gap / getReliefGrievanceReference()), 3)
                }
              : {})
          }
        : undefined;
  }
}

/** A Union's coverage town by town: what the town paid and its people's share of the remission. */
function unionCoverage(
  state: State,
  towns: Burg[],
  shortfall: number,
  outcome: FamineReliefOutcome
): Map<number, number> {
  const rural = hinterlandRural(state.i);
  const statePeople = Math.max(0, state.rural ?? 0) + Math.max(0, state.urban ?? 0);
  const coverage = new Map<number, number>();
  for (const burg of towns) {
    const townRural = rural.get(burg.i as number) ?? 0;
    const townUrban = Math.max(0, burg.population ?? 0);
    const need = getPeopleReliefNeed(state, townRural, townUrban, shortfall).value;
    if (!(need > 0)) continue;
    const remissionShare = statePeople > 0 ? (townRural + townUrban) / statePeople : 0;
    const granted = (outcome.paidByTown?.get(burg.i as number) ?? 0) + outcome.remission * remissionShare;
    coverage.set(burg.i as number, Math.min(1, granted / need));
  }
  return coverage;
}
