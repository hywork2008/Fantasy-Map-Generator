/** One tick for a caravan on the way. */

import type { WorldContext } from "@/extensions/hostCore";
import { getBurgMarketLedger } from "../burgMarketLedgers";
import type { CaravanMovementSettings } from "../caravanMovement";
import { settleFoodCoLoadOnLoss } from "../foodCoLoad";
import type { Caravan, Market } from "../marketTypes";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { TradeSecurity } from "../tradeSecurity";
import { settlePayloadCapital } from "./cargoSettlement";
import { ARRIVAL_DISTANCE_EPSILON_KM } from "./epsilons";
import { discardFreshPayload } from "./payload";
import { receiveCaravan } from "./receiveCaravan";
import { setDownAtPort } from "./setDownAtPort";
import { advanceCaravan, hasCaravanArrived } from "./travelLegs";

/** What one tick shares between all caravans on the way. */
export interface TravelTick {
  readonly deltaDays: number;
  readonly world: WorldContext;
  readonly markets: readonly Market[];
  readonly month: number;
  readonly movement: CaravanMovementSettings;
}

/** Moves the caravan; it may be raided, reach its port, or arrive. */
export function travelCaravan(caravan: Caravan, tick: TravelTick): "moving" | "lost" | "arrived" {
  const { deltaDays, world, markets, month, movement } = tick;
  const cargoSpoiled = discardFreshPayload(caravan);
  if (cargoSpoiled && !caravan.payload.length) {
    caravan.state = "lost";
    MerchantTransportAssets.settleCaravan(caravan, "lost");
    return "lost";
  }

  advanceCaravan(caravan, deltaDays, world.distanceScale, month, movement);

  const buyerMarket =
    caravan.buyerType === "market"
      ? markets.find(market => market.i === caravan.buyer)
      : markets.find(market => market.centerBurgId === caravan.buyer);
  const destinationBurgId = buyerMarket?.centerBurgId ?? (caravan.buyerType === "burg" ? caravan.buyer : 0);
  const warIntensity = getBurgMarketLedger(destinationBurgId)?.warIntensity ?? 0;
  const banditRiskPerDay = TradeSecurity.getBanditRiskPerDay(destinationBurgId, warIntensity);

  if (banditRiskPerDay > 0) {
    const risk = banditRiskPerDay * deltaDays;
    if (Math.random() < risk) {
      caravan.state = "lost";
      MerchantTransportAssets.settleCaravan(caravan, "raided");
      settlePayloadCapital(caravan, "lost");
      settleFoodCoLoadOnLoss(caravan);
      const destinationStateId = world.pack.burgs[destinationBurgId]?.state ?? 0;
      TradeSecurity.recordCaravanLoss(destinationStateId);
      return "lost";
    }
  }

  // The inland stage sets its cargo down in the port warehouse (§10.19).
  const transfer = caravan.portTransfer;
  if (transfer && !transfer.atPort && caravan.currentDistance + ARRIVAL_DISTANCE_EPSILON_KM >= transfer.atKm) {
    setDownAtPort(caravan);
    return "moving";
  }

  if (!hasCaravanArrived(caravan)) return "moving";
  receiveCaravan(caravan, world, markets);
  return "arrived";
}
