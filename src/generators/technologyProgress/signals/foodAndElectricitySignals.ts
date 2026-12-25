import { asNumber, asStockArray, clamp01, isRecord } from "../sliceReaders";
import type { SignalMap, SignalPack } from "./signalTypes";

/** Food and fertilizer the markets lack. */
export function applyFoodMarketSignals(map: SignalMap, pack: SignalPack, economy: Record<string, unknown>): void {
  let fertilizerCount = 0;
  // docs/plan/synthetic-ammonia-vertical-slice.md §3.5: gapSum accumulates the "fertilizer
  // coverage gap" (1 - Market.fertilizerStock) in the same single pass as foodFertilizerPressure,
  // without a second loop or new cultivatedArea plumbing.
  const fertilizerByState = new Map<number, { sum: number; n: number; gapSum: number }>();
  for (const market of asStockArray(economy.markets)) {
    const ledger = isRecord(market.foodLedger) ? market.foodLedger : null;
    if (!ledger) continue;
    const stateId = (() => {
      const center = pack.burgs?.[asNumber(market.centerBurgId)];
      return center && typeof center === "object" ? (center.state ?? 0) : 0;
    })();
    if (!stateId) continue;
    const need = Math.max(0, asNumber(ledger.urbanNeed));
    const gap = Math.max(0, asNumber(ledger.importNeed) - asNumber(ledger.satisfiedImport));
    const ratio = need > 0 ? gap / need : 0;
    const entry = fertilizerByState.get(stateId) ?? { sum: 0, n: 0, gapSum: 0 };
    entry.sum += ratio;
    entry.gapSum += 1 - clamp01(asNumber(market.fertilizerStock));
    entry.n += 1;
    fertilizerByState.set(stateId, entry);
    fertilizerCount += 1;
  }
  if (fertilizerCount > 0) {
    for (const [stateId, entry] of fertilizerByState) {
      const signals = map.get(stateId);
      if (!signals || entry.n <= 0) continue;
      signals.foodFertilizerPressure = clamp01(entry.sum / entry.n);
      signals.fertilizerCoverageGap = clamp01(entry.gapSum / entry.n);
      signals.lateChemistryDemandPressure = clamp01(
        0.4 * signals.gunpowderSulfurPressure + 0.3 * signals.soapGlassPressure + 0.3 * signals.foodFertilizerPressure
      );
    }
  }
}

/** How much electricity the markets of a state have. */
export function applyElectricitySignals(map: SignalMap, pack: SignalPack, economy: Record<string, unknown>): void {
  // docs/plan/electric-power-and-telegraph.md §3.3: state average of Market.electricityStock,
  // limited to markets with population. Market has no population field of its own (unlike
  // cultivatedArea, which is keyed by cell via marketCellColumn) — populationByMarket is built
  // locally from pack.burgs the same way Markets.calculatePopulationByMarket() does internally.
  const populationByMarket = new Map<number, number>();
  for (const burg of pack.burgs ?? []) {
    if (!burg || typeof burg !== "object" || !burg.i || burg.removed || !burg.market) continue;
    const pop = Math.max(0, Number(burg.population) || 0);
    if (pop <= 0) continue;
    populationByMarket.set(burg.market, (populationByMarket.get(burg.market) ?? 0) + pop);
  }
  const electricityByState = new Map<number, { sum: number; n: number }>();
  for (const market of asStockArray(economy.markets)) {
    if (!((populationByMarket.get(asNumber(market.i)) ?? 0) > 0)) continue;
    const center = pack.burgs?.[asNumber(market.centerBurgId)];
    const stateId = center && typeof center === "object" ? (center.state ?? 0) : 0;
    if (!stateId) continue;
    const entry = electricityByState.get(stateId) ?? { sum: 0, n: 0 };
    entry.sum += clamp01(asNumber(market.electricityStock));
    entry.n += 1;
    electricityByState.set(stateId, entry);
  }
  for (const [stateId, entry] of electricityByState) {
    const signals = map.get(stateId);
    if (signals && entry.n > 0) signals.electricityCoverage = clamp01(entry.sum / entry.n);
  }
}
