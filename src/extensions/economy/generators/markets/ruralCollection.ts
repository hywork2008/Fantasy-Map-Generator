import {
  getEconomicMonth,
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { getWoolBarterPortRoom } from "../byproductExport";
import { supplyRuralClay } from "../clayPits";
import { withRegionalDemandShareCache } from "../faunaPopulation";
import { withMarketPeopleCache } from "../foodProcessingLedger";
import { sellGardenFlax } from "../gardenFlax";
import { Goods, getFreshFoodProfile, isGoodEnabled } from "../goods-generator";
import { getMonthlyHouseholdFuelDemands, getWoodSupplyMonthKey } from "../heating";
import { settleHomeCheese } from "../homeCheese";
import { getHouseTimberShare, getHousingRecipe } from "../housingRecipes";
import { withGrazingAllocationCache } from "../husbandry";
import { HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR } from "../livestockHerdTargetPolicy";
import { getPeatGood } from "../peatFuel";
import { supplyRuralPeat } from "../peatSupply";
import {
  getRuralLiveAnimalContributions,
  getRuralProductionContributions,
  getSeasonalFoodProductionMultiplier
} from "../production-utils";
import { invalidateTextileDemandCache } from "../textileDemand";
import { settleCellFreshFood } from "./cellFreshFood";
import { getTownPeople } from "./marketDemand";
import type { MarketNetwork } from "./marketNetwork";
import type { RuralIntake } from "./ruralIntake";
import type { MarketGoodTotals, RuralProductionIndex, RuralTotalsByMarket } from "./ruralProductionTypes";
import { RURAL_BUILDING_TIMBER_PER_1000_RESIDENTS_ANNUAL, supplyRuralWood } from "./ruralWood";
import { getWoolDealerRoom, getWoolIntakeCaps } from "./woolTrade";

/** The monthly collection of rural output into the markets. */
export class RuralCollection {
  private ruralProductionIndex: RuralProductionIndex | null = null;

  constructor(
    private readonly network: MarketNetwork,
    private readonly intake: RuralIntake
  ) {}

  collectRuralProduction(): void {
    withMarketPeopleCache(() => withGrazingAllocationCache(() => this.collectRuralProductionWithin()));
  }

  private collectRuralProductionWithin(): void {
    const populationSnapshotPeriod = this.getRuralPopulationSnapshotPeriod();
    const index =
      this.ruralProductionIndex?.populationSnapshotPeriod === populationSnapshotPeriod
        ? this.ruralProductionIndex
        : this.buildRuralProductionIndex(populationSnapshotPeriod);
    // Reuse topology/rate forecasts only for non-live output. Each real dispatch
    // must debit its source herd once, including repeated cycles in one quarter.
    const cells = getWorldContext().pack.cells;
    const marketIds = new Set(getMarkets().map(market => market.i));
    this.intake.woolDealerRoom = getWoolDealerRoom(getMarkets());
    this.intake.homeHoneyLeft = new Map();
    this.intake.farmCheeseNeed = new Map();
    this.intake.winterCheeseLeft = new Map();
    this.intake.woolPortRoom = getWoolBarterPortRoom();
    this.intake.woolIntakeCaps = getWoolIntakeCaps(this.network);
    // What the farms keep over the purchase cap is counted per month of intake.
    for (const market of getMarkets()) market.unsoldRuralGoods = {};
    const collectionBurgs = this.getCollectionBurgsByMarket();
    const biomeProduction = Goods.getBiomesProduction();
    // Home-eaten yard birds: the flock's increase leaves the herd in full, but only the market's room
    // under a month of town purchases is sold; the household eats the rest.
    const homeEaten = new Map<
      number,
      Map<number, { marketId: number; collection: number; cellId: number; amount: number }[]>
    >();
    withRegionalDemandShareCache(() => {
      for (const cellId of cells.i) {
        const marketId = getMarketCellColumn()[cellId];
        if (!marketId || !marketIds.has(marketId)) continue;
        const collection = this.getCollectionBurgId(cellId, marketId, collectionBurgs);
        for (const contribution of getRuralLiveAnimalContributions(cellId, biomeProduction)) {
          const good = Goods.get(contribution.goodId);
          if (good && good.name in HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR) {
            const byMarket = homeEaten.get(good.i) ?? new Map();
            homeEaten.set(good.i, byMarket);
            const entries = byMarket.get(marketId) ?? [];
            byMarket.set(marketId, entries);
            entries.push({ marketId, collection, cellId, amount: contribution.amount });
            continue;
          }
          this.intake.addRuralOutput(marketId, collection, contribution.goodId, contribution.amount, cellId);
        }
      }
    });
    for (const [goodId, byMarket] of homeEaten) {
      const good = Goods.get(goodId)!;
      const perTownsperson = HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR[good.name];
      for (const [marketId, entries] of byMarket) {
        const market = this.network.get(marketId);
        if (!market) continue;
        const room = Math.max(0, (getTownPeople(marketId) * perTownsperson) / 12 - (market.goods[goodId]?.stock ?? 0));
        const offered = entries.reduce((total, entry) => total + entry.amount, 0);
        const sold = offered > 0 ? Math.min(1, room / offered) : 0;
        if (!(sold > 0)) continue;
        for (const entry of entries)
          this.intake.addRuralOutput(entry.marketId, entry.collection, goodId, entry.amount * sold, entry.cellId, sold);
      }
    }
    const monthIndex = Math.max(0, Math.min(11, getEconomicMonth() - 1));

    const wood = getGoods().find(g => g.name === "Wood");
    if (wood && isGoodEnabled(wood)) supplyRuralWood(this.network, this.intake, wood, index);
    if (getPeatGood())
      supplyRuralPeat(
        new Map([...getMonthlyHouseholdFuelDemands()].map(([marketId, demand]) => [marketId, demand.ruralDemand])),
        getWoodSupplyMonthKey(),
        (marketId, burgId, goodId, units) => this.intake.addRuralOutput(marketId, burgId, goodId, units)
      );

    this.applyRuralTotals(index.standard);
    // After the trade crop is in, the gardens sell what the towns' weavers still lack.
    sellGardenFlax((market, good, units) => this.intake.takeGardenCrop(market, good, units));
    // After the gathered clay is in, the farms dig what the stock still lacks (clayPits.ts).
    supplyRuralClay(
      (cellId, marketId) => this.getCollectionBurgId(cellId, marketId, collectionBurgs),
      (marketId, burgId, goodId, units) => this.intake.addRuralOutput(marketId, burgId, goodId, units)
    );

    const cheese = getGoods().find(good => good.name === "Cheese" && isGoodEnabled(good));
    if (cheese) for (const market of getMarkets()) settleHomeCheese(market, cheese.i);
    settleCellFreshFood(this.network, this.intake, index.freshFood, monthIndex);

    for (const [marketId, totalsByState] of index.food) {
      for (const totalsByCollectionBurg of totalsByState.values()) {
        for (const [collectionBurgId, totals] of totalsByCollectionBurg) {
          for (const [goodId, monthlyTotals] of totals) {
            this.intake.addRuralOutput(marketId, collectionBurgId, goodId, monthlyTotals[monthIndex]);
          }
        }
      }
    }
  }

  /** Rebuild rural market totals after an editor changes market territories or source data. */
  invalidateRuralProductionCache(): void {
    this.ruralProductionIndex = null;
    invalidateTextileDemandCache();
  }

  // getRuralProductionContributions() bakes in getModifiers(), which can key off
  // state/religion/culture/zone (not just cultureType/biome). Those only change via
  // conquest, conversion, migration, or zone edits, none of which call
  // invalidateRuralProductionCache() today, so such a multiplier would stay stale
  // until the next quarterly rebuild. Harmless while every good's multipliers key
  // only on cultureType/biome (static per cell) — revisit if that changes.
  private buildRuralProductionIndex(populationSnapshotPeriod: string): RuralProductionIndex {
    const index: RuralProductionIndex = {
      populationSnapshotPeriod,
      standard: new Map(),
      food: new Map(),
      woodByCell: new Map(),
      buildingTimberByMarket: new Map(),
      freshFood: []
    };
    const { cells } = getWorldContext().pack;
    const markets = getMarkets();
    const marketCellColumn = getMarketCellColumn();
    const marketIds = new Set(markets.map(market => market.i));
    const collectionBurgsByMarket = this.getCollectionBurgsByMarket();
    const biomeProduction = Goods.getBiomesProduction();
    const populationRate = Math.max(1, getWorldContext().populationRate ?? 1);

    for (const cellId of cells.i) {
      const marketId = marketCellColumn[cellId];
      if (!marketId || !marketIds.has(marketId)) continue;
      const collectionBurgId = this.getCollectionBurgId(cellId, marketId, collectionBurgsByMarket);
      if ((cells.h?.[cellId] ?? 0) >= 20 && (cells.pop?.[cellId] ?? 0) > 0) {
        const recipe = getHousingRecipe({
          cultureType: getWorldContext().pack.cultures?.[cells.culture?.[cellId] ?? 0]?.type,
          hasQuarryAccess: true,
          highFantasy: false,
          brickAvailable: true
        });
        const timber =
          ((cells.pop[cellId] * populationRate) / 1000) *
          RURAL_BUILDING_TIMBER_PER_1000_RESIDENTS_ANNUAL *
          getHouseTimberShare(recipe);
        index.buildingTimberByMarket.set(marketId, (index.buildingTimberByMarket.get(marketId) ?? 0) + timber);
      }

      for (const contribution of getRuralProductionContributions(cellId, biomeProduction, {
        excludeLiveAnimals: true
      })) {
        const good = Goods.get(contribution.goodId);
        if (!good || !isGoodEnabled(good) || contribution.amount <= 0) continue;
        // stapleFood (Grain in v1) is produced/consumed by the Food Ledger's own quarterly/monthly
        // pipeline (foodProduction.ts / foodLedgerConsumption.ts) instead of this generic path.
        if (good.tags.includes("stapleFood")) continue;

        if (good.name === "Wood") {
          const entries = index.woodByCell.get(cellId) ?? [];
          entries.push({ marketId, collectionBurgId, goodId: good.i, amount: contribution.amount });
          index.woodByCell.set(cellId, entries);
          continue;
        }

        if (getFreshFoodProfile(good)) {
          index.freshFood.push({
            cellId,
            marketId,
            collectionBurgId,
            goodId: good.i,
            monthlyUnits: Array.from(
              { length: 12 },
              (_, monthIndex) => contribution.amount * getSeasonalFoodProductionMultiplier(good, cellId, monthIndex + 1)
            )
          });
          continue;
        }

        if (good.tags.includes("food")) {
          const stateId = cells.state?.[cellId] ?? 0;
          const totalsByState = index.food.get(marketId) ?? new Map<number, Map<number, Map<number, number[]>>>();
          const totalsByCollectionBurg = totalsByState.get(stateId) ?? new Map<number, Map<number, number[]>>();
          const totals = totalsByCollectionBurg.get(collectionBurgId) ?? new Map<number, number[]>();
          const monthlyTotals = totals.get(good.i) ?? Array.from({ length: 12 }, () => 0);
          for (let month = 1; month <= 12; month++) {
            monthlyTotals[month - 1] += contribution.amount * getSeasonalFoodProductionMultiplier(good, cellId, month);
          }
          totals.set(good.i, monthlyTotals);
          totalsByCollectionBurg.set(collectionBurgId, totals);
          totalsByState.set(stateId, totalsByCollectionBurg);
          index.food.set(marketId, totalsByState);
          continue;
        }

        this.addRuralGoodTotal(index.standard, marketId, collectionBurgId, good.i, contribution.amount);
      }
    }

    this.ruralProductionIndex = index;
    return index;
  }

  /**
   * Rural population changes continuously under the demographics simulation, so a
   * topology cache cannot be permanent. Refreshing at the quarterly food-ledger
   * cadence bounds that drift while reducing the normal 12 monthly cell scans to
   * four snapshots per simulated year.
   */
  private getRuralPopulationSnapshotPeriod(): string {
    const month = getSimulationMonth();
    const year = getSimulationYear();
    return `${year}:${Math.floor((month - 1) / 3)}`;
  }

  private applyRuralTotals(totalsByMarket: RuralTotalsByMarket): void {
    for (const [marketId, totalsByCollectionBurg] of totalsByMarket) {
      for (const [collectionBurgId, totals] of totalsByCollectionBurg) {
        for (const [goodId, amount] of totals) this.intake.addRuralOutput(marketId, collectionBurgId, goodId, amount);
      }
    }
  }

  private addRuralGoodTotal(
    totalsByMarket: RuralTotalsByMarket,
    marketId: number,
    collectionBurgId: number,
    goodId: number,
    amount: number
  ): void {
    const totalsByCollectionBurg = totalsByMarket.get(marketId) ?? new Map<number, MarketGoodTotals>();
    const totals = totalsByCollectionBurg.get(collectionBurgId) ?? new Map<number, number>();
    totals.set(goodId, (totals.get(goodId) ?? 0) + amount);
    totalsByCollectionBurg.set(collectionBurgId, totals);
    totalsByMarket.set(marketId, totalsByCollectionBurg);
  }

  /** Valid Burg depots grouped by the market they physically serve. */
  private getCollectionBurgsByMarket(): Map<number, Burg[]> {
    const byMarket = new Map<number, Burg[]>();
    for (const burg of getWorldContext().pack.burgs) {
      if (!burg.i || burg.removed || !burg.market) continue;
      const burgs = byMarket.get(burg.market) ?? [];
      burgs.push(burg);
      byMarket.set(burg.market, burgs);
    }
    return byMarket;
  }

  /**
   * Rural output is collected at the closest active Burg in the same market.
   * A missing depot deliberately returns 0: the canonical market stock still increases and
   * reconciliation later places it at the market center once the topology has a Burg again.
   */
  private getCollectionBurgId(cellId: number, marketId: number, burgsByMarket: ReadonlyMap<number, Burg[]>): number {
    const burgs = burgsByMarket.get(marketId);
    if (!burgs?.length) return 0;

    const point = getWorldContext().pack.cells.p?.[cellId];
    if (!point) {
      const market = this.network.marketById[marketId];
      return burgs.find(burg => burg.i === market?.centerBurgId)?.i ?? burgs[0].i!;
    }

    let closest = burgs[0];
    let closestDistance = Math.hypot((closest.x ?? 0) - point[0], (closest.y ?? 0) - point[1]);
    for (const burg of burgs.slice(1)) {
      const distance = Math.hypot((burg.x ?? 0) - point[0], (burg.y ?? 0) - point[1]);
      if (distance < closestDistance || (distance === closestDistance && burg.i! < closest.i!)) {
        closest = burg;
        closestDistance = distance;
      }
    }
    return closest.i!;
  }
}
