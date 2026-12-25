/** A caravan arrives at its buyer. */

import { getGoods, getMerchantOrganizations } from "@/extensions/economy/economyContext";
import type { WorldContext } from "@/extensions/hostCore";
import { rn } from "@/extensions/hostUtils";
import { settleFoodCoLoadOnArrival } from "../foodCoLoad";
import { recordFoodDeliveredExport } from "../foodProcessingLedger";
import { recordGoodFlow } from "../goodsBalanceLedger";
import { discardLivestockCargo } from "../livestockLots";
import { getMarketGood } from "../marketPurchases";
import type { Caravan, Market } from "../marketTypes";
import { openBranch } from "../merchantIntelligence";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { markRetailInventoryDirty } from "../retailInventory";
import { postStock } from "../stockMoves";
import { TransportAssetOrders } from "../transportAssetOrders";
import { settlePayloadCapital } from "./cargoSettlement";

/** Puts the ordinary cargo on the buying market's shelves. */
function stockBuyerMarket(caravan: Caravan, markets: readonly Market[]): void {
  // Add ordinary (non-food-co-load) goods to target market retail stock. A town's cargo for its
  // market is already in that stock: Markets.sell() and the consignment payment put it there,
  // and the caravan only shows the haul. Adding it again made about a sixth of the towns'
  // goods twice (docs/analytics/beer-other-20261107.md).
  if (caravan.buyerType === "market" && caravan.sellerType !== "burg") {
    const buyerMarket = markets.find(market => market.i === caravan.buyer);
    if (buyerMarket) {
      let stockChanged = false;
      for (const item of caravan.payload) {
        if (item.isFoodCoLoad) continue;
        const goodDefinition = getGoods().find(candidate => candidate.i === item.goodId);
        // A market regenerated this month has no rows yet: the cargo opens its own.
        const good = goodDefinition ? getMarketGood(buyerMarket, goodDefinition) : buyerMarket.goods[item.goodId];
        if (good) {
          postStock(good, item.goodId, item.units, "caravan.arrival", 2);
          if (goodDefinition) recordFoodDeliveredExport(buyerMarket, goodDefinition.name, item.units);
          recordGoodFlow({
            direction: "source",
            category: "importArrival",
            livestockCargoIds: item.livestockCargoIds,
            goodId: item.goodId,
            units: item.units,
            marketId: buyerMarket.i
          });
          stockChanged = true;
        } else discardLivestockCargo(item.livestockCargoIds, Infinity, "missingDestinationStock");
      }
      // Market.goods stock moved; daily retail tick re-layouts only this market.
      if (stockChanged) markRetailInventoryDirty(buyerMarket.i);
    }
  }
}

/** Settles transport, money and goods of a caravan that reached its destination. */
export function receiveCaravan(caravan: Caravan, world: WorldContext, markets: readonly Market[]): void {
  // Keep detail/render progress coherent until this terminal row is removed at the end of the tick.
  caravan.currentDistance = Math.max(caravan.currentDistance, caravan.totalDistance);
  caravan.state = "arrived";
  // The house now has an agent at the destination: its prices start reaching home.
  const house = getMerchantOrganizations().find(entry => entry.i === caravan.merchantOrganizationId);
  if (house && caravan.buyerType === "market") openBranch(house.homeMarketId, caravan.buyer);
  MerchantTransportAssets.settleCaravan(caravan, "arrived");
  TransportAssetOrders.sellArrivedVehicles(caravan);
  settlePayloadCapital(caravan, "arrived");
  settleFoodCoLoadOnArrival(caravan, world.distanceScale);

  stockBuyerMarket(caravan, markets);

  // Cargo needs handlers to unload/reload regardless of buyer type — feeds the "trade"
  // LaborMarket occupation's demand (docs/plan/urban-employment-demand.md §3.3/§5.1-6).
  const deliveryMarketId = caravan.buyerType === "market" ? caravan.buyer : world.pack.burgs[caravan.buyer]?.market;
  const deliveryMarket = deliveryMarketId ? markets.find(market => market.i === deliveryMarketId) : undefined;
  if (deliveryMarket) {
    deliveryMarket.caravanArrivalVolume = rn((deliveryMarket.caravanArrivalVolume ?? 0) + caravan.units, 2);
  }

  if (caravan.buyerType !== "market" || !markets.some(market => market.i === caravan.buyer)) {
    for (const item of caravan.payload) discardLivestockCargo(item.livestockCargoIds, Infinity, "untrackedRecipient");
  }
}
