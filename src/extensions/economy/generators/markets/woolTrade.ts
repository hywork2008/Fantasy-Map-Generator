import { getGoods, getMarkets } from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getWoolBarterPortRoom } from "../byproductExport";
import type { Good } from "../goods-generator";
import type { Market } from "../marketTypes";
import { getTradeCargo, isMarketTradePermitted } from "../merchantOrganizations";
import { getTransportCost, isGoodTradePermittedForShipment } from "../tradeOpportunityEstimator";
import { getWoolExportPortIds, getWoolExportPrice } from "../woolExport";
import type { MarketLookup, MarketNetwork } from "./marketNetwork";
import type { MarketTradeRoute } from "./tradeRouteCache";
import { getExpectedLoadingWaitDays } from "./tradeTerms";

/**
 * Rural goods the market buys from the farms and pays for when they come in. Live animals are paid
 * at slaughter, Wood and Peat when they heat a house, Grain and hay through the food ledger
 * (docs/plan/rural-goods-farmgate-payment.md §3.2).
 */
/**
 * Wool dealers buy in the sheep country for the families elsewhere who went without (wardrobe-fibre-mix.md
 * §8): the other markets' home wool shortfall, shared by last month's wool the farms could not sell.
 */
export function getWoolDealerRoom(markets: readonly Market[]): Map<number, number> {
  const room = new Map<number, number>();
  const wool = getGoods().find(good => good.name === "Wool");
  if (!wool) return room;
  let short = 0;
  let unsold = 0;
  for (const market of markets) {
    short += Math.max(0, market.ruralTextileProduction?.woolShortLots ?? 0);
    unsold += Math.max(0, market.unsoldRuralGoods?.[wool.i] ?? 0);
  }
  if (!(short > 0) || !(unsold > 0)) return room;
  const keepMonths = getMarketSettings().ruralGoodsStockMonths;
  for (const market of markets) {
    const left = Math.max(0, market.unsoldRuralGoods?.[wool.i] ?? 0);
    if (!(left > 0)) continue;
    const others = short - Math.max(0, market.ruralTextileProduction?.woolShortLots ?? 0);
    if (!(others > 0)) continue;
    // The wool the dealers bought here before must have gone on to the families who wanted it: a stock above the
    // market's own months of use is wool that went nowhere, and buying more for others only piled it up, at the
    // price floor (docs/plan/labor-per-good.md §10.22).
    const ownKeep = Math.max(0, market.rawGoodDemand?.[wool.i] ?? 0) * keepMonths;
    const lying = Math.max(0, (market.goods?.[wool.i]?.stock ?? 0) - ownKeep);
    const share = Math.max(0, Math.min(left, (others * left) / unsold) - lying);
    if (share > 0) room.set(market.i, share);
  }
  return room;
}

/**
 * The port markets and every market with a trade route to one that wool may travel and a house may trade
 * (woolHerdBalance.ts getWoolOpenMarketIds, docs/plan/labor-per-good.md §10.23 の4).
 */
export function getWoolPortReachableMarketIds(network: MarketNetwork, portIds: ReadonlySet<number>): Set<number> {
  const reach = new Set(portIds);
  const wool = getGoods().find(good => good.name === "Wool");
  if (!wool || !portIds.size) return reach;
  const ports = [...portIds].map(id => network.get(id)).filter((port): port is Market => Boolean(port));
  for (const market of getMarkets()) {
    if (!market || reach.has(market.i)) continue;
    if (getOpenWoolPortRoutes(network, market, ports, wool).length) reach.add(market.i);
  }
  return reach;
}

/** The routes from `market` to the `ports` that wool may travel and a house may trade on. */
export function getOpenWoolPortRoutes(
  network: MarketNetwork,
  market: Market,
  ports: readonly Market[],
  wool: Good
): { port: Market; route: MarketTradeRoute }[] {
  const routes = network.tradeRoutes.getCachedMarketTradeRoutes();
  const cargo = getTradeCargo(wool);
  const open: { port: Market; route: MarketTradeRoute }[] = [];
  for (const port of ports) {
    const route = routes[market.i]?.[port.i];
    if (
      route !== undefined &&
      isGoodTradePermittedForShipment(
        wool,
        route.durationDays,
        getExpectedLoadingWaitDays(route),
        route.segments,
        route.maxTemperatureC
      ) &&
      isMarketTradePermitted(market, port, route.durationDays, cargo)
    )
      open.push({ port, route });
  }
  return open;
}

/**
 * The most a market pays the farms for a lot of wool: what the wool fetches (docs/plan/labor-per-good.md §10.35).
 * The intake price was priced against last month's exports with this month's stock, and paid the farms up to
 * twice the value while the foreign buyers paid the port's price. At a port the foreign buyers pay the market's
 * price up to the export ceiling and the towns pay its price, so a port pays no more than its price (the export
 * price before the first pricing). A market whose wool may go to a port pays no more than the better of its own
 * price and the best port's price less the carriage there. Markets with no port in reach, and maps that sell no
 * wool abroad, are not capped.
 */
export function getWoolIntakeCaps(network: MarketNetwork): Map<number, number> {
  const caps = new Map<number, number>();
  const portIds = getWoolExportPortIds();
  const wool = getGoods().find(good => good.name === "Wool");
  if (!wool || !portIds.size) return caps;
  const ports = [...portIds].map(id => network.get(id)).filter((port): port is Market => Boolean(port));
  const portPrice = new Map<number, number>();
  for (const port of ports) {
    const price = port.goods[wool.i]?.price ?? 0;
    portPrice.set(port.i, price > 0 ? price : getWoolExportPrice(port, wool));
    caps.set(port.i, portPrice.get(port.i) ?? 0);
  }
  for (const market of getMarkets()) {
    if (!market || portIds.has(market.i)) continue;
    let best = Number.NEGATIVE_INFINITY;
    for (const { port, route } of getOpenWoolPortRoutes(network, market, ports, wool)) {
      const carriage = getTransportCost(route.freightKm, wool, route.segments);
      best = Math.max(best, (portPrice.get(port.i) ?? 0) - carriage);
    }
    if (Number.isFinite(best)) caps.set(market.i, Math.max(0, market.goods[wool.i]?.price ?? 0, best));
  }
  return caps;
}

/** The wool stock each port market takes in for the foreign buyers (GlobalTradeContext.woolPortStockTargets). */
export function getWoolPortStockTargets(network: MarketLookup): Map<number, number> {
  const targets = new Map<number, number>();
  const wool = getGoods().find(good => good.name === "Wool");
  if (!wool) return targets;
  const months = getMarketSettings().ruralGoodsStockMonths;
  for (const [marketId, room] of getWoolBarterPortRoom()) {
    if (!(room > 0)) continue;
    const own = Math.max(0, network.get(marketId)?.rawGoodDemand?.[wool.i] ?? 0) * months;
    targets.set(marketId, own + room);
  }
  return targets;
}
