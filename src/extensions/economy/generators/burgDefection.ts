/**
 * Towns that leave their State after a long uprising (docs/plan/burg-defection.md §4, Phase D1).
 *
 * - A town in uprising for `DEFECTION_RULES.months` (12) months leaves, unless it is a capital, its
 *   ruler granted alms or a remission in those months (§4.1), or its discontent has fallen below the
 *   uprising line (80, not lowered by ties; famine-relief-and-discontent.md decisions 19 and 22).
 * - It leaves with the towns in uprising tied to it (`getBurgBonds()`, solidarity): the group
 *   is the town plus every tied town of its State in uprising, transitively. Capitals stay, and
 *   so does a tied town below the uprising line (decisions 21 and 22).
 * - Each member that sees a hostile State with grain to spare (foreign view ≥ 0.6, diplomacy
 *   `Enemy`, `Rival` or `Suspicion`, famine stage `calm` or `watch`, sellable grain in its
 *   markets) defects to the group's best such State; the rest go autonomous, together in one
 *   league when two or more do (§4.2–§4.3).
 * - Its hinterland leaves with it; provinces are rebuilt only for the totals (§4.4).
 * - A State that loses 30% of its towns (at least 3) within 12 months falls into civil unrest
 *   (§4.5, coupAftermath.ts).
 *
 * Off with `fmg-burg-defection`, and whenever `fmg-burg-uprisings` is off.
 */

import { getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { recomputePoliticalAggregates, transferCellsToState } from "@/extensions/hostCore";
import type { Burg, IndependentBurgGovernance, State } from "@/extensions/hostTypes";
import { simEvents } from "@/simulation/events";
import { isBurgDefectionEnabled, isBurgUprisingsEnabled } from "@/simulation/famineReliefSettings";
import { clearBurgHinterlands, getBurgBonds, getBurgHinterlands, getForeignViews } from "./burgHinterlands";
import { clearUnrest, monthIndex, UNREST_RULES } from "./burgUnrest";
import { appendCouncilLog } from "./councilSession";
import { applyDefectionCivilUnrest } from "./coupAftermath";
import { readRelation, writeBilateralRelation } from "./diplomacyRelations";
import { sellableGrain } from "./grainArbitrage";

/** Provisional values (burg-defection.md §4, decisions 1–6). */
export const DEFECTION_RULES = {
  /** Months in uprising before a town leaves (decision 1). */
  months: 12,
  /** A concession within this many months keeps the town (§4.1). */
  concessionMemory: 12,
  /** A foreign State must be this well known to the town to be called in (§4.3). */
  minView: 0.6,
  /** Relations with the old State that allow a defection (decision 2). */
  hostile: ["Enemy", "Rival", "Suspicion"] as readonly string[],
  /**
   * Months a group may wait in uprising for a hostile neighbour's grain (sellable grain is
   * seasonal: most markets have some only after the harvest) before it goes autonomous (§4.3).
   */
  waitForGrain: 12,
  /** A defector's discontent is multiplied by this (§4.4). */
  defectorDiscontent: 0.5,
  /** Civil unrest when this share of a State's towns left within `civilWindow` months (§4.5). */
  civilShare: 0.3,
  civilMinTowns: 3,
  civilWindow: 12,
  civilLegitimacy: 40,
  civilMilitaryDiscontent: 20,
  /** Will to resist of an autonomous town, and of one in a league (§4.2). */
  autonomyResolve: 70,
  leagueResolve: 80
};

export interface BurgDefectionResult {
  autonomy: number;
  defection: number;
  civilUnrest: number[];
}

const liveState = (states: State[], stateId: number) => stateId > 0 && !!states[stateId] && !states[stateId].removed;

/**
 * Sellable grain open to each State: in every market its towns trade in, and in the markets
 * centred on its towns (a market serves towns across borders, and many States centre none).
 */
function sellableGrainByState(): Map<number, number> {
  const { pack } = getWorldContext();
  const marketsOf = new Map<number, Set<number>>();
  const add = (stateId: number, marketId: number) => {
    if (!stateId || !marketId) return;
    let set = marketsOf.get(stateId);
    if (!set) {
      set = new Set();
      marketsOf.set(stateId, set);
    }
    set.add(marketId);
  };
  const grainOf = new Map<number, number>();
  for (const market of getMarkets()) {
    if (!market?.i || market.dissolving || !market.foodLedger) continue;
    grainOf.set(market.i, sellableGrain(market.foodLedger));
    add((pack.burgs[market.centerBurgId] as Burg | undefined)?.state ?? 0, market.i);
  }
  for (const burg of (pack.burgs ?? []) as Burg[]) {
    if (burg?.i && !burg.removed && burg.market) add(burg.state ?? 0, burg.market);
  }
  const result = new Map<number, number>();
  for (const [stateId, markets] of marketsOf) {
    let grain = 0;
    for (const marketId of markets) grain += grainOf.get(marketId) ?? 0;
    result.set(stateId, grain);
  }
  return result;
}

/** Whether `stateId` is hostile to `fromStateId` and spared the famine (§4.3, decisions 2–3). */
function isHostileAndFed(states: State[], fromStateId: number, stateId: number): boolean {
  if (stateId === fromStateId || !liveState(states, stateId)) return false;
  if (!DEFECTION_RULES.hostile.includes(readRelation(states[fromStateId], stateId))) return false;
  const stage = states[stateId].droughtStage ?? "calm";
  return stage === "calm" || stage === "watch";
}

/** Whether the town left a State within `months` months (it stays put that long, D2). */
function leftRecently(burg: Burg, now: number): boolean {
  const last = burg.defection;
  return !!last && now - (last.year * 12 + last.month) < DEFECTION_RULES.months;
}

/** Groups the ready towns with the tied towns of their State in uprising (solidarity). */
function departingGroups(ready: Burg[], burgs: Burg[], now: number): Burg[][] {
  const bonds = getBurgBonds();
  const taken = new Set<number>();
  const groups: Burg[][] = [];
  for (const seed of ready) {
    if (taken.has(seed.i as number)) continue;
    const group: Burg[] = [];
    const queue = [seed];
    taken.add(seed.i as number);
    while (queue.length) {
      const burg = queue.shift() as Burg;
      group.push(burg);
      for (const otherId of bonds.get(burg.i as number)?.keys() ?? []) {
        const other = burgs[otherId];
        if (taken.has(otherId) || !other || other.removed || other.capital) continue;
        if (other.state !== seed.state || other.unrestStage !== "uprising" || leftRecently(other, now)) continue;
        // A tied town calming down stays too, and does not carry the group on (decision 21).
        if (calming(other)) continue;
        taken.add(otherId);
        queue.push(other);
      }
    }
    groups.push(group.sort((a, b) => (a.i as number) - (b.i as number)));
  }
  return groups;
}

/**
 * An autonomous town's mind toward the State it left follows its discontent (D2): the
 * independence faction weighs the discontent, the rest want to return, and the affinity to the
 * old State is 40 − discontent. The old State's yearly offer (`evaluateDiplomaticIncorporation`,
 * with its autonomy guarantee) passes once discontent falls below about 45.
 */
export function settleAutonomyMood(burg: Burg): boolean {
  const governance = burg.independentGovernance;
  const fromStateId = burg.defection?.fromStateId;
  if (!governance || !fromStateId || burg.state || governance.autonomyStatus !== "full_independent") return false;
  const discontent = Math.max(0, Math.min(100, Math.round(burg.discontent ?? 0)));
  const affinity = 40 - discontent;
  const factions = [
    { targetStateId: 0, weight: discontent, label: "Independence" },
    { targetStateId: fromStateId, weight: 100 - discontent, label: "Return" }
  ];
  const old = governance.stances[fromStateId];
  const overallStance = affinity < -20 ? "hostile" : affinity < 20 ? "cautious" : "friendly";
  if (
    old?.affinity === affinity &&
    old.overallStance === overallStance &&
    governance.factions[0]?.weight === discontent &&
    governance.factions.length === 2
  )
    return false;
  governance.factions = factions;
  governance.stances[fromStateId] = {
    targetStateId: fromStateId,
    affinity,
    threat: old?.threat ?? 60,
    economicDependence: old?.economicDependence ?? 30,
    overallStance
  };
  return true;
}

function autonomousGovernance(inLeague: boolean): IndependentBurgGovernance {
  return {
    form: "free_commune",
    factions: [],
    stances: {},
    autonomyStatus: "full_independent",
    defenseResolve: inLeague ? DEFECTION_RULES.leagueResolve : DEFECTION_RULES.autonomyResolve
  };
}

/** Moves a town and its hinterland out of its State. Returns the cells that left with it. */
function leave(burg: Burg, toStateId: number, hinterland: Int32Array): number[] {
  const { cells } = getWorldContext().pack;
  const fromStateId = burg.state ?? 0;
  const moved: number[] = [];
  for (let cellId = 0; cellId < hinterland.length; cellId++) {
    if (hinterland[cellId] !== burg.i || cells.state[cellId] !== fromStateId) continue;
    moved.push(cellId);
  }
  if (typeof burg.cell === "number" && !moved.includes(burg.cell)) moved.push(burg.cell);
  transferCellsToState(getWorldContext().pack, moved, toStateId);
  burg.state = toStateId;
  const history = burg.stateHistory?.length ? [...burg.stateHistory] : [fromStateId];
  history.push(toStateId);
  burg.stateHistory = history;
  return moved;
}

function settle(burg: Burg, fromStateId: number, toStateId: number, cells: number[], now: number): void {
  burg.defection = {
    year: Math.floor((now - 1) / 12),
    month: ((now - 1) % 12) + 1,
    fromStateId,
    toStateId,
    kind: toStateId ? "defection" : "autonomy",
    cells
  };
  clearUnrest(burg);
  delete burg.reliefGrievance;
  delete burg.pollTaxRemittedUntil;
  delete burg.lastConcessionMonth;
  if (toStateId) burg.discontent = Math.round((burg.discontent ?? 0) * DEFECTION_RULES.defectorDiscontent);
  simEvents.dispatchEvent(
    new CustomEvent("fmg:burg-defection", {
      detail: {
        burgId: burg.i,
        fromStateId,
        toStateId,
        kind: burg.defection.kind,
        leagueId: burg.independentGovernance?.leagueId
      }
    })
  );
}

/** Records the departures and brings civil unrest when too many towns left within a year (§4.5). */
function recordLosses(state: State, burgIds: number[], now: number): boolean {
  const log = (state.defectionLog ?? []).filter(entry => entry.month > now - DEFECTION_RULES.civilWindow);
  for (const burgId of burgIds) log.push({ month: now, burgId });
  state.defectionLog = log;
  if (state.civilUnrest) return false;
  const remaining = ((getWorldContext().pack.burgs ?? []) as Burg[]).filter(
    burg => burg?.i && !burg.removed && burg.state === state.i
  ).length;
  const before = remaining + log.length;
  if (log.length < DEFECTION_RULES.civilMinTowns || log.length < DEFECTION_RULES.civilShare * before) return false;
  applyDefectionCivilUnrest(state, log.length, before, {
    legitimacy: DEFECTION_RULES.civilLegitimacy,
    militaryDiscontent: DEFECTION_RULES.civilMilitaryDiscontent
  });
  return true;
}

/**
 * A town in uprising whose discontent has fallen below the uprising line. Ties lower the line a
 * town joins an uprising at, not the line it leaves its State at: a tied town's lowered line sits
 * near the line its uprising clears at, so nearly every town in uprising would stay above it
 * (famine-relief-and-discontent.md decisions 19, 21 and 22).
 */
function calming(burg: Burg): boolean {
  return (burg.discontent ?? 0) < UNREST_RULES.uprisingDiscontent;
}

/** The towns ready to leave this month (§4.1). */
function readyTowns(burgs: Burg[], states: State[], now: number): Burg[] {
  return burgs.filter(burg => {
    if (!burg?.i || burg.removed || burg.capital || burg.unrestStage !== "uprising") return false;
    if (!liveState(states, burg.state ?? 0)) return false;
    if ((states[burg.state as number] as State).capital === burg.i) return false;
    if (leftRecently(burg, now)) return false;
    if (burg.uprisingSince === undefined || now - burg.uprisingSince < DEFECTION_RULES.months) return false;
    if (calming(burg)) return false;
    return !(
      burg.lastConcessionMonth !== undefined && now - burg.lastConcessionMonth < DEFECTION_RULES.concessionMemory
    );
  });
}

let moodMonth = -1;

/** Once a month, each autonomous town's mind toward its old State (D2). Returns whether any changed. */
export function settleAllAutonomyMoods(): boolean {
  const now = monthIndex();
  if (now === moodMonth) return false;
  moodMonth = now;
  let changed = false;
  for (const burg of (getWorldContext().pack.burgs ?? []) as Burg[]) {
    if (burg?.i && !burg.removed && burg.defection?.kind === "autonomy" && settleAutonomyMood(burg)) changed = true;
  }
  return changed;
}

/**
 * Lets the towns that rose long enough leave their State (§4.1). Returns null when nothing
 * changed; otherwise the State and province totals and the hinterlands have been rebuilt.
 */
export function settleBurgDefections(): BurgDefectionResult | null {
  if (!isBurgUprisingsEnabled() || !isBurgDefectionEnabled()) return null;
  const world = getWorldContext();
  const burgs = (world.pack.burgs ?? []) as Burg[];
  const states = (world.pack.states ?? []) as State[];
  const now = monthIndex();
  const ready = readyTowns(burgs, states, now);
  if (!ready.length) return null;

  const hinterland = getBurgHinterlands();
  const views = getForeignViews();
  const grain = sellableGrainByState();
  const result: BurgDefectionResult = { autonomy: 0, defection: 0, civilUnrest: [] };
  const lost = new Map<number, number[]>();

  for (const group of departingGroups(ready, burgs, now)) {
    const fromStateId = group[0].state as number;
    const from = states[fromStateId];
    // The State the group calls in: the most known hostile State with grain to spare.
    const pull = new Map<number, number>();
    let hostileWithoutGrain = false;
    for (const burg of group) {
      for (const [stateId, weight] of views.get(burg.i as number) ?? []) {
        if (weight < DEFECTION_RULES.minView || !isHostileAndFed(states, fromStateId, stateId)) continue;
        if (!((grain.get(stateId) ?? 0) > 0)) {
          hostileWithoutGrain = true;
          continue;
        }
        pull.set(stateId, (pull.get(stateId) ?? 0) + weight * Math.log1p(grain.get(stateId) ?? 0));
      }
    }
    const targetId = [...pull.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
    // A hostile neighbour has no grain to sell this month: wait for its harvest a while.
    const longest = Math.max(...group.map(burg => (burg.uprisingSince === undefined ? 0 : now - burg.uprisingSince)));
    if (!targetId && hostileWithoutGrain && longest < DEFECTION_RULES.months + DEFECTION_RULES.waitForGrain) continue;
    const sees = (burg: Burg) =>
      !!targetId && (views.get(burg.i as number)?.get(targetId) ?? 0) >= DEFECTION_RULES.minView;
    const defectors = group.filter(sees);
    const autonomous = group.filter(burg => !sees(burg));
    const leagueId = autonomous.length > 1 ? (autonomous[0].i as number) : undefined;

    for (const burg of defectors) {
      const cells = leave(burg, targetId, hinterland);
      settle(burg, fromStateId, targetId, cells, now);
      result.defection++;
    }
    if (defectors.length) {
      const target = states[targetId];
      writeBilateralRelation(from, target, "Enemy");
      const names = defectors.map(burg => burg.name ?? `town ${burg.i}`).join(", ");
      appendCouncilLog(from, "note", `${names} went over to ${target.name}; we are at war with ${target.name}.`);
      appendCouncilLog(target, "note", `${names} of ${from.name} came over to us; ${from.name} is now our enemy.`);
    }
    for (const burg of autonomous) {
      burg.independentGovernance = autonomousGovernance(leagueId !== undefined);
      if (leagueId !== undefined) burg.independentGovernance.leagueId = leagueId;
      const cells = leave(burg, 0, hinterland);
      settle(burg, fromStateId, 0, cells, now);
      settleAutonomyMood(burg);
      result.autonomy++;
    }
    if (autonomous.length) {
      const names = autonomous.map(burg => burg.name ?? `town ${burg.i}`).join(", ");
      appendCouncilLog(
        from,
        "note",
        autonomous.length > 1 ? `${names} threw off our rule and leagued together.` : `${names} threw off our rule.`
      );
    }
    lost.set(fromStateId, [...(lost.get(fromStateId) ?? []), ...group.map(burg => burg.i as number)]);
  }

  if (!lost.size) return null;
  recomputePoliticalAggregates(world);
  clearBurgHinterlands();
  for (const [stateId, burgIds] of lost) {
    if (recordLosses(states[stateId], burgIds, now)) result.civilUnrest.push(stateId);
  }
  return result;
}
