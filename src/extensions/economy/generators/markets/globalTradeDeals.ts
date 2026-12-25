import { getDeals } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { ExportStaging } from "../exportStaging";
import type { Good } from "../goods-generator";
import { floorToRetailLot, getMarketTradeMinimumUnits, getRetailLotSize } from "../goodsTradeLots";
import { computeMarketGoodFlowBudget, getDefaultMonthsOfCover } from "../marketFlowBudget";
import { applyMarketPressure, hasSettledPrice, isPricedByHouseholdDemand } from "../marketPricing";
import { getMarketGood } from "../marketPurchases";
import type { Deal, TradeRouteSegment } from "../marketTypes";
import { getUncommittedTradeCapital, isLongDistanceTradeEnabled, MerchantTradeCapital } from "../merchantTradeCapital";
import { LAND_HIRE_FREIGHT_MULTIPLIER, MerchantTransportAssets } from "../merchantTransportAssets";
import { recordPortHullWait } from "../portHullWaits";
import { roundMarketPrice } from "../priceElasticity";
import { seaDeparturePortBurgId } from "../seaRoutePorts";
import { getGoodCargoSlotsPerUnit, getRouteCargoSlotsPerUnit } from "../tradeCargo";
import { getSeaFreightShare, getTradeAccountingPeriodDays, MIN_TRADE_PROFIT } from "../tradeOpportunityEstimator";
import { choosePaymentTerms } from "../tradePaymentTerms";
import { getSeaFreightObserver, getTradeStageObserver } from "../tradeStageObserver";
import {
  ownLandRoomSlots,
  seaClosedForBooking,
  seaRoomSlots,
  takeTransportRoom,
  transportRoomSlots
} from "../tradeTransportRoom";
import { getTradeQuotedPrice } from "./customerPrices";
import { type GlobalTradeContext, type MarketTradeOpportunity, tradeRouteKey } from "./globalTradeTypes";
import { getStrategicFinishedGoodDemand } from "./marketDemand";

/** Freight per cargo slot on a route, and its sea legs' share, for the sea-freight observer. */
export function seaFreightOf(freightPerSlot: number, routeSegments: readonly TradeRouteSegment[]) {
  return { freightPerSlot, seaFreightPerSlot: freightPerSlot * getSeaFreightShare(routeSegments) };
}

/**
 * Pass 2: a route "launches" once the combined margin of every good crossing it clears
 * the route's one-time maintenanceCost. Once launched, every candidate on that route rides
 * along regardless of whether its own margin alone would have cleared the bar. Cheap relative
 * to passes 1/3 (bounded by distinct route pairs, not goods × markets), so neither
 * runGlobalTrade() nor runGlobalTradeIncrementally() batches this one.
 */
export function resolveViableGlobalTradeRoutes(
  routeMarginalProfit: Map<string, number>,
  routeMaintenanceCost: Map<string, number>,
  opportunitiesByGood: ReadonlyMap<number, readonly MarketTradeOpportunity[]>
): Set<string> {
  const stateProcurementRoutes = new Set<string>();
  for (const opportunities of opportunitiesByGood.values()) {
    for (const opportunity of opportunities) {
      if (opportunity.stateProcurement) {
        stateProcurementRoutes.add(tradeRouteKey(opportunity.exporter.i, opportunity.importer.i));
      }
    }
  }

  const viableRoutes = new Set<string>();
  for (const [key, marginalProfit] of routeMarginalProfit) {
    const maintenanceCost = routeMaintenanceCost.get(key) || 0;
    // A State armory order is a committed procurement, not optional merchant speculation.
    // It underwrites one caravan even when a small initial artillery batch cannot alone cover
    // the commercial maintenance threshold; other goods can still share that same trip.
    if (stateProcurementRoutes.has(key) || marginalProfit - maintenanceCost >= MIN_TRADE_PROFIT) {
      viableRoutes.add(key);
    }
  }
  return viableRoutes;
}

/**
 * Pass 3 (per good): emit deals and apply price/stock effects — only the admission gate
 * (route viability instead of per-good totalProfit) differs from a naive per-good cutoff.
 */
