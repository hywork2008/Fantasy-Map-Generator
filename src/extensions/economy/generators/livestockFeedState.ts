import Alea from "alea";
import { getCadencePhase } from "@/extensions/economy/context/cadencePhases";
import { getMarketCellColumn } from "@/extensions/economy/context/cellTables";
import { registerContextFallbackReset } from "@/extensions/economy/context/economyApi";
import {
  getOrCreateLivestockFeedTable,
  getSettlementMonth,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import type { FaunaCohorts } from "./faunaPopulationTypes";
import { getAnnualFeedDmKgPerHead, getPastureGrowth } from "./livestockFeedPolicy";

let activeFeedPeriod: number | undefined;
// Heads of each herd before the annual renewal, for the December feed settled after it.
let preRenewalHerds: { period: number; heads: Map<string, number> } | null = null;
registerContextFallbackReset(() => {
  activeFeedPeriod = undefined;
  preRenewalHerds = null;
});

/**
 * The annual renewal runs on 1 January before the settlement of December, so December's herd is the
 * one before it: the calves and lambs it adds are January's (docs/analytics/settlement-t5-20261204.md).
 * Kept for that day only; it is not saved.
 */
export function recordPreRenewalHerds(table: Readonly<Record<string, FaunaCohorts>>): void {
  const heads = new Map<string, number>();
  for (const [key, herd] of Object.entries(table))
    heads.set(key, Math.max(0, herd.young) + Math.max(0, herd.breeding) + Math.max(0, herd.old));
  preRenewalHerds = { period: getSimulationYear() * 12 - 1, heads };
}

/** Heads of the herd `key` (`cellId:species`) that eat in the feed period being settled. */
export function getFedHerdHeads(key: string, herd: Readonly<FaunaCohorts> | undefined): number {
  if (preRenewalHerds?.period === livestockFeedPeriod()) return preRenewalHerds.heads.get(key) ?? 0;
  return herd ? Math.max(0, herd.young) + Math.max(0, herd.breeding) + Math.max(0, herd.old) : 0;
}

/** Tests settle a given feed period with this; the simulation uses the month's own (scheduleLivestockFeedPeriods). */
export function withLivestockFeedPeriod<T>(period: number | undefined, run: () => T): T {
  const previous = activeFeedPeriod;
  activeFeedPeriod = period ?? previous;
  try {
    return run();
  } finally {
    activeFeedPeriod = previous;
  }
}

/**
 * The calendar month (year * 12 + month - 1) whose feed is being settled; outside a settlement the current one. Grass,
 * hay and feed are settled once per calendar month: the Preparing economy pass settles the start month's, so that
 * month's own settlement finds them done.
 */
export function livestockFeedPeriod(): number {
  const settled = activeFeedPeriod === undefined ? getSettlementMonth() : null;
  return settled ? settled.year * 12 + settled.month - 1 : livestockDispatchPeriod();
}

/** The month (1-12) of livestockFeedPeriod(). */
export function livestockFeedMonth(): number {
  return (((livestockFeedPeriod() % 12) + 12) % 12) + 1;
}

/**
 * The running number of the month's livestock sales. It moves on within the settlement (scheduleLivestockFeedPeriods),
 * so the Preparing economy pass and the start month's settlement both sell, as the rest of production does.
 */
export function livestockDispatchPeriod(): number {
  const next = getCadencePhase("livestockFeedNextPeriod");
  return activeFeedPeriod ?? (next > 0 ? next - 1 : getSimulationYear() * 12 + getSimulationMonth() - 1);
}

/**
 * Monthly settlements left before the annual herd renewal, this one included. The renewal runs on 1 January before
 * the settlement of December does, so that settlement is the first of the new year's twelve.
 */
export function settlementsToHerdRenewal(): number {
  return 12 - (((livestockDispatchPeriod() % 12) + 12) % 12);
}

/**
 * The last twelve settled months (settleLivestockFeed keeps no more). The current month is not fed until it ends, so
 * the window reaches one month further back than a year.
 */
function recentFeedSamples(cellId: number) {
  const period = livestockFeedPeriod();
  return (getOrCreateLivestockFeedTable()?.[cellId]?.samples ?? []).filter(
    sample => sample.period <= period && sample.period >= period - 12
  );
}

/** Before the first real settlement, missing history is neutral rather than fabricated fodder. */
export function getLivestockFeedCoverage(cellId: number): number {
  const row = getOrCreateLivestockFeedTable()?.[cellId];
  const age = row?.feedPeriod === undefined ? Infinity : livestockFeedPeriod() - row.feedPeriod;
  return age >= 0 && age <= 1 ? (row?.coverage ?? 1) : 1;
}

/** Annual potential forage plus actual net purchases and consumed residue equivalents; local hay is not added twice. */
export function getAnnualLivestockFeedFactor(
  cellId: number,
  pastureHa: number,
  targets: readonly { goodName: string; capacityHeads: number }[],
  arableWinterFodderKg = 0
): number {
  const world = getWorldContext();
  const stateId = world.pack.cells.state?.[cellId] ?? 0;
  const marketId = getMarketCellColumn()[cellId];
  const feedBySpecies = getAnnualFeedDmKgPerHead(stateId, marketId);
  const required = targets.reduce((sum, row) => sum + row.capacityHeads * (feedBySpecies[row.goodName] ?? 0), 0);
  if (!(required > 0)) return 1;
  const netExternal = recentFeedSamples(cellId).reduce(
    (sum, sample) =>
      sum +
      sample.purchasedKg +
      (sample.cropResidueFeedKg ?? 0) -
      sample.soldKg -
      sample.harvestLossKg -
      (sample.storageLossKg ?? 0),
    0
  );
  const available =
    pastureHa * getPastureGrowth(world, cellId).annualKgPerHa + Math.max(0, arableWinterFodderKg) + netExternal;
  return Math.max(0, Math.min(1, available / required));
}

/**
 * Animals the cell actually fed over the last twelve settled months, in heads of its current herd:
 * current heads x fed/required. Null until most of a year is recorded or when the year was fully fed.
 * The annual herd update can run before the last month's feed settles, so ten months suffice.
 * Grass that stood uncut for want of hands in haymaking does not feed animals in winter (E1 §7.45).
 */
export function getRecentlyFedHerdShare(cellId: number): number | null {
  const samples = recentFeedSamples(cellId);
  if (samples.length < 10) return null;
  const required = samples.reduce((sum, sample) => sum + sample.requiredKg, 0);
  if (!(required > 0)) return null;
  // Grain only tides the herd over: where keepers answer the shortfall with the herd, it is not counted as fed.
  const grainUncounted = getFeedShortfallResponse(cellId) === "herd";
  const share =
    samples.reduce((sum, sample) => sum + sample.fedKg - (grainUncounted ? (sample.grainFeedKg ?? 0) : 0), 0) /
    required;
  return share < 1 ? Math.max(0, share) : null;
}

/**
 * How a cell answers a year short of feed (docs/plan/livestock-feed-shortfall.md §7): when the last twelve settled
 * months needed grain or went unfed beyond 1% of need, next year's keepers either make hay on rest days as work
 * of necessity ("work") or winter fewer animals, not counting the grain as feed ("herd"). `random` draws one per
 * cell and year from the world seed, `feedShortfallWorkShare` of them "work". Null when the year was fed.
 */
export function getFeedShortfallResponse(cellId: number): "work" | "herd" | null {
  const { feedShortfallResponse, feedShortfallWorkShare } = getMarketSettings();
  if (feedShortfallResponse === "legacy") return null;
  const samples = recentFeedSamples(cellId);
  const required = samples.reduce((sum, sample) => sum + sample.requiredKg, 0);
  if (samples.length < 10 || !(required > 0)) return null;
  const short = samples.reduce(
    (sum, sample) => sum + Math.max(0, sample.requiredKg - sample.fedKg + (sample.grainFeedKg ?? 0)),
    0
  );
  if (!(short > 0.01 * required)) return null;
  if (feedShortfallResponse !== "random") return feedShortfallResponse;
  const draw = Alea(
    `feed-shortfall:${getWorldContext().seed ?? ""}:${cellId}:${getSettlementMonth()?.year ?? getSimulationYear()}`
  )();
  return draw < feedShortfallWorkShare ? "work" : "herd";
}

/**
 * Share of full carcass weight the stock of each market gives at slaughter (docs/plan/livestock-lean-condition.md):
 * 1 less `leanMaxCarcassLoss` times the body reserve spent, averaged over the market's cells by this month's feed
 * need. Markets with no lean stock are absent (full carcasses).
 */
export function getMarketLeanCarcassFactors(): Map<number, number> {
  const factors = new Map<number, number>();
  const { leanCondition, leanReserveMonths, leanMaxCarcassLoss } = getMarketSettings();
  if (leanCondition === "off") return factors;
  const table = getOrCreateLivestockFeedTable();
  if (!table) return factors;
  const marketCells = getMarketCellColumn();
  const sums = new Map<number, { need: number; lost: number }>();
  for (const [key, row] of Object.entries(table)) {
    if (!row || !(row.requiredKg > 0)) continue;
    const market = marketCells[Number(key)] ?? 0;
    const sum = sums.get(market) ?? { need: 0, lost: 0 };
    sum.need += row.requiredKg;
    sum.lost += Math.min(row.requiredKg, (row.leanDeficitKg ?? 0) / leanReserveMonths);
    sums.set(market, sum);
  }
  for (const [market, sum] of sums)
    if (sum.lost > 0) factors.set(market, 1 - (leanMaxCarcassLoss * sum.lost) / sum.need);
  return factors;
}

/**
 * Share of full milk lean stock give (docs/plan/livestock-lean-condition.md §8): 1 less `leanMilkLoss` times the body
 * reserve spent, until the herd is refed.
 */
export function getLeanMilkFactor(cellId: number): number {
  const { leanCondition, leanReserveMonths, leanMilkLoss } = getMarketSettings();
  if (leanCondition === "off" || !(leanMilkLoss > 0)) return 1;
  const row = getOrCreateLivestockFeedTable()?.[cellId];
  const need = row?.leanNeedKg ?? 0;
  if (!row || !(need > 0) || !((row.leanDeficitKg ?? 0) > 0)) return 1;
  return 1 - leanMilkLoss * Math.min(1, (row.leanDeficitKg ?? 0) / (leanReserveMonths * need));
}
