/**
 * Saltpeter from abroad (docs/plan/technology-path-japan.md §4.4): Japan had little of its own while its guns were new
 * and bought it in its ports, for sulfur and metals. Goods pay for goods at their base values, as in the staple barter
 * (byproductExport.ts): no coin moves.
 */
import { getGoods, getMarkets, getSimulationYear, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { GUNPOWDER_SALTPETER_PER_BARREL } from "./gunpowderRecipe";
import type { Market } from "./marketTypes";
import { MilitaryResources } from "./militaryResources";
import { postStock } from "./stockMoves";

/** Months over which a State's missing powder is bought for, and the months of that kept in stock. */
const RESTOCK_MONTHS = 12;
const STOCK_MONTHS = 2;
/** Share of a port market's stock of an export good a month's ships may take. */
const EXPORT_STOCK_SHARE = 0.2;

/** The saltpeter each market's States lack a month to fill their powder magazines within the year. */
function getMonthlyNeeds(): Map<number, number> {
  const needs = new Map<number, number>();
  for (const state of getWorldContext().pack.states ?? []) {
    if (!state?.i || state.removed) continue;
    const gap = MilitaryResources.getConsumableStockpileGap(state.i, "gunpowder");
    const marketId = gap > 0 ? MilitaryResources.getSupplyMarketId(state.i) : null;
    if (!marketId) continue;
    needs.set(marketId, (needs.get(marketId) ?? 0) + (gap * GUNPOWDER_SALTPETER_PER_BARREL) / RESTOCK_MONTHS);
  }
  return needs;
}

/** The port market that buys for each market: itself with a port, else the nearest one. */
function findPortMarket(market: Market, ports: readonly Market[]): Market | undefined {
  if (ports.includes(market)) return market;
  const { burgs } = getWorldContext().pack;
  const home = burgs[market.centerBurgId];
  const distance = (port: Market) => {
    const center = burgs[port.centerBurgId];
    return Math.hypot((center?.x ?? 0) - (home?.x ?? 0), (center?.y ?? 0) - (home?.y ?? 0));
  };
  return ports.reduce<Market | undefined>(
    (best, port) => (!best || distance(port) < distance(best) ? port : best),
    undefined
  );
}

/** One month's purchases; returns the units bought. */
export function settleSaltpeterImport(): number {
  const trade = ECONOMY_REGION_DATA[getEconomyRegionProfile()].saltpeterImport;
  if (!trade || getSimulationYear() < trade.from) return 0;
  const goods = getGoods();
  const saltpeter = goods.find(good => good.name === "Saltpeter" && isGoodEnabled(good));
  if (!saltpeter || !(saltpeter.value > 0)) return 0;
  const needs = getMonthlyNeeds();
  if (!needs.size) return 0;
  const portIds = new Set(
    (getWorldContext().pack.burgs ?? []).flatMap(burg =>
      burg?.i && !burg.removed && burg.port && burg.market ? [burg.market] : []
    )
  );
  const markets = getMarkets().filter(Boolean);
  const ports = markets.filter(market => portIds.has(market.i));
  const payments = trade.paidWith.flatMap(name => goods.find(good => good.name === name && isGoodEnabled(good)) ?? []);
  let bought = 0;
  for (const market of markets) {
    const need = needs.get(market.i);
    const port = need ? findPortMarket(market, ports) : undefined;
    if (!need || !port) continue;
    const row = port.goods[saltpeter.i] ?? { stock: 0, price: saltpeter.value };
    let owed = Math.max(0, need * STOCK_MONTHS - Math.max(0, row.stock)) * saltpeter.value;
    let paid = 0;
    for (const good of payments) {
      const offer = port.goods[good.i];
      if (!offer || !(owed > 1e-6) || !(good.value > 0)) continue;
      const units = rn(Math.min(Math.max(0, offer.stock) * EXPORT_STOCK_SHARE, owed / good.value), 4);
      if (!(units > 0)) continue;
      postStock(offer, good.i, -units, "export.byproduct", 4);
      recordGoodFlow({ direction: "sink", category: "stapleExport", goodId: good.i, units, marketId: port.i });
      owed -= units * good.value;
      paid += units * good.value;
    }
    const units = rn(paid / saltpeter.value, 4);
    if (!(units > 0)) continue;
    postStock(row, saltpeter.i, units, "export.returnGoods", 4);
    port.goods[saltpeter.i] = row;
    recordGoodFlow({ direction: "source", category: "stapleImport", goodId: saltpeter.i, units, marketId: port.i });
    bought += units;
  }
  return rn(bought, 4);
}
