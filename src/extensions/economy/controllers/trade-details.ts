import {
  getCaravans,
  getMarketById,
  getMerchantOrganizations,
  getViewApi,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { Goods } from "@/extensions/economy/generators/goods-generator";
import type { Caravan, TradeRouteSegment } from "@/extensions/economy/generators/marketTypes";
import { MerchantTransportAssets } from "@/extensions/economy/generators/merchantTransportAssets";
import { getGoodCargoSlotsPerUnit } from "@/extensions/economy/generators/tradeCargo";
import { formatSailDecisionReason } from "@/extensions/economy/generators/tradeSailSchedule";
import {
  clearHighlight,
  getCaravanHighlightPoints,
  highlight
} from "@/extensions/economy/renderers/draw-trade-animation";
import { setTradeDetailsState } from "@/extensions/economy/store/tradeDetailsState";
import { mapSetting } from "@/extensions/hostCore";
import { openDialog } from "@/extensions/hostUi";
import { minmax, rn } from "@/extensions/hostUtils";
import i18n from "@/i18n";

let activeCaravan: Caravan | undefined;

export function open(caravan: Caravan): void {
  if (!caravan) return;

  activeCaravan = caravan;

  const { burgs } = getWorldContext().pack;
  const sellerMarket = caravan.sellerType === "market" ? getMarketById(caravan.seller) : null;
  const buyerMarket = caravan.buyerType === "market" ? getMarketById(caravan.buyer) : null;

  const startBurg =
    caravan.sellerType === "burg" ? burgs[caravan.seller] : sellerMarket ? burgs[sellerMarket.centerBurgId] : null;

  const endBurg =
    caravan.buyerType === "burg" ? burgs[caravan.buyer] : buyerMarket ? burgs[buyerMarket.centerBurgId] : null;

  if (!startBurg || !endBurg) return;

  tradeDetailsAddLines();
  highlight(getCaravanHighlightPoints(caravan));
  // The highlight and the caravan go when any close removes the dialog (generation, loading a map), not only its own button.
  openDialog("tradeDetails", { onClose: closeTradeDetails });
}

export function closeTradeDetails(): void {
  activeCaravan = undefined;
  setTradeDetailsState({
    summary: null,
    rows: [],
    distance: "",
    totalUnits: 0,
    totalValue: 0,
    transportSummaries: [],
    routeLegs: []
  });
  clearHighlight();
}

function tradeDetailsAddLines(): void {
  if (!activeCaravan) return;

  const caravan = activeCaravan;
  const { burgs } = getWorldContext().pack;
  const sellerMarket = caravan.sellerType === "market" ? getMarketById(caravan.seller) : null;
  const buyerMarket = caravan.buyerType === "market" ? getMarketById(caravan.buyer) : null;

  const from =
    caravan.sellerType === "burg" ? burgs[caravan.seller] : sellerMarket ? burgs[sellerMarket.centerBurgId] : null;

  const to = caravan.buyerType === "burg" ? burgs[caravan.buyer] : buyerMarket ? burgs[buyerMarket.centerBurgId] : null;

  const rows = (caravan.payload || []).map(item => {
    const good = Goods.get(item.goodId);
    const cargoSlotsPerUnit = item.cargoSlotsPerUnit ?? (good ? getGoodCargoSlotsPerUnit(good) : 0);
    return {
      dealId: item.dealId,
      goodId: item.goodId,
      goodName: good?.name ?? "Unknown",
      goodColor: good?.color ?? "#fff",
      goodStroke: good ? Goods.getStroke(good.color) : "#000",
      goodIcon: good?.icon ?? "",
      units: rn(item.units, 2),
      price: rn(item.value / item.units, 2),
      value: rn(item.value, 2),
      cargoSlotsPerUnit: rn(cargoSlotsPerUnit, 2),
      occupiedSlots: rn(item.units * cargoSlotsPerUnit, 2)
    };
  });
  const reservation = MerchantTransportAssets.getReservation(caravan.transportReservationId);
  const dispatcherMarket = reservation ? getMarketById(reservation.dispatcherMarketId) : undefined;
  const routeProgressPct =
    caravan.state === "transit" && caravan.totalDistance > 0
      ? Math.round(minmax(caravan.currentDistance / caravan.totalDistance, 0, 1) * 100)
      : null;
  const transportSummaries = (caravan.transportAllocations ?? []).map(allocation => {
    const hullLabels = (allocation.shipHullIds ?? []).map(hullId => {
      if (caravan.state === "loading") {
        return i18n.t("extensions.tradeDetails.values.hullLoading", {
          id: hullId,
          origin: from?.name ?? i18n.t("extensions.tradeDetails.values.origin")
        });
      }
      if (routeProgressPct != null) {
        return i18n.t("extensions.tradeDetails.values.hullAtSea", {
          id: hullId,
          percent: routeProgressPct,
          destination: to?.name ?? i18n.t("extensions.tradeDetails.values.destination")
        });
      }
      return i18n.t("extensions.tradeDetails.values.hull", { id: hullId });
    });
    return {
      mode: allocation.mode,
      transportName: allocation.transportName,
      unitCount: allocation.unitCount,
      usedSlots: rn(allocation.usedSlots, 2),
      capacitySlots: rn(allocation.capacitySlots, 2),
      freeSlots: rn(Math.max(0, allocation.capacitySlots - allocation.usedSlots), 2),
      utilization: allocation.capacitySlots > 0 ? allocation.usedSlots / allocation.capacitySlots : 0,
      assetSource:
        reservation && (allocation.mode === "land" || allocation.mode === "river" || allocation.shipHullIds?.length)
          ? [
              dispatcherMarket?.name ??
                i18n.t("extensions.tradeDetails.values.marketId", { id: reservation.dispatcherMarketId }),
              ...(allocation.mode === "river"
                ? [
                    i18n.t("extensions.tradeDetails.values.transfersTo", {
                      destination: buyerMarket?.name ?? to?.name ?? i18n.t("extensions.tradeDetails.values.destination")
                    })
                  ]
                : []),
              ...hullLabels
            ].join(" — ")
          : allocation.mode === "water"
            ? i18n.t("extensions.tradeDetails.values.abstractAllocationNoHull")
            : i18n.t("extensions.tradeDetails.values.abstractAllocation"),
      reservationState:
        reservation && (allocation.mode === "land" || allocation.mode === "river" || allocation.shipHullIds?.length)
          ? reservation.state
          : undefined
    };
  });

  const distUnit = mapSetting("distanceUnit") || "km";

  // Prefer planned loading capacity when the shipment is still accumulating at origin.
  const loadingCapacity = caravan.loading?.plannedCapacitySlots;
  if (caravan.state === "loading" && loadingCapacity && loadingCapacity > 0) {
    const usedSlots = rows.reduce((sum, row) => sum + row.occupiedSlots, 0);
    for (const summary of transportSummaries) {
      summary.capacitySlots = rn(loadingCapacity, 2);
      summary.usedSlots = rn(usedSlots, 2);
      summary.freeSlots = rn(Math.max(0, loadingCapacity - usedSlots), 2);
      summary.utilization = usedSlots / loadingCapacity;
      summary.assetSource = summary.assetSource ?? i18n.t("extensions.tradeDetails.values.loadingReserved");
    }
  }

  const organization = caravan.merchantOrganizationId
    ? getMerchantOrganizations().find(org => org.i === caravan.merchantOrganizationId)
    : undefined;
  const orgLabel = organization?.name ? ` · ${organization.name}` : "";
  const reasonLabel = caravan.departReason
    ? ` · ${i18n.t(`extensions.tradeDetails.values.sailReasons.${caravan.departReason}`, {
        defaultValue: formatSailDecisionReason(caravan.departReason)
      })}`
    : "";

  const distance = `${rn(caravan.totalDistance)} ${distUnit}${orgLabel}${reasonLabel}`;
  const distanceLabel =
    caravan.state === "loading" && caravan.loading
      ? i18n.t("extensions.tradeDetails.values.distanceLoading", {
          distance,
          waited: rn(caravan.loading.waitedDays, 1),
          maxWait: caravan.loading.maxWaitDays,
          target: Math.round(caravan.loading.targetUtilization * 100),
          sailDays: (caravan.loading.sailScheduleDays ?? []).join("/") || "—",
          next: caravan.loading.nextSailDay
            ? i18n.t("extensions.tradeDetails.values.nextSailDay", { day: caravan.loading.nextSailDay })
            : ""
        })
      : i18n.t("extensions.tradeDetails.values.distanceProgress", {
          distance,
          progress: Math.round(minmax(caravan.currentDistance / caravan.totalDistance, 0, 1) * 100)
        });

  setTradeDetailsState({
    summary: {
      sellerName: from?.name ?? "",
      sellerType: caravan.sellerType,
      buyerName: to?.name ?? "",
      buyerType: caravan.buyerType,
      onZoomSeller: () => {
        if (from) getViewApi().zoomTo(from.x, from.y, 8, 1500);
      },
      onZoomBuyer: () => {
        if (to) getViewApi().zoomTo(to.x, to.y, 8, 1500);
      }
    },
    rows,
    distance: distanceLabel,
    totalUnits: rn(caravan.units, 2),
    totalValue: caravan.value,
    transportSummaries,
    routeLegs: caravan.routeSegments.map(segment => ({
      mode: segment.type,
      distance: rn(getSegmentDistance(segment) * getWorldContext().distanceScale, 1)
    }))
  });
}

function getSegmentDistance(segment: TradeRouteSegment): number {
  let distance = 0;
  for (let index = 0; index < segment.points.length - 1; index++) {
    const [x1, y1] = segment.points[index];
    const [x2, y2] = segment.points[index + 1];
    distance += Math.hypot(x2 - x1, y2 - y1);
  }
  return distance;
}

document.addEventListener("trade:showDetails", (e: Event) => {
  const caravan = (e as CustomEvent<{ caravan: Caravan }>).detail.caravan;
  open(caravan);
});

// Keep the open dialog's rows/progress in sync with the caravan it's showing (the same
// object instance is mutated in place by Caravans.tick() every advanceTime() call) — the
// dialog otherwise has no way to learn that time has passed while it stayed open.
document.addEventListener("fmg:time-advanced", () => {
  if (!activeCaravan) return;
  if (!getViewApi().isDialogOpen("tradeDetails")) return;
  // Identity is the object, not caravan.i — a finished id may be reissued.
  const stillLive = getCaravans().includes(activeCaravan);
  if (!stillLive) {
    clearHighlight();
    return;
  }
  tradeDetailsAddLines();
  highlight(getCaravanHighlightPoints(activeCaravan));
});
