/** The inland stage of a shipment reaches its port. */

import { getCaravans, getSimulationDay, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import type { Caravan } from "../marketTypes";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { stageSegments } from "../seaRoutePorts";
import { getTransportAllocations } from "../tradeCargo";
import { TradeLogisticsSettings } from "../tradeLogisticsSettings";
import { nextScheduledSailDay } from "../tradeSailSchedule";
import { UNIT_EPSILON } from "./epsilons";
import { portHoldSlots, refreshLoadingPolicy } from "./loadingPolicy";
import { payloadUsedSlots } from "./payload";
import { sameRouteBundle } from "./routeBundles";

/**
 * The inland stage reaches the port (port-freight-queue-and-warehouses.md §4.1, §10.19). Its carts
 * go home, a barge stays at the port's landing, and the cargo lies in the port warehouse for a
 * ship. A later load of the same house for the same buyer goes into the consignment already
 * waiting there while the hold has room: the factor at the port shipped the goods of many carts in
 * one ship. The load merged away ends here, its cargo carried on by the consignment.
 */
export function setDownAtPort(caravan: Caravan): void {
  const transfer = caravan.portTransfer;
  if (!transfer) return;
  caravan.currentDistance = transfer.atKm;
  const portMarketId = getWorldContext().pack.burgs?.[transfer.portBurgId]?.market;
  MerchantTransportAssets.settleCaravan(
    {
      transportReservationId: caravan.transportReservationId,
      buyer: typeof portMarketId === "number" ? portMarketId : undefined,
      buyerType: "market"
    },
    "arrived"
  );
  caravan.transportReservationId = undefined;
  transfer.atPort = true;

  const segments = stageSegments(caravan);
  const slots = payloadUsedSlots(caravan);
  const consignment = getCaravans().find(
    other =>
      other !== caravan &&
      other.state === "loading" &&
      other.loading &&
      other.portTransfer?.atPort &&
      other.portTransfer.portBurgId === transfer.portBurgId &&
      sameRouteBundle(other, caravan) &&
      payloadUsedSlots(other) + slots <= other.loading.plannedCapacitySlots + UNIT_EPSILON
  );
  if (consignment) {
    consignment.payload.push(...caravan.payload);
    consignment.units = rn(consignment.units + caravan.units, 2);
    consignment.value = rn(consignment.value + caravan.value, 2);
    caravan.payload = [];
    caravan.units = 0;
    caravan.value = 0;
    caravan.state = "arrived";
    return;
  }

  const logistics = TradeLogisticsSettings.getOptions();
  caravan.state = "loading";
  caravan.departReason = "waiting";
  caravan.transportAllocations = getTransportAllocations(segments, slots, caravan.draftAnimalId, true).map(
    allocation => ({ ...allocation, usedSlots: slots })
  );
  caravan.loading = {
    waitedDays: 0,
    maxWaitDays: logistics.maxWaitDaysSea,
    targetUtilization: logistics.targetUtilization,
    minSailUtilization: 0,
    plannedCapacitySlots: Math.max(slots, portHoldSlots(caravan, segments)),
    sailScheduleDays: [...logistics.sailDays],
    nextSailDay: nextScheduledSailDay(getSimulationDay(), logistics.sailDays)
  };
  refreshLoadingPolicy(caravan);
}
