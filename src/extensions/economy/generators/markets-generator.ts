import Alea from "alea";
import {
  getMarketCellColumn,
  getMarkets,
  getWorldContext,
  setDeals,
  setMarkets,
  setStrategicLaborMarkets
} from "@/extensions/economy/economyContext";
import type {
  Burg,
  ShipbuildingMaterialRequestResult,
  ShipbuildingMaterials,
  ShipbuildingOwner,
  ShipGoodStock
} from "@/extensions/hostTypes";
import { getColors, getRandomColor, TIME } from "@/extensions/hostUtils";
import { getMarketGenerationSpacing, getMarketSettings } from "@/simulation/marketSettings";
import { syncBurgMarketLedgers } from "./burgMarketLedgers";
import { ExportStaging } from "./exportStaging";
import { type Good, Goods, isGoodEnabled } from "./goods-generator";
import { type GrainArbitrageFlow, type GrainTradeQuote, settleGrainArbitrage } from "./grainArbitrage";
import { getRuralPopulationByMarket, moveFarmHoldings } from "./householdWealth";
import type { IncrementalBatchOptions } from "./incrementalBatching";
import {
  absorbMarketHoldings,
  handOverLocalDeliveries,
  handOverTrade,
  hasMarketTrafficInFlight,
  marketTrafficInFlight,
  updateLowRuralWealthMonths
} from "./marketDissolution";
import { liquidateMarket, releaseMarketlessTowns } from "./marketLiquidation";
import { syncMarketManagers } from "./marketManagers";
import {
  applyMarketPressure,
  customerBuyPrice,
  getWarPriceModifier,
  hasSettledPrice,
  isPricedByHouseholdDemand
} from "./marketPricing";
import { buyMarketGoods, getMarketGood, type MarketPurchaseOptions } from "./marketPurchases";
import { consumeForSmelting } from "./marketStockConsumption";
import { consign, sell, settleCraftConsignments } from "./markets/burgSales";
import { customerSellPrice, retailBuyPrice, retailSellPrice } from "./markets/customerPrices";
import { runGlobalTrade, runGlobalTradeIncrementally } from "./markets/globalTrade";
import type { MarketNetwork } from "./markets/marketNetwork";
import {
  assignMarketsToStateTerritories,
  expandMarkets,
  findMarketForState,
  isDomesticTradePair,
  planMarketCenters,
  usesStateBoundedTerritories
} from "./markets/marketTerritories";
import { collectLandedCostFloors, initializeMarketPrices } from "./markets/priceInitialization";
import { RuralCollection } from "./markets/ruralCollection";
import { RuralIntake } from "./markets/ruralIntake";
import { tryConsumeShipbuildingMaterials } from "./markets/shipbuildingMaterials";
import {
  addMineSupply,
  addSmelterSupply,
  addSurplusShipStock,
  consumeForMarketInvestment,
  consumeForMetallurg,
  consumeForMilitary,
  consumeForMint,
  getShipGoodStock
} from "./markets/stockMovements";
import { getGrainTradeQuote } from "./markets/tradeIntelligence";
import { MarketTradeRouteCache } from "./markets/tradeRouteCache";
import { getWoolPortReachableMarketIds } from "./markets/woolTrade";
import type { Deal, Market } from "./marketTypes";
import { getImporterPurchaseRoom } from "./merchantTradeCapital";
import { MerchantTransportAssets } from "./merchantTransportAssets";
import { MerchantYardMaterials } from "./merchantYardMaterials";
import { moveProvisionsToNewMarkets } from "./newMarketProvisions";
import { noWriteOffs, reportWriteOffs } from "./orphanedAssets";
import { roundMarketPrice } from "./priceElasticity";
import { ShipyardPriceDemand } from "./shipyardPriceDemand";
import { SmelterOreDemand } from "./smelterOreDemand";
import type { StockDrawPayer } from "./stockDrawPayment";
import { TransportAssetOrders } from "./transportAssetOrders";
import { setWoolPortReach } from "./woolHerdBalance";

export type { Deal, Market } from "./marketTypes";

export class MarketsModule implements MarketNetwork {
  private get worldContext() {
    return getWorldContext();
  }

  getShippableTradeRoute(
    sourceMarketId: number,
    targetMarketId: number,
    good: Good
  ): { durationDays: number; distanceKm: number } | null {
    return this.tradeRoutes.getShippableTradeRoute(sourceMarketId, targetMarketId, good);
  }

