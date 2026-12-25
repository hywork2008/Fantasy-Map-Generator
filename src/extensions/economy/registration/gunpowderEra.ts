import type { SimulationExtensionAPI } from "@/types/extension-api";
import { getGoods, getMarkets, getWorldContext } from "../economyContext";
import { Goods, isGunpowderEraGood } from "../generators/goods-generator";
import { MetallurgWork } from "../generators/metallurgWork";
import { MilitaryResources } from "../generators/militaryResources";
import { Production } from "../generators/production-generator";
import { SmelterOperations } from "../generators/smelterOperations";
import { StrategicProcurement } from "../generators/strategicProcurement";
import { synchronizePlayerCommerce } from "./economyGeneration";
import { ECONOMY_EXTENSION_ID, notifyEconomyGoodsChanged } from "./extensionEvents";

/**
 * Sends only State military Metallurg material gaps to public procurement. Burg tool shortages
 * remain local: they must not consume State funds or flood the procurement queue.
 */
export function requestMetallurgMaterials(): void {
  const burgs = getWorldContext().pack.burgs;
  const marketsById = new Map(getMarkets().map(market => [market.i, market]));
  const materialDemands = MetallurgWork.getStateMaterialForecasts().flatMap(forecast => {
    if (!(forecast.projectedShortage > 0)) return [];
    const market = marketsById.get(forecast.marketId);
    const stateId = market ? burgs[market.centerBurgId]?.state : undefined;
    if (!stateId) return [];
    return [
      {
        stateId,
        destinationMarketId: forecast.marketId,
        goodId: forecast.goodId,
        requestedUnits: forecast.projectedShortage
      }
    ];
  });
  // Smelters run before Burg manufacturing in the next production cycle. Give their local markets
  // a Charcoal reserve now, so State military Ingot demand can pull Ore through the refinery rather
  // than waiting forever for a finished Ingot route from a fuel-starved mining district.
  const smelterFuelDemands = SmelterOperations.getStateMilitaryFuelDemands(
    materialDemands.map(demand => ({
      stateId: demand.stateId,
      ingotGoodId: demand.goodId,
      requestedIngotUnits: demand.requestedUnits
    }))
  );
  const demands = [...materialDemands, ...smelterFuelDemands];
  StrategicProcurement.pruneBlockedMetallurgOrders(demands);
  for (const demand of demands) {
    StrategicProcurement.handleMetallurgMaterialDemand(demand);
  }
}

/**
 * The setting only switches Goods on and off: the markets keep their territories, stock and books, and cargo of
 * a switched-off good still arrives into stock (docs/plan/economy/regeneration-balance.md §12). After time has
 * started only the gunpowder Goods are placed again and the next month's settlement prices, produces and plans
 * the arms (§7.2 A); before it, the world's first production is made again.
 */
export function refreshEconomyForGunpowderEraData(beforeTime: boolean): void {
  if (beforeTime) Goods.generate();
  else for (const good of getGoods().filter(isGunpowderEraGood)) Goods.regeneratePlacement(good.i);
  MilitaryResources.generate();
  if (beforeTime) {
    Production.produce();
    MetallurgWork.generate();
    MetallurgWork.settleMonthly();
    requestMetallurgMaterials();
    MetallurgWork.refreshMaterialForecasts();
  }
  synchronizePlayerCommerce();
}

export function refreshEconomyForGunpowderEra(api: SimulationExtensionAPI): void {
  const commit = api.dispatchExtensionCommand({
    extensionId: ECONOMY_EXTENSION_ID,
    name: "refreshGunpowderEra",
    payload: undefined
  });
  if (!commit) return;
  notifyEconomyGoodsChanged(true);
}
