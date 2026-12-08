/**
 * Towns that leave their State after a long uprising (docs/plan/burg-defection.md §4, Phase D1).
 *
 * - A town in uprising for `DEFECTION_RULES.months` (12) months leaves, unless it is a capital or
 *   its ruler granted alms or a remission in those months (§4.1).
 * - It leaves with the towns in uprising tied to it (`getBurgBonds()`, solidarity): the group
 *   is the town plus every tied town of its State in uprising, transitively. Capitals stay.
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
import { recomputePoliticalAggregates } from "@/extensions/hostCore";
import type { Burg, IndependentBurgGovernance, Province, State } from "@/extensions/hostTypes";
import { simEvents } from "@/simulation/events";
import { isBurgDefectionEnabled, isBurgUprisingsEnabled } from "@/simulation/famineReliefSettings";
import { clearBurgHinterlands, getBurgBonds, getBurgHinterlands, getForeignViews } from "./burgHinterlands";
import { clearUnrest, monthIndex } from "./burgUnrest";
import { appendCouncilLog } from "./councilSession";
import { applyDefectionCivilUnrest } from "./coupAftermath";
import { readRelation, writeBilateralRelation } from "./diplomacyRelations";
import { sellableGrain } from "./grainArbitrage";

const LAND_HEIGHT = 20;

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

/** Groups the ready towns with the tied towns of their State in uprising (solidarity). */
function departingGroups(ready: Burg[], burgs: Burg[]): Burg[][] {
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
        if (other.state !== seed.state || other.unrestStage !== "uprising") continue;
        taken.add(otherId);
        queue.push(other);
      }
    }
    groups.push(group.sort((a, b) => (a.i as number) - (b.i as number)));
  }
  return groups;
}

/** The target's province nearest to `cellIds`, through land (0 when it has none). */
function nearestProvince(stateId: number, cellIds: number[]): number {
  const { cells, provinces } = getWorldContext().pack;
  const owns = (provinceId: number) => {
    const province = (provinces as Province[] | undefined)?.[provinceId];
    return !!province && !province.removed && province.state === stateId;
  };
  const seen = new Set(cellIds);
  const queue = [...cellIds];
  for (let head = 0; head < queue.length; head++) {
    const cellId = queue[head];
    const provinceId = cells.province?.[cellId] ?? 0;
    if (cells.state[cellId] === stateId && owns(provinceId)) return provinceId;
    for (const next of cells.c[cellId] ?? []) {
      if (seen.has(next) || cells.h[next] < LAND_HEIGHT) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return 0;
}

function autonomousGovernance(burg: Burg, fromStateId: number, inLeague: boolean): IndependentBurgGovernance {
  // The people want no return while discontent lasts: the independence faction holds the
  // town's discontent as its weight, so a peaceful return (evaluateDiplomaticIncorporation)
  // is out of reach for the old State until the town calms down.
  const independence = Math.max(50, Math.min(100, Math.round(burg.discontent ?? 50)));
  return {
    form: "free_commune",
    factions: [
      { targetStateId: 0, weight: independence, label: "Independence" },
      { targetStateId: fromStateId, weight: 100 - independence, label: "Return" }
    ],
    stances: {
      [fromStateId]: {
        targetStateId: fromStateId,
        affinity: -40,
        threat: 60,
        economicDependence: 30,
        overallStance: "hostile"
      }
    },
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
  const province = toStateId ? nearestProvince(toStateId, moved) : 0;
  for (const cellId of moved) {
    cells.state[cellId] = toStateId;
    if (cells.province) cells.province[cellId] = province;
  }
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

/** The towns ready to leave this month (§4.1). */
function readyTowns(burgs: Burg[], states: State[], now: number): Burg[] {
  return burgs.filter(burg => {
    if (!burg?.i || burg.removed || burg.capital || burg.unrestStage !== "uprising") return false;
    if (!liveState(states, burg.state ?? 0)) return false;
    if ((states[burg.state as number] as State).capital === burg.i) return false;
    if (burg.uprisingSince === undefined || now - burg.uprisingSince < DEFECTION_RULES.months) return false;
    return !(
      burg.lastConcessionMonth !== undefined && now - burg.lastConcessionMonth < DEFECTION_RULES.concessionMemory
    );
  });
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

  for (const group of departingGroups(ready, burgs)) {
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
      burg.independentGovernance = autonomousGovernance(burg, fromStateId, leagueId !== undefined);
      if (leagueId !== undefined) burg.independentGovernance.leagueId = leagueId;
      const cells = leave(burg, 0, hinterland);
      settle(burg, fromStateId, 0, cells, now);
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