  marketById: Market[] = [];
  readonly tradeRoutes = new MarketTradeRouteCache();
  readonly ruralIntake = new RuralIntake(this);
  private readonly ruralCollection = new RuralCollection(this, this.ruralIntake);

  getShipGoodStock(marketId: number): ShipGoodStock | undefined {
    return getShipGoodStock(this, marketId);
  }

  addSurplusShipStock(
    marketId: number,
    shipClassId: string,
    yardBurgId?: number
  ): "fulfilled" | "noMarket" | "missingGood" | "insufficientFunds" {
    return addSurplusShipStock(this, marketId, shipClassId, yardBurgId);
  }

  addMineSupply(
    marketId: number,
    goodId: number,
    amount: number,
    category?: "mineSupply" | "smelterSupply" | "clearanceSupply"
  ): number {
    return addMineSupply(this, marketId, goodId, amount, category);
  }

  addSmelterSupply(marketId: number, goodId: number, amount: number): number {
    return addSmelterSupply(this, marketId, goodId, amount);
  }

  /**
   * Smelters consume a bounded share of local Ore stock so markets keep material
   * available for trade while refining capacity is developing.
   */
  consumeForSmelting(
    marketId: number,
    goodId: number,
    requestedUnits: number,
    stockShare: number,
    category: "smelting" | "construction" = "smelting",
    payer?: StockDrawPayer
  ): number {
    return consumeForSmelting(marketId, goodId, requestedUnits, stockShare, category, payer);
  }

  /**
   * Masons/carpenters draw a bounded share of local Stone/Wood stock, mirroring
   * consumeForSmelting (docs/plan/urban-construction-industry.md §3.3). The town's households pay the
   * market's buying price for what is drawn, and only what they can afford is drawn
   * (docs/plan/market-stock-draw-payments.md §3.1).
   */
  consumeForConstruction(
    marketId: number,
    goodId: number,
    requestedUnits: number,
    stockShare: number,
    payerBurgId: number,
    keep = 0
  ): number {
    return this.consumeForSmelting(marketId, goodId, requestedUnits, stockShare, "construction", {
      kind: "burg",
      burgId: payerBurgId,
      keep
    });
  }

  consumeForMint(marketId: number, goodId: number, requestedUnits: number): number {
    return consumeForMint(this, marketId, goodId, requestedUnits);
  }

  consumeForMilitary(marketId: number, goodId: number, requestedUnits: number, payer?: StockDrawPayer): number {
    return consumeForMilitary(this, marketId, goodId, requestedUnits, payer);
  }

  consumeForMetallurg(
    marketId: number,
    goodId: number,
    requestedUnits: number,
    category: "military" | "burgDemand",
    payer?: StockDrawPayer
  ): number {
    return consumeForMetallurg(this, marketId, goodId, requestedUnits, category, payer);
  }

  consumeForMarketInvestment(
    marketId: number,
    goodId: number,
    requestedUnits: number,
    budget: number,
    maxStockShare?: number
  ): { units: number; cost: number } {
    return consumeForMarketInvestment(this, marketId, goodId, requestedUnits, budget, maxStockShare);
  }

  generate(regenerate: boolean = false): Market[] {
    TIME && console.time("generateMarkets");
    this.tradeRoutes.invalidateTradeRouteCache();
    this.ruralCollection.invalidateRuralProductionCache();
    if (!regenerate) Math.random = Alea(this.worldContext.seed);
    const markets = this.createMarkets();
    expandMarkets(markets);

    setMarkets(markets);
    setDeals([]);
    MerchantTransportAssets.clear();
    TransportAssetOrders.clear();
    MerchantYardMaterials.clear();
    SmelterOreDemand.clear();
    ShipyardPriceDemand.clear();
    // Market ids are regenerated together with territories, so a cohort tied to a
    // previous market map must not be reused for a different settlement network.
    setStrategicLaborMarkets([]);
    syncMarketManagers(markets);
    syncBurgMarketLedgers(markets);

    TIME && console.timeEnd("generateMarkets");
    return markets;
  }

  usesStateBoundedTerritories(): boolean {
    return usesStateBoundedTerritories();
  }

  isDomesticTradePair(source: Pick<Burg, "state" | "cell">, target: Pick<Burg, "state" | "cell">): boolean {
    return isDomesticTradePair(source, target);
  }

