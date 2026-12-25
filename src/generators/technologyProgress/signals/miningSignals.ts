import { asNumber, asStockArray, burgStateId } from "../sliceReaders";
import type { SignalMap } from "./signalTypes";

/** Mines by depth and commodity, and how much drainage they lack. */
export function applyMineSignals(map: SignalMap, economy: Record<string, unknown>): void {
  const depositsById = new Map<number, Record<string, unknown>>();
  for (const deposit of asStockArray(economy.mineralDeposits)) {
    depositsById.set(asNumber(deposit.i), deposit);
  }
  type MineAgg = { active: number; deep: number; coal: number; deficit: number };
  const mineAgg = new Map<number, MineAgg>();
  for (const mine of asStockArray(economy.mineOperations)) {
    const stateId = asNumber(mine.stateId) || burgStateId(asNumber(mine.burgId));
    const signals = map.get(stateId);
    if (!signals || mine.active === false) continue;
    signals.mineCount += 1;

    const agg = mineAgg.get(stateId) ?? { active: 0, deep: 0, coal: 0, deficit: 0 };
    agg.active += 1;
    const deposit = depositsById.get(asNumber(mine.depositId));
    const depth = String(deposit?.depth ?? "");
    if (depth === "deep") agg.deep += 1;
    const commodities = Array.isArray(deposit?.commodities) ? deposit.commodities : [];
    const primary = String(deposit?.primaryCommodity ?? "");
    if (primary === "coal" || commodities.includes("coal")) agg.coal += 1;
    const drainageNeed = depth === "deep" ? 1 : depth === "shallow" ? 0.55 : 0.2;
    agg.deficit += Math.max(0, drainageNeed - asNumber(mine.drainage));
    mineAgg.set(stateId, agg);
  }
  for (const [stateId, agg] of mineAgg) {
    const signals = map.get(stateId);
    if (!signals || agg.active <= 0) continue;
    signals.deepMineCount = agg.deep;
    signals.coalMineCount = agg.coal;
    signals.mineDrainagePressure = Math.max(
      0,
      Math.min(1, 0.45 * (agg.deficit / agg.active) + 0.3 * (agg.deep / agg.active) + 0.25 * Math.min(1, agg.coal))
    );
  }
}

/** Years of steam pump trials, and pumps installed at mines. */
export function applySteamPumpSignals(map: SignalMap, economy: Record<string, unknown>): void {
  const trialYearsByState = new Map<number, number>();
  for (const trial of asStockArray(economy.steamPumpTrials)) {
    const stateId = asNumber(trial.stateId);
    trialYearsByState.set(stateId, Math.max(trialYearsByState.get(stateId) ?? 0, asNumber(trial.documentedRuns)));
  }
  for (const [stateId, years] of trialYearsByState) {
    const signals = map.get(stateId);
    if (signals) signals.steamTrialYears = years;
  }
  for (const installation of asStockArray(economy.steamInstallations)) {
    const mineId = asNumber(installation.mineOperationId);
    const mine = asStockArray(economy.mineOperations).find(entry => asNumber(entry.i) === mineId);
    const stateId = asNumber(mine?.stateId) || burgStateId(asNumber(mine?.burgId));
    const signals = map.get(stateId);
    if (signals) signals.steamInstallations += 1;
  }
}

/** Smelter workers, in people. */
export function applySmelterSignals(map: SignalMap, economy: Record<string, unknown>, populationRate: number): void {
  for (const smelter of asStockArray(economy.smelterOperations)) {
    const stateId = asNumber(smelter.stateId) || burgStateId(asNumber(smelter.burgId));
    const signals = map.get(stateId);
    if (signals && smelter.active !== false) {
      // docs/plan/craft-demand-calibration.md PR 4: this is the one raw-headcount signal (not a
      // 0-1 stock) technologyDefinitions.ts's smelterWorkers gates read, so it is restated in
      // real people here — smelter.workers itself stays a population-point figure everywhere
      // else (SmelterOperation, basicEmployment.ts's reconcile, GuildKnowledgeModule's closed
      // inventory all keep the pre-PR-4 unit).
      signals.smelterWorkers += Math.max(0, asNumber(smelter.workers)) * populationRate;
    }
  }
}
