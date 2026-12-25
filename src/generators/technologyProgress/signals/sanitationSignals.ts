import { simulationContext } from "@/context/simulationContext";
import { asNumber, asStockArray, clamp01, isRecord } from "../sliceReaders";
import type { SignalMap, SignalPack } from "./signalTypes";

/** How badly the towns of a state need sanitation, weighted by people. */
export function applySanitationSignals(map: SignalMap, pack: SignalPack, economy: Record<string, unknown>): void {
  const waterByBurg = new Map<number, Record<string, unknown>>();
  for (const water of asStockArray(economy.urbanWaterSystems)) {
    waterByBurg.set(asNumber(water.burgId), water);
  }

  const sanitationWeighted = new Map<number, { sum: number; pop: number }>();
  for (const burg of pack.burgs ?? []) {
    if (!burg || typeof burg !== "object" || !burg.i || burg.removed || !burg.state) continue;
    const signals = map.get(burg.state);
    if (!signals) continue;
    const pop = Math.max(0, Number(burg.population) || 0);
    const water = waterByBurg.get(burg.i);
    const term = water
      ? Math.max(1 - asNumber(burg.sanitation, 50) / 100, asNumber(water.healthPressure))
      : 1 - asNumber(burg.sanitation, 50) / 100;
    const entry = sanitationWeighted.get(burg.state) ?? { sum: 0, pop: 0 };
    entry.sum += term * pop;
    entry.pop += pop;
    sanitationWeighted.set(burg.state, entry);
  }
  for (const [stateId, entry] of sanitationWeighted) {
    const signals = map.get(stateId);
    if (signals && entry.pop > 0) signals.urbanSanitationPressure = clamp01(entry.sum / entry.pop);
  }
}

/** Combat deaths of each state in the kept history. */
export function readCombatDeathsByState(): Map<number, number> {
  const combatByState = new Map<number, number>();
  const loss = simulationContext.populationLoss;
  if (loss && typeof loss === "object" && Array.isArray(loss.history)) {
    for (const bucket of loss.history) {
      if (!isRecord(bucket) || !isRecord(bucket.byState)) continue;
      for (const [rawId, totals] of Object.entries(bucket.byState)) {
        const stateId = Number(rawId);
        combatByState.set(
          stateId,
          (combatByState.get(stateId) ?? 0) + asNumber(isRecord(totals) ? totals.combat : totals)
        );
      }
    }
  }
  return combatByState;
}