  /**
   * Re-stamps every claimed cell onto its state's market. Returns true when any
   * cell or burg assignment changed, so callers can rebuild rural caches.
   */
  syncStateBoundedTerritories(): boolean {
    if (!usesStateBoundedTerritories()) return false;
    const markets = getMarkets();
    if (!markets.length) return false;

    const previous = getMarketCellColumn();
    this.indexMarkets(markets);
    const next = assignMarketsToStateTerritories(markets);
    const changed = previous.length !== next.length || previous.some((marketId, cellId) => marketId !== next[cellId]);
    if (changed) {
      moveFarmHoldings(previous, next);
      moveProvisionsToNewMarkets(previous, next);
      this.ruralCollection.invalidateRuralProductionCache();
    }
    return changed;
  }

  private createMarkets(): Market[] {
    this.marketById = [];
    const markets = planMarketCenters().map((burgId, index) => this.makeEmptyMarket(index + 1, burgId));
    for (const market of markets) this.marketById[market.i] = market;
    const colors = getColors(markets.length);
    markets.forEach((m, i) => {
      m.color = colors[i];
    });
    return markets;
  }

  planMarketCenters(): number[] {
    return planMarketCenters();
  }

  /** A market of the network not yet listed, with a colour of its own. */
  newMarket(marketId: number, centerBurgId: number): Market {
    const market = this.makeEmptyMarket(marketId, centerBurgId);
    market.color = getRandomColor();
    return market;
  }

  /** The cell column `markets` would have as the whole network, without writing it or the towns' markets. */
  previewTerritories(markets: Market[]): Uint16Array {
    return expandMarkets(markets, false);
  }

  /**
   * Lists `markets` as the network and draws their territories (the cell column and each town's market). `leaving` stay
   * listed, without territory, until their holdings are moved (marketRegeneration.ts); the rural purses, provisions
   * and holdings are the caller's to move.
   */
  drawNetwork(markets: Market[], leaving: Market[] = []): Uint16Array {
    const listed = [...markets, ...leaving].sort((a, b) => a.i - b.i);
    setMarkets(listed);
    this.indexMarkets(listed);
    return expandMarkets(markets);
  }

  /** After the network changed: the deals, the caches, the managers and the towns' ledgers follow it. */
  settleNetworkChange(): void {
    setDeals([]);
    this.tradeRoutes.invalidateTradeRouteCache();
    this.ruralCollection.invalidateRuralProductionCache();
    this.indexMarkets();
    syncMarketManagers(getMarkets());
    syncBurgMarketLedgers();
  }

  private makeEmptyMarket(marketId: number, centerBurgId: number): Market {
    return {
      i: marketId,
      centerBurgId,
      color: "",
      goods: {},
      warehouseSecurity: 50,
      warehouseSanitation: 50
    };
  }

  expandTerritories(markets: Market[] = getMarkets()): Uint16Array {
    this.indexMarkets(markets);
    const previous = getMarketCellColumn();
    const territories = expandMarkets(markets);
    moveFarmHoldings(previous, territories);
    moveProvisionsToNewMarkets(previous, territories);
    this.ruralCollection.invalidateRuralProductionCache();
    return territories;
  }

  private indexMarkets(markets: Market[] = getMarkets()): void {
    this.marketById = [];
    for (const market of markets) if (market) this.marketById[market.i] = market;
  }

  public sync(): void {
    // A loaded map replaces route and market objects in place. Drop any routes
    // retained from the previous map before its first trade settlement.
    this.tradeRoutes.invalidateTradeRouteCache();
    this.syncForProductionCycle();
  }

  /**
   * Per-cycle refresh. Keeps the market-to-market paths: their cache key tracks every input,
   * and rebuilding them was a third of each monthly settlement on large maps.
   */
  public syncForProductionCycle(): void {
    this.indexMarkets();
    this.ruralCollection.invalidateRuralProductionCache();
  }

  collectRuralProduction(): void {
    this.ruralCollection.collectRuralProduction();
  }

  invalidateRuralProductionCache(): void {
    this.ruralCollection.invalidateRuralProductionCache();
  }

  initializeMarketPrices(): void {
    initializeMarketPrices(this);
  }

  public get(marketId: number | undefined): Market | undefined {
    if (!marketId) return undefined;
    const indexed = this.marketById[marketId];
    if (indexed) return indexed;
    // Loaded maps restore the market array before this in-memory index is rebuilt.
    const market = getMarkets().find(candidate => candidate.i === marketId);
    if (market) this.marketById[marketId] = market;
    return market;
  }

