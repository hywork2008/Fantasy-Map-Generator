/**
 * Flight from a famine-stricken countryside and moves across borders
 * (docs/plan/famine-relief-and-discontent.md §4.7, Phase P3).
 *
 * - Flight (逃散): once a year, the rural adults of an aggrieved town's hinterland in a `severe`
 *   famine leave at the town's discontent outflow rate (at most 2% a year, decision 9). They are
 *   taken out of their cells' population, keeping each cell's floor, and join the mobile queue.
 * - Crossing: as a leaver joins the queue, a share of them is sent to a foreign State's towns.
 *   A town whose people heard of better relief in a foreign State also in famine sends
 *   `min(0.5, 2 × foreignGap)`; a stricken State's town that sees a neighbour spared the famine sends
 *   `droughtSeverity × weight × 0.5` there. Off with `fmg-cross-border-migration`.
 * - Each State keeps the year's fled, emigrated and immigrated adults (`state.emigration`).
 *
 * Imported by urbanLaborIntake.ts only one way; it must not import the queue or the fiscal code.
 */

import { getSimulationYear } from "@/extensions/economy/economyContext";
import { getCellDemographics, setCellDemographics, type WorldContext } from "@/extensions/hostCore";
import type { Burg, State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { isCrossBorderMigrationEnabled } from "@/simulation/famineReliefSettings";
import { DISCONTENT_EFFECT_FLOOR, getDiscontentOutflowRate } from "./burgDiscontent";
import { getBurgHinterlands, getForeignViews, getHinterlandBurg } from "./burgHinterlands";
import type { MobileAdultCohort } from "./urbanLaborIntakeTypes";

/** Same floor as ruralLaborRelease.ts `MINIMUM_RURAL_COMMUNITY_POPULATION` (not imported: it imports the queue). */
const MINIMUM_RURAL_COMMUNITY_POPULATION = 1;
/** A foreign relief lead below this (on the grievance scale) moves nobody across (§4.7). Provisional. */
export const CROSSING_MIN_FOREIGN_GAP = 0.1;
/** At most this share of a group of leavers crosses for better foreign relief (§4.7). Provisional. */
export const CROSSING_MAX_SHARE = 0.5;
/** The pull of a neighbour spared the famine, per unit of the home shortfall and weight (§4.7). Provisional. */
export const SPARED_NEIGHBOUR_PULL = 0.5;

const isStricken = (state: State | undefined) =>
  !!state && !state.removed && (state.droughtStage === "active" || state.droughtStage === "severe");

function emigrationRecord(state: State): NonNullable<State["emigration"]> {
  const year = getSimulationYear();
  if (state.emigration?.year !== year) state.emigration = { year, fled: 0, out: 0, in: 0 };
  return state.emigration;
}

/** Counts adults (population points) who settled in a town of another State this year. */
export function recordCrossing(world: Readonly<WorldContext>, fromStateId: number, toStateId: number, adults: number) {
  if (!(adults > 0) || fromStateId === toStateId) return;
  const states = (world.pack.states ?? []) as State[];
  const from = states[fromStateId];
  const to = states[toStateId];
  if (from && fromStateId > 0)
    from.emigration = { ...emigrationRecord(from), out: rn(emigrationRecord(from).out + adults, 3) };
  if (to && toStateId > 0) to.emigration = { ...emigrationRecord(to), in: rn(emigrationRecord(to).in + adults, 3) };
}

/**
 * Takes this year's flight out of the hinterlands of aggrieved towns in `severe` famine and hands
 * one group per town to `enqueue`. Returns the adults who fled.
 */
export function releaseFamineFlight(
  world: Readonly<WorldContext>,
  enqueue: (cohort: MobileAdultCohort) => void
): number {
  const { cells, burgs } = world.pack;
  const states = (world.pack.states ?? []) as State[];
  const rates = new Map<number, number>();
  for (const burg of (burgs ?? []) as Burg[]) {
    if (!burg?.i || burg.removed || (burg.discontent ?? 0) <= DISCONTENT_EFFECT_FLOOR) continue;
    if (states[burg.state ?? 0]?.droughtStage !== "severe") continue;
    const rate = getDiscontentOutflowRate(burg.discontent);
    if (rate > 0) rates.set(burg.i, rate);
  }
  if (!rates.size) return 0;

  const owner = getBurgHinterlands();
  const fled = new Map<number, { male: number; female: number }>();
  for (let cellId = 0; cellId < owner.length; cellId++) {
    const rate = rates.get(owner[cellId]);
    if (!rate) continue;
    const current = getCellDemographics(cells, cellId);
    const adults = current.maleAdults + current.femaleAdults;
    const total = adults + current.children + current.elders;
    const leaving = Math.min(adults * rate, Math.max(0, total - MINIMUM_RURAL_COMMUNITY_POPULATION));
    if (!(leaving > 0)) continue;
    const male = adults > 0 ? leaving * (current.maleAdults / adults) : 0;
    const female = leaving - male;
    setCellDemographics(cells, cellId, {
      children: current.children,
      maleAdults: current.maleAdults - male,
      femaleAdults: current.femaleAdults - female,
      elders: current.elders
    });
    const sum = fled.get(owner[cellId]) ?? { male: 0, female: 0 };
    fled.set(owner[cellId], { male: sum.male + male, female: sum.female + female });
  }

  let total = 0;
  for (const [burgId, { male, female }] of fled) {
    const burg = burgs[burgId] as Burg;
    const state = states[burg.state ?? 0];
    if (state)
      state.emigration = { ...emigrationRecord(state), fled: rn(emigrationRecord(state).fled + male + female, 3) };
    enqueue({
      originCell: burg.cell,
      originState: burg.state ?? 0,
      maleAdults: male,
      femaleAdults: female,
      yearsSearching: 0,
      excludeBurgId: burg.i
    });
    total += male + female;
  }
  return total;
}

/** The foreign State a group of leavers would cross to, and the share of them that does (§4.7). */
export function getCrossingChoice(
  world: Readonly<WorldContext>,
  cohort: MobileAdultCohort
): { stateId: number; share: number } | undefined {
  if (!isCrossBorderMigrationEnabled() || cohort.destinationStateIds?.length) return undefined;
  const burgId = cohort.excludeBurgId ?? getHinterlandBurg(cohort.originCell);
  const burg = burgId ? (world.pack.burgs?.[burgId] as Burg | undefined) : undefined;
  if (!burg || burg.removed) return undefined;
  const states = (world.pack.states ?? []) as State[];

  const grievance = burg.reliefGrievance;
  if (grievance?.foreignStateId && (grievance.foreignGap ?? 0) > CROSSING_MIN_FOREIGN_GAP && grievance.months > 0) {
    if (!states[grievance.foreignStateId]?.removed)
      return {
        stateId: grievance.foreignStateId,
        share: Math.min(CROSSING_MAX_SHARE, 2 * (grievance.foreignGap ?? 0))
      };
  }

  const home = states[cohort.originState];
  if (!isStricken(home)) return undefined;
  let best: { stateId: number; weight: number } | undefined;
  for (const [stateId, weight] of getForeignViews().get(burg.i as number) ?? []) {
    if (isStricken(states[stateId])) continue;
    if (!best || weight > best.weight) best = { stateId, weight };
  }
  if (!best) return undefined;
  const share = Math.min(CROSSING_MAX_SHARE, (home?.droughtSeverity ?? 0) * best.weight * SPARED_NEIGHBOUR_PULL);
  return share > 0 ? { stateId: best.stateId, share } : undefined;
}

/** Splits a group of leavers into those bound across the border (first) and the rest. */
export function splitCrossingCohort(world: Readonly<WorldContext>, cohort: MobileAdultCohort): MobileAdultCohort[] {
  const choice = getCrossingChoice(world, cohort);
  if (!choice) return [cohort];
  const crossing: MobileAdultCohort = {
    ...cohort,
    maleAdults: cohort.maleAdults * choice.share,
    femaleAdults: cohort.femaleAdults * choice.share,
    destinationStateIds: [choice.stateId]
  };
  const staying: MobileAdultCohort = {
    ...cohort,
    maleAdults: cohort.maleAdults - crossing.maleAdults,
    femaleAdults: cohort.femaleAdults - crossing.femaleAdults
  };
  return [crossing, staying];
}
