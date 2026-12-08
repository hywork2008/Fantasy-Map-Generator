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
 * Comparison with foreign relief (§4.5) comes in P3.
 */

import { getSimulationYear, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg, State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getFamineReliefBaseCover } from "@/simulation/famineReliefSettings";
import { RELIEF_GRIEVANCE_MONTHS } from "./burgDiscontent";
import { type FamineReliefOutcome, getPeopleReliefNeed, getReliefExpectation } from "./famineRelief";

/**
 * `e_ref`: a gap of this much shortfall share counts as full grievance (§4.6). It is the relief
 * base cover itself (decision 15), so the setting moves giving and expecting together.
 */
export function getReliefGrievanceReference(): number {
  return getFamineReliefBaseCover();
}

const LAND_HEIGHT = 20;

let hinterlandCache: { year: number; owner: Int32Array } | undefined;

/** Drops the cached hinterlands (a new map, or a test). */
export function clearBurgHinterlands(): void {
  hinterlandCache = undefined;
}

/**
 * Each cell's town (burg id, 0 for none): the State's land cells go to the nearest of its own
 * towns by steps over neighbouring land cells of the same State (§4.4, decision 8). Built once a
 * simulation year.
 */
export function getBurgHinterlands(): Int32Array {
  const year = getSimulationYear();
  if (hinterlandCache?.year === year) return hinterlandCache.owner;
  const { cells, burgs } = getWorldContext().pack;
  const cellCount = cells.i.length;
  const owner = new Int32Array(cellCount);
  const queue = new Int32Array(cellCount);
  let tail = 0;
  for (const burg of (burgs ?? []) as Burg[]) {
    if (!burg?.i || burg.removed || typeof burg.cell !== "number") continue;
    if (owner[burg.cell]) continue;
    owner[burg.cell] = burg.i;
    queue[tail++] = burg.cell;
  }
  for (let head = 0; head < tail; head++) {
    const cellId = queue[head];
    const state = cells.state[cellId];
    for (const next of cells.c[cellId] ?? []) {
      if (owner[next] || cells.h[next] < LAND_HEIGHT || cells.state[next] !== state) continue;
      owner[next] = owner[cellId];
      queue[tail++] = next;
    }
  }
  hinterlandCache = { year, owner };
  return owner;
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

/** The gap between expected and received relief, scaled to 0..1 (§4.6). */
export function getReliefGrievanceValue(expected: number, received: number): number {
  const reference = getReliefGrievanceReference();
  if (!(expected > 0) || !(reference > 0)) return 0;
  return rn(Math.min(1, Math.max(0, expected - received) / reference), 3);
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
    const value = getReliefGrievanceValue(expected, received);
    burg.reliefGrievance = value > 0 ? { value, months: RELIEF_GRIEVANCE_MONTHS } : undefined;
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