  // Display name: the custom name if set, otherwise derived from the center burg.
  public getName(market: Market): string {
    return market.name || this.worldContext.pack.burgs[market.centerBurgId]?.name || `Market ${market.i}`;
  }

  /**
   * Distance a town promoted during the run must keep from every market centre to open its own
   * market: the generation spacing for the current burg count, times the world's setting.
   */
  getFoundingSpacing(): number {
    const { graphWidth, graphHeight, pack } = this.worldContext;
    return (
      getMarketGenerationSpacing(graphWidth, graphHeight, pack.burgs.length) * getMarketSettings().foundingSpacingFactor
    );
  }

  /**
   * `spaced`: a town promoted during the run (world birth included) opens a market only as far
   * from every centre as markets are spaced at generation; nearer, it stays in the market whose
   * catchment already holds it (docs/plan/market-founding-viability.md §3.1). The player's own
   * Add market is not limited.
   */
  addMarket(burgId: number, { spaced = false }: { spaced?: boolean } = {}): Market | null {
    const burg = (this.worldContext.pack.burgs as Burg[])[burgId];
    if (!burg || burg.removed) return null;

    const markets = getMarkets();
    if (markets.some(m => m.centerBurgId === burgId)) {
      return null;
    }

    if (spaced && !usesStateBoundedTerritories()) {
      const spacing = this.getFoundingSpacing();
      const burgs = this.worldContext.pack.burgs as Burg[];
      const crowded = markets.some(market => {
        const center = burgs[market.centerBurgId];
        return center && !center.removed && Math.hypot(center.x - burg.x, center.y - burg.y) < spacing;
      });
      if (crowded) {
        const column = getMarketCellColumn();
        if (burg.cell >= 0 && burg.cell < column.length) burg.market = column[burg.cell] || 0;
        return null;
      }
    }

    // A new frontier village is supplied by the merchants who already serve
    // that polity. Do not plant a second market inside the same state.
    if (usesStateBoundedTerritories()) {
      const stateId = burg.state || this.worldContext.pack.cells.state?.[burg.cell] || 0;
      const existing = findMarketForState(stateId, markets);
      if (existing) {
        const column = getMarketCellColumn();
        if (burg.cell >= 0 && burg.cell < column.length) column[burg.cell] = existing.i;
        burg.market = existing.i;
        burg.plaza = burg.plaza || 1;
        return null;
      }
    }

    const maxId = markets.reduce((max, m) => Math.max(max, m.i), 0);
    const marketId = maxId + 1;
    const market: Market = {
      i: marketId,
      centerBurgId: burgId,
      color: getRandomColor(),
      goods: {},
      warehouseSecurity: 50,
      warehouseSanitation: 50
    };
    markets.push(market);
    setDeals([]);
    this.tradeRoutes.invalidateTradeRouteCache();
    this.ruralCollection.invalidateRuralProductionCache();

    this.indexMarkets();
    getMarketCellColumn()[burg.cell] = marketId;
    burg.market = marketId;
    burg.plaza = 1;
    syncMarketManagers([market]);
    syncBurgMarketLedgers();

    return market;
  }

  /**
   * Removes a market in the editor. Its holdings are handed over as a dissolved market's are, cargo included, to the
   * market that takes its centre or most of its land; with none left to take them it is wound up
   * (marketLiquidation.ts; docs/plan/economy/orphaned-asset-attribution.md §3.1).
   */
  removeMarket(marketId: number): boolean {
    const markets = getMarkets();
    const marketIndex = markets.findIndex(m => m.i === marketId);
    if (marketIndex === -1) return false;

    const market = markets[marketIndex];
    if (markets.length > 1 && this.dissolveMarket(market, true)) {
      // A town of its land that no market reaches any more keeps no ledger.
      const writeOffs = noWriteOffs();
      releaseMarketlessTowns(writeOffs);
      reportWriteOffs(writeOffs, "market");
      syncBurgMarketLedgers();
      return true;
    }
    const centerBurg = (this.worldContext.pack.burgs as Burg[])[market.centerBurgId];

    const writeOffs = noWriteOffs();
    liquidateMarket(market, writeOffs);
    if (centerBurg) centerBurg.plaza = 0;
    markets.splice(marketIndex, 1);
    setDeals([]);
    this.tradeRoutes.invalidateTradeRouteCache();
    this.ruralCollection.invalidateRuralProductionCache();

    if (markets.length) {
      this.expandTerritories();
    } else {
      getMarketCellColumn().fill(0);
      for (const burg of this.worldContext.pack.burgs as Burg[]) {
        if (!burg.i || burg.removed) continue;
        burg.market = 0;
        burg.plaza = 0;
      }
    }

    releaseMarketlessTowns(writeOffs);
    reportWriteOffs(writeOffs, "market");
    syncBurgMarketLedgers();

    return true;
  }

