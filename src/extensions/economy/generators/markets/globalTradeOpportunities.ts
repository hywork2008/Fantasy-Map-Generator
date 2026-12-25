import { getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { getBurgMarketLedger } from "../burgMarketLedgers";
import { GOODS_DATA, type Good, isMineOrFurnaceGood } from "../goods-generator";
import { getMarketTradeMinimumUnits } from "../goodsTradeLots";
import { isLuxuryDemandGood } from "../luxuryTiers";
import { getMarketGood } from "../marketPurchases";
import type { Market } from "../marketTypes";
import { hearPriceGapRumour } from "../merchantIntelligence";
import {
  explainMarketTradeRefusal,
  getTradeCargo,
  HIGH_VALUE_MAX_TRADE_DAYS,
  isMarketTradePermitted
} from "../merchantOrganizations";
import { expectedPortStorageUnitCost } from "../portWarehouses";
import { getGoodCargoSlotsPerUnit } from "../tradeCargo";
import {
  estimateSpeculativeTrade,
  getCaravanMaintenanceCost,
  getNetTradeProfit,
  getTransportCost,
  isGoodTradePermittedForShipment
} from "../tradeOpportunityEstimator";
import { getPipelineExtraDays, TRADE_CYCLE_DAYS } from "../tradePipeline";
import { getTradeReserveObserver, getTradeStageObserver } from "../tradeStageObserver";
import { getTradeQuotedPrice } from "./customerPrices";
import { type GlobalTradeContext, type MarketTradeOpportunity, tradeRouteKey } from "./globalTradeTypes";
import { calculateMarketTradeDemand, getStrategicFinishedGoodDemand } from "./marketDemand";
import type { MarketLookup } from "./marketNetwork";
import { MERCHANT_ORDER_GOODS, placeMerchantOrders } from "./merchantOrders";
import { knownTradePrices } from "./tradeIntelligence";
import type { MarketTradeRoute } from "./tradeRouteCache";
import { getExpectedLoadingWaitDays, getImportDuty, getTradeExportTax } from "./tradeTerms";

/** Extra import-reserve share per point of burg warIntensity for military/essential goods. */
export const WARTIME_TRADE_RESERVE_PER_INTENSITY = 0.5;

/** Military and essential goods are hoarded in wartime; luxury/strategic are not. */
export function isWartimeImportDemandGood(good: Pick<Good, "warEconomyType" | "name" | "tags">): boolean {
  const warType = good.warEconomyType ?? GOODS_DATA.find(candidate => candidate.name === good.name)?.warEconomyType;
  return warType === "military" || warType === "essential" || Boolean(good.tags?.includes("military"));
}

export function wartimeTradeReserveMultiplier(
  intensity: number,
  good: Pick<Good, "warEconomyType" | "name" | "tags">
): number {
  if (!(intensity > 0) || !isWartimeImportDemandGood(good)) return 1;
  return 1 + intensity * WARTIME_TRADE_RESERVE_PER_INTENSITY;
}

/**
 * Days of demand beyond the cycle's reserve an importer holds for cargo from an exporter: the journey, the wait to
 * load and a sea closed past the next cycle (`getPipelineExtraDays()`); Infinity with no route. Kept for the pass.
 */
export function getRoutePipelineExtraDays(ctx: GlobalTradeContext, exporterId: number, importerId: number): number {
  const key = tradeRouteKey(exporterId, importerId);
  const cached = ctx.pipelineExtraDays.get(key);
  if (cached !== undefined) return cached;
  const route = ctx.travelRoutes[exporterId]?.[importerId];
  const days = route ? getPipelineExtraDays(route, getExpectedLoadingWaitDays(route)) : Number.POSITIVE_INFINITY;
  ctx.pipelineExtraDays.set(key, days);
  return days;
}

/**
 * Pass 1 (per good): collect this good's candidate trade opportunities without gating on
 * whether the good alone would justify a dedicated trip — a shared caravan/route only pays
 * maintenanceCost once, so admission is decided per-route (pass 2) after every good sharing
 * that exporter/importer pair is known. A high-value good can fund the trip while cheaper
 * goods ride along for their own positive-but-thin margin. Mutates `opportunitiesByGood` /
 * `routeMarginalProfit` / `routeMaintenanceCost` in place so runGlobalTrade() and
 * runGlobalTradeIncrementally() can share this exact per-good logic while looping over
 * `ctx.goods` either synchronously or in yielded batches.
 */
export function collectGlobalTradeOpportunitiesForGood(
  network: MarketLookup,
  good: Good,
  ctx: GlobalTradeContext,
  opportunitiesByGood: Map<number, MarketTradeOpportunity[]>,
  routeMarginalProfit: Map<string, number>,
  routeMaintenanceCost: Map<string, number>
): void {
  // Mined and smelted Goods have neither a cell distribution nor a recipe — mines and furnaces
  // supply them — and were skipped here, so Ore and Ingots never left their mining district
  // while the towns' smiths stood idle (docs/plan/farm-labour-calibration.md §17).
  // Wool comes from the standing flock, with no cell distribution or recipe, and was never traded, so
  // the sheep country's clip could not reach the weavers elsewhere (docs/plan/wardrobe-fibre-mix.md §9).
  if (!good.distribution && !good.recipes?.length && !isMineOrFurnaceGood(good) && good.name !== "Wool") return;

  const {
    consumerDemandFactors,
    industrialDemandFactors,
    populationByMarket,
    textilePopulationByMarket,
    mapDiagonal,
    tradeReserveFactor,
    travelRoutes
  } = ctx;
  const minUnit = getMarketTradeMinimumUnits(good);
  const observe = getTradeStageObserver();
  const observeReserve = getTradeReserveObserver();
  const cargo = getTradeCargo(good);
  // Houses hear of lasting price gaps in high-value goods where none of them is present at both
  // ends, and send an agent (long-distance-merchant-reach-capital.md §4.3).
  const hearsRumours = ctx.longDistanceTrade && cargo.highValue;

  const exporters: { market: Market; reserve: number }[] = [];
  // `reserve`: the cycle's reserve; `demand`: a cycle's demand, held besides for the days of cargo on the way;
  // `inbound`: the units already on the way (docs/plan/iron-distribution.md §5 J-1.6 step 3, options R1 and R2).
  // `stockTarget`: a port buying wool for the foreign buyers, which takes it from the inland markets only.
  const importers: { market: Market; reserve: number; demand: number; inbound: number; stockTarget?: number }[] = [];

  const rows = getMarkets().map(market => {
    const population = populationByMarket[market.i] || 0;
    const demand = calculateMarketTradeDemand(
      network,
      good,
      market.i,
      population,
      textilePopulationByMarket[market.i] || population,
      consumerDemandFactors[good.i] || 0,
      industrialDemandFactors[good.i] || 0,
      ctx
    );
    const warIntensity = getBurgMarketLedger(market.centerBurgId)?.warIntensity ?? 0;
    const reserve = demand * (1 + tradeReserveFactor) * wartimeTradeReserveMultiplier(warIntensity, good);
    const stock = getMarketGood(market, good).stock;
    const inbound = ctx.inboundTrade.get(market.i)?.get(good.i) ?? 0;
    return { market, demand, reserve, stock, inbound };
  });
  // A market holds, besides the cycle's reserve, a cycle's demand for each day the cargo it may order now is on the
  // way and until it may order again (the sea closing for the winter): its least target counts the shortest such
  // days from a market with stock over its reserve. Below it, stock and cargo on the way, it imports. Over its
  // reserve and holding its least target, it may export: a market that took in cargo together does not sell on what
  // it needs before its next cargo comes.
  const sources = rows.filter(row => row.stock > row.reserve).map(row => row.market.i);
  for (const row of rows) {
    let extraDays = 0;
    if (row.demand > 0) {
      extraDays = Number.POSITIVE_INFINITY;
      for (const sourceId of sources) {
        if (sourceId === row.market.i) continue;
        extraDays = Math.min(extraDays, getRoutePipelineExtraDays(ctx, sourceId, row.market.i));
      }
      if (!Number.isFinite(extraDays)) extraDays = 0;
    }
    const leastTarget = row.reserve + (row.demand * extraDays) / TRADE_CYCLE_DAYS;
    const position = row.stock + row.inbound;
    observeReserve?.({
      goodId: good.i,
      marketId: row.market.i,
      reserve: row.reserve,
      stock: row.stock,
      inbound: row.inbound,
      leastTarget
    });
    if (position < leastTarget) {
      importers.push({ market: row.market, reserve: row.reserve, demand: row.demand, inbound: row.inbound });
    } else if (row.stock > row.reserve) {
      exporters.push({ market: row.market, reserve: row.reserve });
    }
  }
  // The foreign buyers at the ports take wool at their price: an inland market's surplus goes to a port while the
  // port's price pays for the carriage. Before, no market was short of wool by its own use, so no ordinary wool
  // trade ran and the inland surplus lay at the price floor (docs/analytics/wool-caravan-speculation-20261219.md).
  const woolPorts = good.name === "Wool" ? ctx.woolPortStockTargets : undefined;
  if (woolPorts?.size) {
    for (const row of rows) {
      const stockTarget = woolPorts.get(row.market.i);
      if (stockTarget === undefined || importers.some(importer => importer.market.i === row.market.i)) continue;
      if (row.stock + row.inbound >= stockTarget) continue;
      importers.push({
        market: row.market,
        reserve: row.reserve,
        demand: row.demand,
        inbound: row.inbound,
        stockTarget
      });
    }
  }

  const opportunities: MarketTradeOpportunity[] = [];

  if (exporters.length && importers.length) {
    for (const exporter of exporters) {
      const routes = travelRoutes[exporter.market.i];
      if (!routes) continue;

      const exporterGood = getMarketGood(exporter.market, good);
      const available = Math.max(0, exporterGood.stock - exporter.reserve);
      if (available < minUnit) continue;

      const exporterCenter = getWorldContext().pack.burgs[exporter.market.centerBurgId];
      const refrigeratedTransport = isTechnologyStageAtLeast(
        getTechnologyStage("mechanicalRefrigeration", exporterCenter?.state ?? 0),
        "adopted"
      );

      for (const importer of importers) {
        // A port buys wool for the foreign buyers from the inland markets, not from another port.
        if (importer.stockTarget !== undefined && woolPorts?.has(exporter.market.i)) continue;
        const importerGood = getMarketGood(importer.market, good);
        // The target for cargo from this exporter, less what is already on the way.
        const importerReserve =
          (importer.stockTarget ??
            importer.reserve +
              (importer.demand * getRoutePipelineExtraDays(ctx, exporter.market.i, importer.market.i)) /
                TRADE_CYCLE_DAYS) - importer.inbound;
        const needed = Math.max(0, importerReserve - importerGood.stock);
        const units = Math.min(available, needed);
        if (units < minUnit) continue;
        const pair = { goodId: good.i, exporterId: exporter.market.i, importerId: importer.market.i };
        observe?.({ stage: "pair", ...pair });

        const route = routes[importer.market.i];
        if (!route) {
          observe?.({ stage: "noRoute", ...pair });
          continue;
        }
        const leg = { ...pair, durationDays: route.durationDays, distanceKm: route.distanceKm };
        if (
          !isGoodTradePermittedForShipment(
            good,
            route.durationDays,
            getExpectedLoadingWaitDays(route),
            route.segments,
            route.maxTemperatureC,
            refrigeratedTransport
          )
        ) {
          observe?.({ stage: "shipmentRule", ...leg });
          continue;
        }
        const importerCenter = getWorldContext().pack.burgs[importer.market.centerBurgId];
        const exporterTaxPerUnit = getTradeExportTax(exporterCenter, importerCenter) * exporterGood.price;
        const importerDutyPerUnit = getImportDuty(exporterCenter, importerCenter) * importerGood.price;
        const transportCost = getTransportCost(route.freightKm, good, route.segments);
        const hearOfPriceGap = () => {
          const landedCost =
            getTradeQuotedPrice(exporter.market, good, exporterGood.price) +
            transportCost +
            exporterTaxPerUnit +
            importerDutyPerUnit;
          if (getTradeQuotedPrice(importer.market, good, importerGood.price) <= landedCost) return;
          hearPriceGapRumour(
            exporter.market.i,
            importer.market.i,
            (from, to) => travelRoutes[from]?.[to]?.durationDays ?? null,
            HIGH_VALUE_MAX_TRADE_DAYS
          );
        };
        if (!isMarketTradePermitted(exporter.market, importer.market, route.durationDays, cargo)) {
          const reason = explainMarketTradeRefusal(exporter.market, importer.market, route.durationDays, cargo);
          observe?.({ stage: "orgReach", ...leg, reason: reason ?? undefined });
          // Agents at both ends would lift these gates (merchantOrganizations.ts isInHomeGround,
          // the village limit for high-value cargo).
          if (hearsRumours && (reason === "smallVillage" || reason === "outsideHomeGround")) hearOfPriceGap();
          continue;
        }

        // Only a house with agents in both markets trades between them, and it judges by the
        // prices its letters have brought home, not today's (merchantIntelligence.ts).
        const known = knownTradePrices(
          exporter.market,
          importer.market,
          good,
          exporterGood.price,
          importerGood.price,
          travelRoutes
        );
        if (!known) {
          observe?.({ stage: "noHouse", ...leg });
          if (hearsRumours) hearOfPriceGap();
          continue;
        }
        // A house reckons the rent its cargo will pay in port, a winter's for cargo that would
        // miss the last sailing (port-freight-remaining-tasks.md T31).
        const portStorageCost = expectedPortStorageUnitCost(
          route.segments,
          getGoodCargoSlotsPerUnit(good),
          getExpectedLoadingWaitDays(route)
        );
        const unitProfit =
          known.importerPrice -
          (known.exporterPrice + transportCost + portStorageCost + exporterTaxPerUnit + importerDutyPerUnit);
        if (unitProfit <= 0) {
          observe?.({
            stage: "unprofitable",
            ...leg,
            unitCosts: {
              exporterPrice: known.exporterPrice,
              importerPrice: known.importerPrice,
              transport: transportCost,
              portStorage: portStorageCost,
              taxAndDuty: exporterTaxPerUnit + importerDutyPerUnit
            }
          });
          continue;
        }
        observe?.({ stage: "candidate", ...leg, units });
        const totalProfit = getNetTradeProfit(unitProfit, units, route.durationDays);

        opportunities.push({
          exporter: exporter.market,
          importer: importer.market,
          reserveExporter: exporter.reserve,
          reserveImporter: importerReserve,
          transportCost,
          portStorageCost,
          exporterTaxPerUnit,
          importerDutyPerUnit,
          units,
          unitProfit,
          totalProfit,
          distance: route.distance,
          distanceKm: route.distanceKm,
          durationDays: route.durationDays,
          maintenanceCost: getCaravanMaintenanceCost(route.durationDays),
          routeSegments: route.segments,
          knownExporterPrice: known.exporterPrice,
          knownImporterPrice: known.importerPrice,
          stateProcurement: getStrategicFinishedGoodDemand(ctx, importer.market.i, good.i) > 0
        });
      }
    }
  }

  if (ctx.merchantOrders && MERCHANT_ORDER_GOODS.has(good.name))
    placeMerchantOrders(good, ctx, importers, cargo, minUnit);

  // Speculation moves goods by supply alone. Luxuries under the value demand travel only where a
  // town budget asks for them, so stock no buyer wants stops piling up in the import markets.
  // It skips only the importers an ordinary opportunity already serves: judged for the whole good, one
  // small ordinary pair anywhere, often never struck, stopped the good's speculation over the map, and
  // the reserve for cargo on the way (option R2) made such pairs every month, so the wine and silver
  // speculation carried stopped (docs/plan/iron-distribution.md §5 J-1.6 step 3, option S1).
  if (!(ctx.luxuryBudgets && isLuxuryDemandGood(good))) {
    const ordinaryCount = opportunities.length;
    addSpeculativeGlobalTradeOpportunities({
      good,
      populationByMarket,
      travelRoutes,
      mapDiagonal,
      opportunities,
      servedImporters: new Set(opportunities.map(opportunity => opportunity.importer.i))
    });
    for (const opportunity of opportunities.slice(ordinaryCount))
      observe?.({
        stage: "speculative",
        goodId: good.i,
        exporterId: opportunity.exporter.i,
        importerId: opportunity.importer.i,
        durationDays: opportunity.durationDays,
        distanceKm: opportunity.distanceKm,
        units: opportunity.units
      });
  }

  opportunities.sort((a, b) => b.totalProfit - a.totalProfit || b.units - a.units);
  opportunitiesByGood.set(good.i, opportunities);

  for (const opportunity of opportunities) {
    const key = tradeRouteKey(opportunity.exporter.i, opportunity.importer.i);
    // totalProfit is already net of this route's maintenanceCost; add it back once per
    // candidate so goods sharing a route can be summed before the fixed cost is deducted.
    const marginalProfit = opportunity.totalProfit + opportunity.maintenanceCost;
    routeMarginalProfit.set(key, (routeMarginalProfit.get(key) || 0) + marginalProfit);
    routeMaintenanceCost.set(key, opportunity.maintenanceCost);
  }
}

export function addSpeculativeGlobalTradeOpportunities({
  good,
  populationByMarket,
  travelRoutes,
  mapDiagonal,
  opportunities,
  servedImporters
}: {
  good: Good;
  populationByMarket: number[];
  travelRoutes: Record<number, Record<number, MarketTradeRoute>>;
  mapDiagonal: number;
  opportunities: MarketTradeOpportunity[];
  /** Importers an ordinary opportunity of the good already serves: no speculation goes there. */
  servedImporters: ReadonlySet<number>;
}): void {
  const markets = getMarkets();
  for (const exporter of markets) {
    const routes = travelRoutes[exporter.i];
    if (!routes) continue;

    const exporterGood = getMarketGood(exporter, good);
    if (exporterGood.stock < getMarketTradeMinimumUnits(good)) continue;

    const exporterCenter = getWorldContext().pack.burgs[exporter.centerBurgId];
    const refrigeratedTransport = isTechnologyStageAtLeast(
      getTechnologyStage("mechanicalRefrigeration", exporterCenter?.state ?? 0),
      "adopted"
    );

    for (const importer of markets) {
      if (importer.i === exporter.i || servedImporters.has(importer.i)) continue;
      const route = routes[importer.i];
      if (
        !route ||
        !isGoodTradePermittedForShipment(
          good,
          route.durationDays,
          getExpectedLoadingWaitDays(route),
          route.segments,
          route.maxTemperatureC,
          refrigeratedTransport
        ) ||
        !isMarketTradePermitted(exporter, importer, route.durationDays, getTradeCargo(good))
      ) {
        continue;
      }

      const importerGood = getMarketGood(importer, good);
      // A house speculates on the prices its letters bring home, like its ordinary trade, and sells at the
      // destination's price: none of them carries goods from a dear market to a cheap one
      // (docs/analytics/wool-caravan-speculation-20261219.md).
      const known = knownTradePrices(exporter, importer, good, exporterGood.price, importerGood.price, travelRoutes);
      if (!known || !(known.importerPrice > known.exporterPrice)) continue;
      const quotedExporterGood = { ...exporterGood, price: known.exporterPrice };
      const quotedImporterGood = { ...importerGood, price: known.importerPrice };
      const importerCenter = getWorldContext().pack.burgs[importer.centerBurgId];
      const exporterTaxPerUnit = getTradeExportTax(exporterCenter, importerCenter) * exporterGood.price;
      const importerDutyPerUnit = getImportDuty(exporterCenter, importerCenter) * importerGood.price;
      const estimate = estimateSpeculativeTrade({
        good,
        sourceMarketId: exporter.i,
        targetMarketId: importer.i,
        sourceGood: quotedExporterGood,
        targetGood: quotedImporterGood,
        sourcePopulation: populationByMarket[exporter.i] || 0,
        targetPopulation: populationByMarket[importer.i] || 0,
        distance: route.distance,
        distanceKm: route.freightKm,
        mapDiagonal,
        routeSegments: route.segments,
        distanceScale: getWorldContext().distanceScale,
        routeMaxTemperatureC: route.maxTemperatureC
      });
      if (!estimate) continue;

      const portStorageCost = expectedPortStorageUnitCost(
        route.segments,
        getGoodCargoSlotsPerUnit(good),
        getExpectedLoadingWaitDays(route)
      );
      const landedCost = quotedExporterGood.price + estimate.transportCost + exporterTaxPerUnit + importerDutyPerUnit;
      const unitProfit = estimate.sellPrice - landedCost - portStorageCost;
      if (unitProfit < estimate.minUnitProfit) continue;
      const totalProfit =
        estimate.totalProfit - (portStorageCost + exporterTaxPerUnit + importerDutyPerUnit) * estimate.maxUnits;

      opportunities.push({
        exporter,
        importer,
        reserveExporter: Math.max(0, exporterGood.stock - estimate.maxUnits),
        reserveImporter: importerGood.stock + estimate.maxUnits,
        transportCost: estimate.transportCost,
        portStorageCost,
        exporterTaxPerUnit,
        importerDutyPerUnit,
        units: estimate.maxUnits,
        unitProfit,
        totalProfit,
        distance: route.distance,
        distanceKm: route.distanceKm,
        durationDays: route.durationDays,
        maintenanceCost: estimate.maintenanceCost,
        routeSegments: route.segments,
        stateProcurement: false,
        knownExporterPrice: known.exporterPrice,
        knownImporterPrice: known.importerPrice,
        targetSalePrice: estimate.sellPrice
      });
    }
  }
}
