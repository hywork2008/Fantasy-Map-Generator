/**
 * The sheep of a closed market, one whose wool cannot reach a port shipping it off the map, by its own port or the
 * trade's routes (docs/plan/labor-per-good.md §10.20, §10.23):
 * it counts no foreign demand, so at world birth its herd factor is set to shear what its people's clothes and
 * blankets need, times a margin for the town weavers and the neighbouring markets, before the herds are placed.
 * Its yearly factor then follows the wool price as every market's does, down to its own floor.
 */

import { getMarketCellColumn } from "@/extensions/economy/context/cellTables";
import { getMarkets } from "@/extensions/economy/context/trade";
import { getOrCreateFaunaStockTable, getWorldContext } from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getLivestockHerdTargets } from "./husbandry";
import { getLivestockProgressAdultFleeceKg } from "./livestockBodyPolicy";
import { getMarketBlanketDemandProfile, getMarketTextileDemandProfile } from "./textileDemand";
import { getLinenWardrobeShare } from "./textileHouseholdPolicy";
import { CLOTH_LOTS_PER_GARMENT, WOOL_CLOTH_LOTS_PER_BLANKET_LOT, WOOL_LOTS_PER_CLOTH } from "./textileRecipeContracts";
import {
  getWoolHerdFactorFloor,
  getWoolOpenMarketIds,
  isClosedWoolMarket,
  WOOL_HERD_FACTOR_MAX
} from "./woolHerdBalance";
import { getSheepAnnualWoolKg, WOOL_KG_PER_MARKET_LOT } from "./woolProductionPolicy";

/** Lambs' and breeding ewes' shares of a settled flock (worldBirthHerds.ts SETTLED_COHORT_SPLIT; old sheep shear as adults). */
const SETTLED_YOUNG_SHARE = 0.36;

/** Raw wool (kg) a year the market's people's wool clothes and blankets take, as their homes spin it. */
export function getMarketWoolNeedKgYear(marketId: number): number {
  const wardrobes = getMarketTextileDemandProfile(marketId).annualDemand * (1 - getLinenWardrobeShare());
  const blankets = getMarketBlanketDemandProfile(marketId).annualDemand;
  const lots =
    wardrobes * WOOL_LOTS_PER_CLOTH * CLOTH_LOTS_PER_GARMENT +
    blankets * WOOL_LOTS_PER_CLOTH * WOOL_CLOTH_LOTS_PER_BLANKET_LOT;
  return Math.max(0, lots) * WOOL_KG_PER_MARKET_LOT;
}

/** Puts every closed market's herd factor at 1, for the first settling of the birth herds. Returns the markets. */
export function openClosedMarketBirthHerdFactors(): number {
  if (getMarketSettings().woolHerdBalance === "fixed") return 0;
  const openIds = getWoolOpenMarketIds();
  let count = 0;
  for (const market of getMarkets()) {
    if (!market || !isClosedWoolMarket(market, openIds)) continue;
    market.woolHerdFactor = 1;
    count++;
  }
  return count;
}

/** Heads at factor `f` where each cell keeps at most the flock its pasture carried at factor 1. */
function headsAtFactor(cells: readonly { target: number; placed: number }[], factor: number): number {
  return cells.reduce((sum, cell) => sum + Math.min(cell.target * factor, cell.placed), 0);
}

/**
 * Sizes each closed market's herd factor on the birth herds settled at factor 1 (openClosedMarketBirthHerdFactors):
 * the factor at which the cells' sheep, each at most what its pasture carried, shear its people's wool need times
 * `closedWoolHerdMargin`; never above 1 (more sheep than the pasture carried would not be placed), never below the
 * market's floor. Returns the markets whose factor fell below 1, so the herds are settled again.
 */
export function settleClosedMarketBirthHerdFactors(): number {
  if (getMarketSettings().woolHerdBalance === "fixed") return 0;
  const openIds = getWoolOpenMarketIds();
  const closed = getMarkets().filter(market => market && isClosedWoolMarket(market, openIds));
  if (!closed.length) return 0;
  const world = getWorldContext();
  const cells = world.pack.cells;
  const column = getMarketCellColumn();
  const stock = getOrCreateFaunaStockTable() ?? {};
  const byMarket = new Map<number, { cells: { target: number; placed: number }[]; heads: number; kg: number }>();
  const closedIds = new Set(closed.map(market => market.i));
  for (const cellId of cells.i) {
    const marketId = column[cellId];
    if (!closedIds.has(marketId)) continue;
    const target = getLivestockHerdTargets(world, cellId).Sheep ?? 0;
    const cohorts = stock[`${cellId}:Sheep`];
    const placed = cohorts ? cohorts.young + cohorts.breeding + cohorts.old : 0;
    if (!(target > 0) || !(placed > 0)) continue;
    const fleece = getSheepAnnualWoolKg(
      world.options?.historicalPeriod,
      getLivestockProgressAdultFleeceKg(cells.state?.[cellId] ?? 0, marketId)
    );
    const entry = byMarket.get(marketId) ?? { cells: [], heads: 0, kg: 0 };
    entry.cells.push({ target, placed });
    entry.heads += placed;
    entry.kg += placed * (fleece.young * SETTLED_YOUNG_SHARE + fleece.breeding * (1 - SETTLED_YOUNG_SHARE));
    byMarket.set(marketId, entry);
  }
  const margin = getMarketSettings().closedWoolHerdMargin;
  let lowered = 0;
  for (const market of closed) {
    const entry = byMarket.get(market.i);
    if (!entry || !(entry.kg > 0)) continue;
    const wantedHeads = (getMarketWoolNeedKgYear(market.i) * margin) / (entry.kg / entry.heads);
    if (!(wantedHeads < entry.heads)) continue;
    // headsAtFactor rises with the factor: halve the bracket to the factor that keeps the wanted heads.
    let low = 0;
    let high = 1;
    for (let step = 0; step < 40; step++) {
      const mid = (low + high) / 2;
      if (headsAtFactor(entry.cells, mid) < wantedHeads) low = mid;
      else high = mid;
    }
    market.woolHerdFactor = Math.max(getWoolHerdFactorFloor(market, openIds), Math.min(WOOL_HERD_FACTOR_MAX, high));
    lowered++;
  }
  return lowered;
}