  /**
   * Monthly: dissolves each market whose rural purse per head stayed below the world setting's
   * share of the median market's for its months (docs/plan/market-founding-viability.md §3.2).
   * `windDown` first stops new trade with it and waits for the cargo between markets on the way
   * (its towns' caravans are handed over); `handOver` dissolves it at once. Returns the dissolved market ids.
   */
  dissolveUnviableMarkets(): number[] {
    if (usesStateBoundedTerritories()) return [];
    const { dissolveWealthShare, dissolveMonths, dissolveCargo } = getMarketSettings();
    if (!(dissolveWealthShare > 0) || getMarkets().length < 2) {
      for (const market of getMarkets()) delete market.dissolving;
      return [];
    }
    const due = updateLowRuralWealthMonths(
      getRuralPopulationByMarket(getMarketCellColumn()),
      dissolveWealthShare,
      dissolveMonths
    );
    const dissolved: number[] = [];
    for (const market of due) {
      if (getMarkets().length < 2) break;
      if (dissolveCargo === "windDown") {
        market.dissolving = true;
        if (hasMarketTrafficInFlight(market)) continue;
      } else if (marketTrafficInFlight(market) === "merchantShips") continue;
      if (this.dissolveMarket(market, dissolveCargo === "handOver")) dissolved.push(market.i);
    }
    return dissolved;
  }