export function emitGlobalTradeDealsForGood(
  good: Good,
  ctx: GlobalTradeContext,
  opportunitiesByGood: Map<number, MarketTradeOpportunity[]>,
  viableRoutes: Set<string>
): void {
  const opportunities = opportunitiesByGood.get(good.i);
  if (!opportunities?.length) return;

  const { consumerDemandFactors, industrialDemandFactors, populationByMarket, tradeReserveFactor } = ctx;
  const minUnit = getMarketTradeMinimumUnits(good);
  const importerStockAdjustments = new Map<number, number>();
  const observe = getTradeStageObserver();
  const seaFreight = getSeaFreightObserver();

  for (const opportunity of opportunities) {
    const leg = {
      goodId: good.i,
      exporterId: opportunity.exporter.i,
      importerId: opportunity.importer.i,
      durationDays: opportunity.durationDays,
      distanceKm: opportunity.distanceKm
    };
    if (!viableRoutes.has(tradeRouteKey(opportunity.exporter.i, opportunity.importer.i))) {
      observe?.({ stage: "routeNotViable", ...leg });
      continue;
    }

    const exporterGood = getMarketGood(opportunity.exporter, good);
    const importerGood = getMarketGood(opportunity.importer, good);

    const available = Math.max(0, exporterGood.stock - opportunity.reserveExporter);
    const importerAdj = importerStockAdjustments.get(opportunity.importer.i) || 0;
    const needed = Math.max(0, opportunity.reserveImporter - (importerGood.stock + importerAdj));
    // Soft export budget for natural surplus trades: keep target months-of-cover in retail.
    // Speculative opportunities (targetSalePrice set) keep the classic available/needed clamp —
    // they already use a different reserve definition and would otherwise be zeroed by cover.
    let units = Math.min(available, needed);
    let exportBudget: number | undefined;
    if (opportunity.targetSalePrice === undefined) {
      const population = populationByMarket[opportunity.exporter.i] || 0;
      const cycleDemand =
        population * ((consumerDemandFactors[good.i] || 0) + (industrialDemandFactors[good.i] || 0)) +
        getStrategicFinishedGoodDemand(ctx, opportunity.exporter.i, good.i);
      const flowBudget = computeMarketGoodFlowBudget({
        marketId: opportunity.exporter.i,
        goodId: good.i,
        stock: exporterGood.stock,
        cycleDemand,
        monthsOfCover: getDefaultMonthsOfCover(good),
        cargoSlotsPerUnit: getGoodCargoSlotsPerUnit(good),
        tradeReserveFactor
      });
      exportBudget = flowBudget.exportBudget;
      units = Math.min(units, exportBudget);
    }
    // Indivisible units ("head" livestock, ships, etc. — see INDIVISIBLE_UNITS in
    // goodsTradeLots.ts) must not fraction across a caravan trip either: a market can't
    // wholesale 0.4 of a live animal any more than a player can retail-buy one.
    units = floorToRetailLot(units, getRetailLotSize(good));
    if (units < minUnit) {
      observe?.({ stage: "belowFlowBudget", ...leg, flowBudgetUnits: { available, needed, exportBudget } });
      continue;
    }

    // The deal is struck on what the house believes (its letters), not on today's prices.
    const quotedExporterPrice =
      opportunity.knownExporterPrice ?? getTradeQuotedPrice(opportunity.exporter, good, exporterGood.price);
    const quotedImporterPrice =
      opportunity.knownImporterPrice ?? getTradeQuotedPrice(opportunity.importer, good, importerGood.price);
    // Rent in port is reckoned with the landed cost but paid when the cargo sails, not at booking.
    const quotedLandedCost =
      quotedExporterPrice +
      opportunity.transportCost +
      opportunity.portStorageCost +
      opportunity.exporterTaxPerUnit +
      opportunity.importerDutyPerUnit;
    // A market short of its own need asks for the cargo, at its own price of today, and pays that price on arrival
    // whatever its price does on the way. A speculation is the house's own venture: it reckons on its letters'
    // price and sells at the importer's price on arrival (docs/plan/labor-per-good.md §10.26).
    const orderedByImporter = opportunity.targetSalePrice === undefined;
    const quotedSalePrice = orderedByImporter
      ? getTradeQuotedPrice(opportunity.importer, good, importerGood.price)
      : (opportunity.targetSalePrice ?? quotedImporterPrice);
    if (quotedSalePrice - quotedLandedCost <= 0) {
      observe?.({ stage: "quoteUnprofitable", ...leg });
      continue;
    }

    // A house does not ship more than the buyer can pay for: its cash, less what it already owes
    // and what is already on the way to it.
    const purchaseRoom = ctx.importerPurchaseRoom;
    if (purchaseRoom && quotedSalePrice > 0 && !opportunity.stateProcurement) {
      const room = purchaseRoom.get(opportunity.importer.i) ?? 0;
      units = Math.min(units, floorToRetailLot(Math.max(0, room) / quotedSalePrice, getRetailLotSize(good)));
      if (units < minUnit) {
        observe?.({ stage: "noBuyerCash", ...leg });
        continue;
      }
    }

    // A house books no more than its carts and hulls can carry this month (§17). Carts beyond its
    // own are hired at a dearer freight, and hulls of other markets in its ports carry freight
    // (port-freight-queue-and-warehouses.md §3, §4.2). A sea leg no hull can take is asked of the
    // shipyards; until one is built or one comes in, the pair waits.
    // A drove walks overland and takes no cart (goods-physical-units.md §12.4).
    const slotsPerUnit = getRouteCargoSlotsPerUnit(good, opportunity.routeSegments);
    const { transportRoom } = ctx;
    let hireSurcharge = 0;
    const carriable = transportRoomSlots(
      transportRoom,
      opportunity.exporter.i,
      opportunity.routeSegments,
      opportunity.durationDays
    );
    if (Number.isFinite(carriable) && slotsPerUnit > 0) {
      // A port shut for the season wants no more hulls; it waits for the opening (§10.27).
      if (seaClosedForBooking(opportunity.routeSegments)) {
        observe?.({ stage: "noTransport", ...leg, transportLimit: "season" });
        continue;
      }
      const seaSlots = seaRoomSlots(
        transportRoom,
        opportunity.exporter.i,
        opportunity.routeSegments,
        opportunity.durationDays
      );
      if (seaSlots + 0.000001 < units * slotsPerUnit) {
        const cargoSlots = units * slotsPerUnit - seaSlots;
        const portBurgId = seaDeparturePortBurgId(opportunity.routeSegments);
        MerchantTransportAssets.recordSeaHullShortfall(opportunity.exporter.i, cargoSlots, portBurgId);
        const shortfallFreight = seaFreightOf(opportunity.transportCost / slotsPerUnit, opportunity.routeSegments);
        recordPortHullWait("trade", portBurgId, cargoSlots, shortfallFreight.seaFreightPerSlot * cargoSlots);
        seaFreight?.({
          kind: "shortfall",
          ...shortfallFreight,
          goodId: good.i,
          exporterId: opportunity.exporter.i,
          importerId: opportunity.importer.i,
          portBurgId,
          cargoSlots
        });
      }
      units = Math.min(units, floorToRetailLot(carriable / slotsPerUnit, getRetailLotSize(good)));
      if (units < minUnit) {
        observe?.({ stage: "noTransport", ...leg, transportLimit: seaSlots <= carriable ? "sea" : "land" });
        continue;
      }
      const ownSlots = ownLandRoomSlots(
        transportRoom,
        opportunity.exporter.i,
        opportunity.routeSegments,
        opportunity.durationDays
      );
      const slots = units * slotsPerUnit;
      if (slots > ownSlots + 0.000001) {
        const hiredShare = 1 - ownSlots / slots;
        hireSurcharge = opportunity.transportCost * (LAND_HIRE_FREIGHT_MULTIPLIER - 1) * hiredShare;
        if (quotedSalePrice - quotedLandedCost - hireSurcharge <= 0) {
          // Hired carts do not pay on this good: ship only what the house's own carts carry.
          hireSurcharge = 0;
          units = floorToRetailLot(ownSlots / slotsPerUnit, getRetailLotSize(good));
          if (units < minUnit) {
            observe?.({ stage: "noTransport", ...leg, transportLimit: "ownLand" });
            continue;
          }
        }
      }
    }

    const freightUnitCost = opportunity.transportCost + hireSurcharge;
    const landedCost =
      exporterGood.price + freightUnitCost + opportunity.exporterTaxPerUnit + opportunity.importerDutyPerUnit;

    const deals = getDeals();
    const deal: Deal = {
      i: deals.length,
      seller: opportunity.exporter.i,
      sellerType: "market",
      buyer: opportunity.importer.i,
      buyerType: "market",
      good: good.i,
      units,
      remainingUnits: units,
      price: landedCost,
      tax: opportunity.exporterTaxPerUnit * units,
      importTax: opportunity.importerDutyPerUnit * units,
      distance: rn(opportunity.distanceKm, 2),
      durationDays: opportunity.durationDays,
      maintenanceCost: rn(opportunity.maintenanceCost, 2),
      accountingPeriodDays: getTradeAccountingPeriodDays(opportunity.durationDays)
    };

    // Retail → export warehouse (single stock deduct). Caravan load takes from the lot later.
    const stockBeforeBooking = exporterGood.stock;
    const lot = ExportStaging.bookFromRetail({
      marketId: opportunity.exporter.i,
      destinationMarketId: opportunity.importer.i,
      goodId: good.i,
      units,
      unitCost: landedCost,
      dealId: deal.i,
      distance: deal.distance,
      durationDays: deal.durationDays,
      maintenanceCost: deal.maintenanceCost,
      taxPerUnit: opportunity.exporterTaxPerUnit,
      goodsUnitCost: exporterGood.price,
      freightUnitCost,
      // Its sea part goes to the hulls that carry it, when they sail (carrier-freight-payment.md §7 4).
      seaFreightUnitCost: opportunity.transportCost * getSeaFreightShare(opportunity.routeSegments),
      saleUnitPrice: quotedSalePrice,
      orderedByImporter,
      paymentTerms:
        purchaseRoom && !opportunity.stateProcurement
          ? choosePaymentTerms(opportunity.exporter, opportunity.importer, opportunity.durationDays)
          : undefined,
      // State procurement underwrites its own committed shipment; it must not be blocked by
      // the exporting market's optional merchant working-capital pool. Once cargo is paid for,
      // the house pays for it like any other: unpaid cargo would be sold to the importer for
      // nothing (long-distance-merchant-reach-capital.md §15).
      requireCapital: !opportunity.stateProcurement || ctx.longDistanceTrade,
      seaPortBurgId: ctx.longDistanceTrade ? seaDeparturePortBurgId(opportunity.routeSegments) : undefined
    });
    if (!lot) {
      if (observe) {
        const treasury = opportunity.exporter.marketTreasury;
        observe({
          stage: "noCapital",
          ...leg,
          units,
          capitalNeeded: units * landedCost,
          capitalAvailable: MerchantTradeCapital.peekAvailableCapital(opportunity.exporter),
          capitalCash: getUncommittedTradeCapital(treasury)
        });
      }
      continue;
    }
    deal.stagingLotId = lot.id;
    takeTransportRoom(
      transportRoom,
      opportunity.exporter.i,
      opportunity.routeSegments,
      opportunity.durationDays,
      Math.max(0, stockBeforeBooking - exporterGood.stock) * slotsPerUnit
    );
    if (seaFreight && slotsPerUnit > 0) {
      const portBurgId = seaDeparturePortBurgId(opportunity.routeSegments);
      if (portBurgId !== undefined)
        seaFreight({
          kind: "booked",
          ...seaFreightOf(opportunity.transportCost / slotsPerUnit, opportunity.routeSegments),
          goodId: good.i,
          exporterId: opportunity.exporter.i,
          importerId: opportunity.importer.i,
          portBurgId,
          cargoSlots: Math.max(0, stockBeforeBooking - exporterGood.stock) * slotsPerUnit,
          lotId: lot.id
        });
    }
    if (isLongDistanceTradeEnabled()) {
      // Capital may clamp the booking; the deal's taxes are what the house actually paid for.
      const booked = rn(Math.max(0, stockBeforeBooking - exporterGood.stock), 2);
      if (booked + 0.000001 < units && units > 0) {
        const share = booked / units;
        deal.units = booked;
        deal.remainingUnits = booked;
        deal.tax = rn(deal.tax * share, 2);
        if (deal.importTax !== undefined) deal.importTax = rn(deal.importTax * share, 2);
      }
      if (purchaseRoom && !opportunity.stateProcurement) {
        const room = purchaseRoom.get(opportunity.importer.i) ?? 0;
        purchaseRoom.set(opportunity.importer.i, room - booked * quotedSalePrice);
      }
    }
    deals.push(deal);
    observe?.({ stage: "deal", ...leg, units, value: units * landedCost });

    if (!hasSettledPrice(good) && !isPricedByHouseholdDemand(good)) {
      exporterGood.price = roundMarketPrice(applyMarketPressure(good.value, exporterGood.price, units));
      importerGood.price = roundMarketPrice(applyMarketPressure(good.value, importerGood.price, -units));
    }
    importerStockAdjustments.set(opportunity.importer.i, importerAdj + units);
    // Note: importerGood.stock is NO LONGER instantly increased. Caravans physically transport it.
  }
}
