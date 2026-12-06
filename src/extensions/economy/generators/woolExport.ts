/**
 * Raw wool sold off the map from the port markets (docs/plan/wool-closed-market.md §2.2, §6): the Flemish
 * and Italian buyers of c.1300 took the clip at the ports. The port markets sell their wool beyond their keep
 * for the return goods (byproductExport.ts settleWoolBarter), not for coin. This module holds the ports, the
 * export price and the keep the inland markets hold back at the ports.
 */

import { getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getMarketPriceLevel } from "./currencySufficiency";
import type { Good } from "./goodsGeneratorTypes";
import type { Market } from "./marketTypes";

export const EXPORTED_WOOL = "Wool";

/** True when wool export uses return-goods barter (pure barter or barterAndCoin). */
export function isWoolBarterEnabled(): boolean {
  const mode = getMarketSettings().woolExport;
  return mode === "barter" || mode === "barterAndCoin";
}

/** True when wool export settles surplus in coin/silver (excess in barterAndCoin, or all surplus in coin). */
export function isWoolCoinSettlementEnabled(): boolean {
  const mode = getMarketSettings().woolExport;
  return mode === "barterAndCoin" || mode === "coin";
}

/** Markets with a port town; empty when wool export is off. */
export function getWoolExportPortIds(): Set<number> {
  const ids = new Set<number>();
  const mode = getMarketSettings().woolExport;
  if (mode !== "barter" && mode !== "barterAndCoin" && mode !== "coin") return ids;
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
export function getInlandWoolKeep(wool: Good, ports: Set<number>): Map<number, number> {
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
