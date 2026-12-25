import { asNumber, asStockArray, clamp01, isRecord } from "../sliceReaders";
import { readCombatDeathsByState } from "./sanitationSignals";
import type { SignalMap, SignalPack } from "./signalTypes";

const ACCESS_GOODS = [
  "Soap",
  "Castile Soap",
  "Glass",
  "Pumice",
  "Sulfur",
  "Saltpeter",
  "Phosphate Rock",
  "Steel",
  "Copper Wire",
  "Light Alloy Parts",
  "Cinnabar",
  "Crude Oil",
  "Kerosene",
  "Natural Gas",
  "LNG"
] as const;

type AccessGood = (typeof ACCESS_GOODS)[number];

/** Which materials a state's markets hold, and the demands that follow from what they lack. */
export function applyMarketAccessSignals(map: SignalMap, pack: SignalPack, economy: Record<string, unknown>): void {
  // One pass over markets per good (not per state) — see buildMarketOwnerStates()/stateMarketStockByGood().
  const marketOwners = buildMarketOwnerStates(economy, pack);
  const stocks = new Map(
    ACCESS_GOODS.map(name => [name, stateMarketStockByGood(economy, marketOwners, goodIdByName(economy, name))])
  );
  const stockOf = (name: AccessGood, stateId: number): number => stocks.get(name)?.get(stateId) ?? 0;
  const combatByState = readCombatDeathsByState();

  for (const [stateId, signals] of map) {
    const urbanPop = Math.max(signals.urbanPopulation, 1);
    signals.battleWoundPressure = clamp01((combatByState.get(stateId) ?? 0) / Math.max(urbanPop * 0.02, 1));

    // The hard soap of oil and soda washes as the soft soap does (docs/plan/castile-soap.md).
    const soapStock = stockOf("Soap", stateId) + stockOf("Castile Soap", stateId);
    const glassStock = stockOf("Glass", stateId);
    const soapShort = clamp01(1 - soapStock / Math.max(urbanPop * 0.02, 1));
    const glassShort = clamp01(1 - glassStock / Math.max(urbanPop * 0.02, 1));
    signals.soapGlassPressure = clamp01(0.5 * soapShort + 0.5 * glassShort);

    const sulfurStock = stockOf("Sulfur", stateId);
    const marketCoverage = clamp01(sulfurStock / 2);
    const militaryCoverage = signals.gunpowderDemand > 0 ? 1 - signals.gunpowderSulfurPressure : 0;
    signals.sulfurAccess = Math.max(militaryCoverage, marketCoverage);
    signals.saltpeterAccess = clamp01(stockOf("Saltpeter", stateId) / 2);

    // docs/plan/phosphate-fertilizer-vertical-slice.md §3.6 — same market-stock-coverage shape
    // as sulfurAccess, no military-demand analog (Phosphate Rock has no war use).
    signals.phosphateRockAccess = clamp01(stockOf("Phosphate Rock", stateId) / 2);

    // docs/plan/modern-steelmaking-and-high-pressure-apparatus.md §3.3 — same market-stock-
    // coverage shape as sulfurAccess/phosphateRockAccess, no military-demand analog.
    signals.steelAccess = clamp01(stockOf("Steel", stateId) / 2);

    // docs/plan/electric-power-and-telegraph.md §3.3 — same market-stock-coverage shape as
    // sulfurAccess/steelAccess/phosphateRockAccess.
    signals.copperWireAccess = clamp01(stockOf("Copper Wire", stateId) / 2);
    signals.lightAlloyAccess = clamp01(stockOf("Light Alloy Parts", stateId) / 2);

    // docs/plan/cinnabar-mercury-vertical-slice.md §3.4 — same market-stock-coverage shape as
    // sulfurAccess/steelAccess/phosphateRockAccess/copperWireAccess.
    signals.cinnabarAccess = clamp01(stockOf("Cinnabar", stateId) / 2);

    // docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.4 — same market-stock-
    // coverage shape as cinnabarAccess. Crude Oil carries no requiredTechnology of its own (§1
    // non-goal 6), so this signal cannot be circular with the node that gates on it.
    signals.petroleumAccess = clamp01(stockOf("Crude Oil", stateId) / 2);
    // Same shape, reading Kerosene instead — the demand-pull for internalCombustionEngine.
    signals.refinedFuelAccess = clamp01(stockOf("Kerosene", stateId) / 2);

    // docs/plan/natural-gas-lng-power-generation.md §3.4 — same market-stock-coverage shape as
    // petroleumAccess/refinedFuelAccess.
    signals.naturalGasAccess = clamp01(stockOf("Natural Gas", stateId) / 2);
    signals.lngAccess = clamp01(stockOf("LNG", stateId) / 2);

    signals.pumiceCoverage = clamp01(stockOf("Pumice", stateId) / 1);
    signals.labVesselQuality = clamp01(signals.glassware * (0.7 + 0.3 * signals.pumiceCoverage));
    signals.medicineDemandPressure = clamp01(
      0.4 * signals.urbanSanitationPressure +
        0.3 * signals.epidemicPressure +
        0.2 * signals.battleWoundPressure +
        0.1 * signals.soapGlassPressure
    );
  }
}

function goodIdByName(economy: Record<string, unknown>, name: string): number | null {
  for (const good of asStockArray(economy.goods)) {
    if (String(good.name ?? "") === name) {
      const id = asNumber(good.i, -1);
      return id >= 0 ? id : null;
    }
  }
  return null;
}

/**
 * Market -> owning state(s), built once per buildStateSignals() call instead of re-derived per
 * (state, good) pair. A market can serve more than one state via a split-border catchment (a live
 * burg outside the center burg's state still pointing burg.market at it) — same ownership rule as
 * before, just computed in a single O(markets + burgs) pass rather than O(states * markets * burgs).
 */
function buildMarketOwnerStates(economy: Record<string, unknown>, pack: SignalPack): Map<number, Set<number>> {
  const owners = new Map<number, Set<number>>();
  const addOwner = (marketId: number, stateId: number | undefined) => {
    if (!stateId) return;
    const existing = owners.get(marketId);
    if (existing) existing.add(stateId);
    else owners.set(marketId, new Set([stateId]));
  };

  for (const market of asStockArray(economy.markets)) {
    const center = pack.burgs?.[asNumber(market.centerBurgId)];
    if (center && typeof center === "object" && !center.removed) addOwner(asNumber(market.i), center.state);
  }
  for (const burg of pack.burgs ?? []) {
    if (!burg || typeof burg !== "object" || !burg.i || burg.removed || !burg.market) continue;
    addOwner(burg.market, burg.state);
  }
  return owners;
}

/** Per-state stock totals for one good, computed in a single pass over markets. */
function stateMarketStockByGood(
  economy: Record<string, unknown>,
  owners: Map<number, Set<number>>,
  goodId: number | null
): Map<number, number> {
  const byState = new Map<number, number>();
  if (goodId === null) return byState;
  for (const market of asStockArray(economy.markets)) {
    const ownerStates = owners.get(asNumber(market.i));
    if (!ownerStates || ownerStates.size === 0) continue;
    const goods = isRecord(market.goods) ? market.goods : {};
    const row = goods[String(goodId)] ?? goods[goodId as unknown as string];
    const stock = asNumber(isRecord(row) ? row.stock : row);
    if (stock === 0) continue;
    for (const stateId of ownerStates) {
      byState.set(stateId, (byState.get(stateId) ?? 0) + stock);
    }
  }
  return byState;
}
