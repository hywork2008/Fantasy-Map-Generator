/**
 * Raw wool sold off the map from the port markets for silver (docs/plan/wool-export.md): the Flemish
 * and Italian buyers of c.1300 took the clip at the ports and paid largely in coin and bullion. Each
 * month they buy a port market's wool beyond `ruralGoodsStockMonths` of its demand and its share of the
 * inland markets' keep (`woolExportDomesticMonths`) at the export price,
 * and the price there never falls below it, so the port buys all its farms' wool and the inland markets'
 * surplus is carried to it by the ordinary trade.
 */
import { getMarketSettings } from "../../../simulation/marketSettings";
import { rn } from "../../hostUtils";
import { getGoods, getMarkets, getWorldContext } from "../economyContext";
import { getMarketPriceLevel } from "./currencySufficiency";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Good } from "./goodsGeneratorTypes";
import type { Market } from "./marketTypes";

export const EXPORTED_WOOL = "Wool";

/** Markets with a port town; empty when wool export is off. */
export function getWoolExportPortIds(): Set<number> {
  const ids = new Set<number>();
  if (getMarketSettings().woolExport !== "staple") return ids;
  for (const burg of getWorldContext().pack.burgs ?? []) {
    if (burg?.i && !burg.removed && burg.port && burg.market) ids.add(burg.market);
  }
  return ids;
}

/** The price the foreign buyers pay at a port market for a lot of wool. */
export function getWoolExportPrice(market: Market, wool: Good): number {
  return wool.value * getMarketPriceLevel(market) * getMarketSettings().woolExportPriceShare;
}

/**
 * The wool the inland markets still lack for `woolExportDomesticMonths` of their use, held back at the
 * ports in proportion to their stock (docs/plan/wool-domestic-trade.md). Without it the ports shipped
 * every month's wool above their own use, after the inland markets had bought only the month or two
 * the trade takes at once.
 */
function getInlandWoolKeep(wool: Good, ports: Set<number>): Map<number, number> {
  const keep = new Map<number, number>();
  const months = getMarketSettings().woolExportDomesticMonths;
  if (!(months > 0)) return keep;
  let inlandShort = 0;
  let portStock = 0;
  for (const market of getMarkets()) {
    const row = market?.goods[wool.i];
    if (!row) continue;
    if (ports.has(market.i)) portStock += Math.max(0, row.stock);
    else inlandShort += Math.max(0, (market.rawGoodDemand?.[wool.i] ?? 0) * months - Math.max(0, row.stock));
  }
  if (!(inlandShort > 0) || !(portStock > 0)) return keep;
  for (const market of getMarkets()) {
    const row = market?.goods[wool.i];
    if (row && ports.has(market.i)) keep.set(market.i, (inlandShort * Math.max(0, row.stock)) / portStock);
  }
  return keep;
}

/** Ships the ports' wool beyond their keep and pays its price into their treasuries. Returns the money paid. */
export function settleWoolExport(): number {
  const wool = getGoods().find(good => good.name === EXPORTED_WOOL);
  if (!wool || !isGoodEnabled(wool)) return 0;
  const ports = getWoolExportPortIds();
  if (!ports.size) return 0;
  const months = getMarketSettings().ruralGoodsStockMonths;
  const inlandKeep = getInlandWoolKeep(wool, ports);
  let total = 0;
  for (const market of getMarkets()) {
    if (!market || !ports.has(market.i) || !market.marketTreasury) continue;
    const row = market.goods[wool.i];
    const demand = market.rawGoodDemand?.[wool.i];
    if (!row || demand === undefined) continue;
    const units = rn(Math.max(0, row.stock - demand * months - (inlandKeep.get(market.i) ?? 0)), 4);
    const price = getWoolExportPrice(market, wool);
    if (!(units > 0) || !(price > 0)) continue;
    row.stock = rn(row.stock - units, 4);
    recordGoodFlow({ direction: "sink", category: "stapleExport", goodId: wool.i, units, marketId: market.i });
    const paid = rn(units * price, 2);
    market.marketTreasury.balance = rn(market.marketTreasury.balance + paid, 2);
    total += paid;
  }
  return rn(total, 2);
}