  /** Redraws the catchments without `market` and hands its holdings to the market that takes its centre. */
  private dissolveMarket(market: Market, handOverCargo: boolean): boolean {
    const markets = getMarkets();
    const index = markets.indexOf(market);
    if (index === -1) return false;
    const burgs = this.worldContext.pack.burgs as Burg[];
    const center = burgs[market.centerBurgId];
    const previous = getMarketCellColumn().slice();
    const remaining = markets.filter(other => other !== market);
    if (center) center.plaza = 0;
    this.indexMarkets(remaining);
    const next = expandMarkets(remaining);

    let into = center ? this.get(next[center.cell]) : undefined;
    if (!into || into === market) {
      const taken = new Map<number, number>();
      previous.forEach((owner, cellId) => {
        if (owner === market.i && next[cellId]) taken.set(next[cellId], (taken.get(next[cellId]) ?? 0) + 1);
      });
      const [best] = [...taken.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      into = best ? this.get(best[0]) : undefined;
    }
    if (!into) {
      // Nowhere to go: restore the market's catchment.
      this.indexMarkets(markets);
      expandMarkets(markets);
      if (center) center.plaza = 1;
      return false;
    }

    // The rural purses follow their farms while the market is still listed.
    moveFarmHoldings(previous, next);
    absorbMarketHoldings(market, into);
    handOverLocalDeliveries(market, into);
    // `windDown` waited for the trade with other markets: what is left is the towns' caravans.
    handOverTrade(market, into);
    if (handOverCargo) ExportStaging.returnSelfAddressedLots();
    markets.splice(index, 1);
    setDeals([]);
    this.tradeRoutes.invalidateTradeRouteCache();
    this.ruralCollection.invalidateRuralProductionCache();
    this.indexMarkets();
    syncBurgMarketLedgers();
    return true;
  }

  quoteMarket(
    market: Market,
    goodId: number,
    customerBurgId = market.centerBurgId
  ): { stock: number; buyPrice: number; sellPrice: number } {
    const good = Goods.get(goodId);
    if (!good || !isGoodEnabled(good)) return { stock: 0, buyPrice: 0, sellPrice: 0 };
    const row = getMarketGood(market, good);
    return {
      stock: row.stock,
      buyPrice: this.customerBuyPrice(row.price, customerBurgId, goodId),
      sellPrice: customerSellPrice(row.price, customerBurgId, goodId)
    };
  }

  buy(options: MarketPurchaseOptions): Deal | null {
    return buyMarketGoods(options, this.get(options.burg.market));
  }

  sell(input: {
    burg: Burg;
    good: Good;
    units: number;
    taxRate: number;
    /** Producer-purchase cash reserved for this Burg in the current production cycle. */
    budget?: number;
    exactUnits?: boolean;
  }): Deal | null {
    return sell(this, input);
  }

  consign(input: { burg: Burg; good: Good; units: number; exactUnits?: boolean }): number {
    return consign(this, input);
  }

  settleCraftConsignments(options?: { shareCashWithRuralPayables?: boolean }): void {
    settleCraftConsignments(options);
  }

  tryConsumeShipbuildingMaterials(
    marketId: number,
    materials: ShipbuildingMaterials,
    timberCellId?: number,
    payerBurgId?: number,
    payerStateId?: number,
    shipwright?: { yardBurgId: number; owner: ShipbuildingOwner; personMonths: number }
  ): ShipbuildingMaterialRequestResult {
    return tryConsumeShipbuildingMaterials(
      this,
      marketId,
      materials,
      timberCellId,
      payerBurgId,
      payerStateId,
      shipwright
    );
  }

  getWoolPortReachableMarketIds(portIds: ReadonlySet<number>): Set<number> {
    return getWoolPortReachableMarketIds(this, portIds);
  }

  collectLandedCostFloors(
    goods: readonly Good[],
    works?: ReadonlyMap<number, ReadonlySet<string>>
  ): Map<number, Map<number, number>> {
    return collectLandedCostFloors(this, goods, works);
  }

  runGlobalTrade(): void {
    runGlobalTrade(this);
  }

  runGlobalTradeIncrementally(options?: IncrementalBatchOptions): Promise<boolean> {
    return runGlobalTradeIncrementally(this, options);
  }

  /**
   * Drops the cached market-to-market routes (world teardown). Their key does not cover the roads' paving, so routes
   * cached for another world with the same road geometry would carry its paved shares.
   */
  clearTradeRouteCache(): void {
    this.tradeRoutes.invalidateTradeRouteCache();
  }

  withFrozenTradeRoutes<T>(fn: () => T): T {
    return this.tradeRoutes.withFrozenTradeRoutes(fn);
  }

  getGrainTradeQuote(
    exporter: Market,
    importer: Market,
    cargo: Good,
    staple: Good,
    exporterPrice: number,
    importerPrice: number
  ): GrainTradeQuote | null {
    return getGrainTradeQuote(this, exporter, importer, cargo, staple, exporterPrice, importerPrice);
  }

  /** Town merchants' grain trade on the price gap, once a settled month (grainArbitrage.ts). */
  settleGrainArbitrage(): GrainArbitrageFlow[] {
    return settleGrainArbitrage({
      quote: (...args) => getGrainTradeQuote(this, ...args),
      purchaseRoom: getImporterPurchaseRoom
    });
  }

  getWarPriceModifier(burgId: number | undefined, goodId: number | undefined): number {
    return getWarPriceModifier(burgId, goodId);
  }

  customerBuyPrice(midPrice: number, burgId?: number, goodId?: number): number {
    return customerBuyPrice(midPrice, burgId, goodId);
  }

  customerSellPrice(midPrice: number, burgId?: number, goodId?: number): number {
    return customerSellPrice(midPrice, burgId, goodId);
  }

  retailBuyPrice(midPrice: number, burgId: number, marketId: number, goodId: number): number {
    return retailBuyPrice(midPrice, burgId, marketId, goodId);
  }

  retailSellPrice(midPrice: number, burgId: number, marketId: number, goodId: number): number {
    return retailSellPrice(midPrice, burgId, marketId, goodId);
  }

  /**
   * Apply supply pressure from a player-facing commerce command without creating an automatic
   * production Deal. Positive units are removed from the market; negative units are supplied.
   */
  applyPlayerTradePressure(market: Market, good: Good, units: number): void {
    const row = market.goods[good.i];
    if (!row || isPricedByHouseholdDemand(good) || hasSettledPrice(good)) return;
    row.price = roundMarketPrice(applyMarketPressure(good.value, row.price, units));
  }
}

export const Markets = new MarketsModule();
// A market whose caravans reach a port is no closed wool market (docs/plan/labor-per-good.md §10.23 の4).
setWoolPortReach(portIds => Markets.getWoolPortReachableMarketIds(portIds));
