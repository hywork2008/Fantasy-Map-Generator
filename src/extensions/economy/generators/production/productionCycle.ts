import {
  getConstructionOperations,
  getCraftDomainEmploymentRecords,
  getCraftEmploymentRecords,
  getDeals,
  getGoods,
  getMarkets,
  getSimulationMonth,
  getSimulationYear,
  getStrategicLaborMarkets,
  getStrategicProcurementOrders,
  getWorldContext,
  setCraftDomainEmploymentRecords,
  setCraftEmploymentRecords,
  setDeals,
  setStrategicLaborMarkets
} from "@/extensions/economy/economyContext";
import { withFrozenClimateInputs } from "@/generators/climateInputScope";
import { yieldToHost } from "@/simulation/ports";
import { settleArmsTheft } from "../armsTheft";
import { settleCollectionHeirs } from "../artCollections";
import { reviewExtractionCrews } from "../basicEmployment";
import { syncBurgMarketLedgers } from "../burgMarketLedgers";
import { reanchorBurgWorks } from "../burgWorksMarkets";
import { settleByproductExport } from "../byproductExport";
import { Caravans } from "../caravans";
import { settleCharacterCollectionSales } from "../collectionSales";
import { ConstructionOperations } from "../constructionEmployment";
import { settleCourtPainters } from "../courtPainters";
import { getBasicWorkersByBurg, getChildLabourEquivalent } from "../craftWorkforce";
import { settleCropResiduePreparation } from "../cropResidueSettlement";
import { ExportStaging } from "../exportStaging";
import { holdFarmIronwareBudgets } from "../farmIronwareBudget";
import { refreshAleHouseholdDemand, settleFoodProcessingHouseholds } from "../foodProcessingLedger";
import { type Good, Goods, isGoodEnabled } from "../goods-generator";
import type { CraftDomainEmploymentRecord } from "../guildKnowledgeTypes";
import { withGrazingAllocationCache } from "../husbandry";
import { settleIronwareBuyers } from "../ironwareBuyers";
import { settleIronwareHouseholds } from "../ironwareHouseholds";
import { harvestLivestockForage, settleLivestockFeed } from "../livestockFeed";
import { scheduleLivestockFeedPeriods } from "../livestockFeedSchedule";
import { spendLordPurses } from "../lordHouseholds";
import { settleLordsDues } from "../lordsDues";
import { beginFlowCycleCapture, recordFlowCycleEnd } from "../marketFlowDiagnostics";
import { settleMarketMaintenance } from "../marketMaintenance";
import { allocateMarketProcurementBudgets } from "../marketProcurementBudget";
import { Markets } from "../markets-generator";
import { MerchantTradeCapital } from "../merchantTradeCapital";
import { MerchantTransportAssets } from "../merchantTransportAssets";
import { MetallurgWork } from "../metallurgWork";
import { MilitaryResources } from "../militaryResources";
import { settleMilling } from "../millCapacity";
import { MineOperations } from "../mineOperations";
import { Minting } from "../minting";
import { OverseasRelations } from "../overseasRelations";
import { beginPortProductionCycle } from "../portWarehouses";
import type { ProductionModule } from "../production-generator";
import { QuarryOperations } from "../quarryOperations";
import { SaltLogistics } from "../saltLogistics";
import { settleSaltpeterImport } from "../saltpeterImport";
import { RIGHT_HOLDERS, type SettlementEntry, type SettlementRunContext } from "../settlementSteps";
import { type SlaughterResult, settleSlaughter } from "../slaughter";
import { SmelterOperations } from "../smelterOperations";
import { SmithingWorkshopAccounting } from "../smithingWorkshopLedger";
import { type LaborMarket, reconcileStrategicLaborMarkets } from "../strategicLaborMarkets";
import {
  settleTextileHouseholdDemand,
  withTextileDemandCycleCache,
  withTextileOrdersCache,
  withTextileOrdersCacheAsync
} from "../textileDemand";
import { TradeSecurity } from "../tradeSecurity";
import { TransportAssetOrders } from "../transportAssetOrders";
import { settleVillageKilns } from "../villageKilns";
import { refreshMillPlans } from "../villageMills";
import { VolcanicOperations } from "../volcanicOperations";
import { settleWinterSlaughter } from "../winterSlaughterSettlement";
import { recordWoolHerdPrices } from "../woolHerdBalance";
import { settlePomaceWineMarketProcessing } from "./pomaceWine";
import type { ProductionCycle } from "./productionTypes";
import { craftDomainKey, parseCraftDomainKey } from "./workerLoop";

/** Days between production cycles, for the port warehouses' building clock. */
export const PORT_CYCLE_DAYS = 30;

/** What PRODUCTION_CYCLE_STEPS share: the module running the cycle, and what the start steps build. */
export type ProductionCycleContext = SettlementRunContext & {
  readonly production: ProductionModule;
  readonly isCancelled: () => boolean;
  readonly onProgress: (completed: number, total: number) => void;
  readonly frameBudgetMs: number;
  readonly skipGlobalTrade: boolean;
  /** Filled by the start steps; every field is set before the burg loop reads it. */
  readonly cycle: Partial<ProductionCycle> & {
    craftObservationsByBurg: ProductionCycle["craftObservationsByBurg"];
    nonStapleGoods?: Good[];
    strategicLaborMarkets?: LaborMarket[];
  };
  slaughter?: SlaughterResult;
};

export function newProductionCycleContext(
  production: ProductionModule,
  options: Partial<
    Pick<
      ProductionCycleContext,
      "trace" | "isCancelled" | "onProgress" | "frameBudgetMs" | "skipGlobalTrade" | "aroundSyncStep"
    >
  > = {}
): ProductionCycleContext {
  return {
    production,
    trace: options.trace ?? false,
    isCancelled: options.isCancelled ?? (() => false),
    onProgress: options.onProgress ?? (() => undefined),
    frameBudgetMs: options.frameBudgetMs ?? 8,
    skipGlobalTrade: options.skipGlobalTrade ?? false,
    aroundSyncStep: options.aroundSyncStep,
    cycle: { craftObservationsByBurg: new Map() }
  };
}

export const built = (context: ProductionCycleContext): ProductionCycle => context.cycle as ProductionCycle;

export type CycleEntry = SettlementEntry<ProductionCycleContext>;

/** The burg loop for the Preparing economy pass: yields to the host between batches of burgs. */
export async function runBurgLoopIncrementally(c: ProductionCycleContext): Promise<boolean> {
  const cycle = built(c);
  const total = cycle.sortedBurgs.length;
  let completed = 0;
  c.onProgress(0, total);
  const startedAt = performance.now();
  let lastLogAt = startedAt;
  const log = () =>
    console.log(
      `[Preparing economy] produceForBurg ${completed}/${total}: ${Math.round(performance.now() - startedAt)} ms`
    );
  while (completed < total) {
    if (c.isCancelled()) {
      log();
      return false;
    }
    const frameStart = performance.now();
    // produce() holds the textile demand aggregates for the whole cycle; here they and the climate caches'
    // validation are held for one synchronous batch only, since the map may change while the batch yields. The
    // textile orders stay held for the whole loop (runAsync's scope), as in the synchronous path, so both paths
    // plan the same production; a regeneration during a yield cancels the loop instead.
    withFrozenClimateInputs(() =>
      withTextileDemandCycleCache(() => {
        do {
          c.production.produceForBurg(cycle.sortedBurgs[completed], cycle);
          completed++;
        } while (completed < total && performance.now() - frameStart < c.frameBudgetMs);
      })
    );
    c.onProgress(completed, total);
    if (completed < total && performance.now() - lastLogAt >= 1000) {
      log();
      lastLogAt = performance.now();
    }
    if (completed < total) await yieldToHost();
  }
  log();
  return !c.isCancelled();
}

/**
 * One production cycle, in order: start (rural output, mines, salt, ledgers, prices, the production index and the
 * budgets the burg loop reads), the burg loop, then finish (slaughter, global trade, household demand, ledgers).
 * Production.produce() runs it synchronously; Production.produceIncrementally() runs the same list for the
 * Preparing economy pass, yielding in the burg loop, global trade and caravan spawning.
 */
export const PRODUCTION_CYCLE_STEPS: readonly CycleEntry[] = [
  {
    id: "startCycle",
    tick: "production:startCycle",
    steps: [
      { id: "resetCycleCaches", run: c => c.production.resetCycleCaches() },
      { id: "scheduleLivestockFeedPeriods", run: () => scheduleLivestockFeedPeriods(0) },
      // Cleared here (start of cycle) rather than after Taxes.collectTaxes() so the previous
      // cycle's deals stay visible to transaction-history UI (markets-overview.ts,
      // market-deals-overview.ts, production-overview.ts) for the whole ~30-day interval between
      // cycles, instead of for ~0ms (docs/temp/profits.md decision #1).
      { id: "setDeals", run: () => setDeals([]) },
      // Loaded maps restore goods/markets before the singleton lookup caches are rebuilt.
      // Rural Wood and mine supply both write through those caches.
      { id: "Goods.sync", run: () => Goods.sync() },
      { id: "Markets.syncForProductionCycle", run: () => Markets.syncForProductionCycle() },
      // A0 flow diagnostics: retail stock before rural/burg production this cycle.
      { id: "beginFlowCycleCapture", run: () => beginFlowCycleCapture() },
      {
        id: "SmithingWorkshopAccounting.beginProductionCycle",
        run: () => SmithingWorkshopAccounting.beginProductionCycle()
      },
      {
        id: "Markets.collectRuralProduction",
        moves: ["goods", "market", "ruralHousehold"],
        tick: "production:rural",
        run: () => Markets.collectRuralProduction()
      },
      {
        id: "harvestLivestockForage",
        moves: ["goods", "market", "ruralHousehold"],
        tick: "production:forageHarvest",
        run: () => withGrazingAllocationCache(() => harvestLivestockForage())
      },
      {
        id: "settleCropResiduePreparation",
        tick: "production:cropResidues",
        run: () => settleCropResiduePreparation()
      },
      {
        id: "minesSmelters",
        tick: "production:minesSmelters",
        steps: [
          {
            id: "MineOperations.reanchorOperations",
            run: () => {
              if (MineOperations.reanchorOperations()) SmelterOperations.generate();
            }
          },
          {
            // Monthly, not with the year: a mine that cut its crew for a glut hired again a year late
            // (docs/plan/iron-distribution.md §5 J-1.6 step 2).
            id: "reviewExtractionCrews",
            run: () => reviewExtractionCrews(getSimulationYear() * 12 + getSimulationMonth())
          },
          {
            id: "MineOperations.produceMonth",
            moves: ["goods", "market", "urbanHousehold", ...RIGHT_HOLDERS],
            run: () => MineOperations.produceMonth()
          },
          {
            id: "SmelterOperations.produceMonth",
            moves: ["goods", "market", "urbanHousehold", ...RIGHT_HOLDERS],
            run: () => SmelterOperations.produceMonth()
          }
        ]
      },
      {
        id: "quarryAshConstruction",
        tick: "production:quarryAshConstruction",
        steps: [
          { id: "reanchorBurgWorks", run: () => reanchorBurgWorks() },
          {
            id: "QuarryOperations.produceMonth",
            moves: ["goods", "market", "urbanHousehold", ...RIGHT_HOLDERS],
            run: () => QuarryOperations.produceMonth()
          },
          {
            id: "VolcanicOperations.produceMonth",
            moves: ["goods", "market", "urbanHousehold", ...RIGHT_HOLDERS],
            run: () => VolcanicOperations.produceMonth()
          },
          {
            id: "ConstructionOperations.produceMonth",
            // The town's households buy the materials: firewood from the farms, the rest from the market.
            // The town treasury pays the builders' wages into its households.
            moves: ["goods", "market", "burg", "urbanHousehold", "ruralHousehold"],
            // Its own tick, so the money-flow audits count the builders' wages apart (gdpAccounts.ts).
            tick: "production:construction",
            run: () => ConstructionOperations.produceMonth()
          }
        ]
      },
      // Salt is neither generic rural output nor a discretionary utilities demand. State saltworks
      // produce, wholesale-dispatch, and retail household supply it before processors price recipes.
      {
        id: "SaltLogistics.settleMonth",
        moves: ["goods", "market", "urbanHousehold", "ruralHousehold", ...RIGHT_HOLDERS],
        tick: "production:saltLogistics",
        run: c => {
          c.cycle.saltWorkersByBurg = SaltLogistics.settleMonth();
        }
      },
      {
        id: "settleWinterSlaughter",
        moves: ["goods", "market", "ruralHousehold"],
        tick: "production:winterSlaughter",
        run: () => settleWinterSlaughter()
      },
      {
        id: "monthlyLedgers",
        tick: "production:monthlyLedgers",
        steps: [
          {
            id: "Minting.settleMonthly",
            moves: ["goods", "market", "state", "urbanHousehold", "ruralHousehold"],
            run: () => Minting.settleMonthly()
          },
          {
            id: "MilitaryResources.settleMonthly",
            // The State buys the supplies: firewood and consigned hay from the farms, the rest from the market.
            moves: ["goods", "market", "state", "ruralHousehold"],
            run: () => MilitaryResources.settleMonthly()
          },
          { id: "TradeSecurity.settleMonthly", moves: ["state"], run: () => TradeSecurity.settleMonthly() },
          {
            id: "OverseasRelations.settleMonthly",
            moves: ["state", "goods"],
            run: () => OverseasRelations.settleMonthly()
          }
        ]
      },
      {
        id: "MetallurgWork.stageStateMilitaryMaterials",
        moves: ["goods"],
        tick: "production:militaryMaterialStaging",
        run: () => MetallurgWork.stageStateMilitaryMaterials()
      },
      {
        id: "pricesAndLabor",
        tick: "production:pricesAndLabor",
        steps: [
          // goods: the first pricing of a new world fills the start-line stock (startLineStock.ts).
          {
            id: "Markets.initializeMarketPrices",
            moves: ["goods"],
            run: () => Markets.initializeMarketPrices()
          },
          // The month's wool price, for the flocks' target (woolHerdBalance.ts).
          { id: "recordWoolHerdPrices", run: () => recordWoolHerdPrices() },
          // Idle hulls move to waiting cargo before hull orders read the sea shortfall.
          {
            id: "beginPortProductionCycle",
            moves: ["tradeCapital", "urbanHousehold"],
            run: () => beginPortProductionCycle(PORT_CYCLE_DAYS)
          },
          {
            id: "TransportAssetOrders.beginProductionCycle",
            moves: ["goods", "market", "tradeCapital", "urbanHousehold", "ruralHousehold"],
            run: () => TransportAssetOrders.beginProductionCycle()
          },
          { id: "refreshAleHouseholdDemand", run: () => refreshAleHouseholdDemand() }
        ]
      },
      // After the prices and before the purchase budgets and the burg loop, as the towns' own potters sell theirs.
      {
        id: "settleVillageKilns",
        moves: ["goods", "market", "ruralHousehold"],
        tick: "production:villageKilns",
        run: () => settleVillageKilns()
      },
      // stapleFood (Grain) production and Burg demand are owned by the Food Ledger's own
      // quarterly/monthly pipeline (foodProduction.ts / foodLedgerConsumption.ts), not by the
      // generic worker-production / demand-fulfillment loops built from this index.
      {
        id: "filterNonStapleGoods",
        run: c => {
          c.cycle.nonStapleGoods = getGoods().filter(good => isGoodEnabled(good) && !good.tags.includes("stapleFood"));
        }
      },
      {
        id: "buildProductionIndex",
        tick: "production:buildIndex",
        run: c => {
          c.cycle.index = c.production.buildProductionIndex(c.cycle.nonStapleGoods!);
        }
      },
      {
        id: "reconcileStrategicLaborMarkets",
        tick: "production:strategicLabor",
        run: c => {
          c.cycle.strategicLaborMarkets = reconcileStrategicLaborMarkets(
            {
              markets: getMarkets(),
              burgs: getWorldContext().pack.burgs,
              goods: c.cycle.index!.goods,
              orders: getStrategicProcurementOrders()
            },
            getStrategicLaborMarkets()
          );
        }
      },
      { id: "setStrategicLaborMarkets", run: c => setStrategicLaborMarkets(c.cycle.strategicLaborMarkets!) },
      {
        id: "indexStrategicLaborMarkets",
        run: c => {
          c.cycle.strategicLaborMarketById = new Map(
            c.cycle.strategicLaborMarkets!.map(laborMarket => [laborMarket.marketId, laborMarket])
          );
        }
      },
      {
        id: "sortBurgs",
        run: c => {
          c.cycle.sortedBurgs = getWorldContext()
            .pack.burgs.filter(burg => burg.i && !burg.removed)
            .sort((a, b) => a.population! - b.population!);
        }
      },
      {
        id: "indexConstructionOperations",
        run: c => {
          c.cycle.constructionOperationByBurg = new Map(
            getConstructionOperations().map(operation => [operation.burgId, operation])
          );
        }
      },
      {
        id: "indexCraftEmployment",
        run: c => {
          c.cycle.craftWorkersByBurg = new Map(
            getCraftEmploymentRecords().map(record => [record.burgId, record.workers])
          );
        }
      },
      {
        id: "getBasicWorkersByBurg",
        run: c => {
          c.cycle.basicWorkersByBurg = getBasicWorkersByBurg(getWorldContext().pack.burgs);
        }
      },
      {
        id: "getChildLabourEquivalent",
        run: c => {
          c.cycle.childLabourEquivalent = getChildLabourEquivalent();
        }
      },
      {
        id: "indexCraftDomainEmployment",
        run: c => {
          c.cycle.craftDomainWorkersByKey = new Map(
            getCraftDomainEmploymentRecords().map(record => [
              craftDomainKey(record.burgId, record.domain),
              record.workers
            ])
          );
        }
      },
      // Purchase budgets must exist before the Burg loop; otherwise first-cycle production
      // would still depend on whichever Burg happens to run first after a legacy load.
      {
        id: "MerchantTradeCapital.ensureAllMarkets",
        moves: ["market", "tradeCapital", "burg"],
        tick: "production:merchantPurchaseCapital",
        run: () => MerchantTradeCapital.ensureAllMarkets()
      },
      // What a market owes its towns for consigned goods that have sold comes before new purchases,
      // shared pro-rata with rural payables due this month so carryover craft payables never drain
      // quarter-day grain or farm-good repayments ahead of payOutMarketSurplus(). The second
      // settlement of the month runs after household demand (monthlySettlement.ts).
      {
        id: "Markets.settleCraftConsignments",
        moves: ["market", "burg"],
        tick: "production:craftConsignments",
        run: () => Markets.settleCraftConsignments({ shareCashWithRuralPayables: true })
      },
      {
        id: "allocateMarketProcurementBudgets",
        run: c => {
          c.cycle.saleBudgetByBurg = allocateMarketProcurementBudgets(c.cycle.sortedBurgs!, getMarkets());
        }
      },
      // Flour has to exist before the burg loop bakes Bread. The draw is the tradeable
      // surplus only, so this month's household grain reserve is still in the ledger.
      {
        id: "settleMilling",
        moves: ["granary", "goods", "market", ...RIGHT_HOLDERS],
        tick: "production:milling",
        // The mills follow the settings and the years before they grind (grain-milling-methods.md §20).
        run: () => {
          refreshMillPlans();
          settleMilling();
        }
      },
      // Lords' households buy at their seat towns before the towns' own demand (docs/plan/lords-share.md §2.3).
      // Rent and tithe reach the lords and the church before the lords' households spend (lords-share.md §2.2).
      {
        id: "settleLordsDues",
        moves: ["ruralHousehold", ...RIGHT_HOLDERS],
        tick: "production:lordsDues",
        run: () => settleLordsDues()
      },
      {
        id: "spendLordPurses",
        moves: ["lordPurse", "urbanHousehold", "market", "goods", "granary"],
        tick: "production:lordHouseholds",
        run: () => withGrazingAllocationCache(() => spendLordPurses())
      },
      // The collections of the dead and of lost holdings pass on before anyone sells (docs/plan/art-collections.md §3).
      { id: "settleCollectionHeirs", moves: [], tick: "production:collections", run: () => settleCollectionHeirs() },
      {
        id: "settleCourtPainters",
        moves: ["state", "character"],
        tick: "production:collections",
        run: () => settleCourtPainters()
      },
      {
        id: "settleCharacterCollectionSales",
        moves: ["market", "character", "goods"],
        tick: "production:collections",
        run: () => settleCharacterCollectionSales()
      }
    ]
  },
  {
    id: "burgLoop",
    moves: ["burg", "market", "state", "guild", "character", "urbanHousehold", "goods", "granary"],
    tick: "production:burgLoop",
    // Each market's textile orders are planned once for the whole loop (withTextileOrdersCache), in both paths.
    run: c => {
      const cycle = built(c);
      withTextileOrdersCache(() => {
        for (const burg of cycle.sortedBurgs) c.production.produceForBurg(burg, cycle);
      });
    },
    runAsync: c => withTextileOrdersCacheAsync(() => runBurgLoopIncrementally(c))
  },
  {
    id: "finishCycle",
    tick: "production:finishCycle",
    steps: [
      // Craft has had its turn at live animals (rennet, preserved food, the old tallow legs).
      // What is still walking is slaughtered before households buy it as a live head.
      {
        id: "settleSlaughter",
        moves: ["goods", "market", "urbanHousehold", "ruralHousehold"],
        tick: "production:slaughter",
        run: c => {
          c.slaughter = settleSlaughter();
        }
      },
      // Phase D: ensure merchant trade capital, then once per map seed inherited export-warehouse
      // stock (pre-start merchant inventory) before this cycle's global trade books more lots.
      // ensureAllMarkets ran in startCycle too; it only seeds a market that has no treasury yet, so
      // this second call covers a market that got none during the Burg loop (a no-op otherwise).
      {
        id: "merchantPrep",
        tick: "production:merchantPrep",
        steps: [
          {
            id: "MerchantTradeCapital.ensureAllMarkets",
            moves: ["market", "tradeCapital", "burg"],
            run: () => MerchantTradeCapital.ensureAllMarkets()
          },
          {
            id: "ExportStaging.seedInheritedExportWarehouseIfNeeded",
            moves: ["goods", "market", "tradeCapital"],
            // Seeding moves stock and capital only, so the routes are validated once for the whole pass.
            run: () =>
              Markets.withFrozenTradeRoutes(() =>
                ExportStaging.seedInheritedExportWarehouseIfNeeded((from, to, good) =>
                  Markets.getShippableTradeRoute(from, to, good)
                )
              )
          }
        ]
      },
      {
        id: "settlePomaceWineMarketProcessing",
        moves: ["goods"],
        tick: "production:pomaceWine",
        run: () => {
          for (const market of getMarkets()) settlePomaceWineMarketProcessing(market);
        }
      },
      // skipGlobalTrade: only the Preparing economy pass, when the user defers trade-route generation.
      {
        id: "Markets.runGlobalTrade",
        moves: ["market", "tradeCapital", "tradeEscrow", "urbanHousehold", "goods"],
        tick: "production:globalTrade",
        when: c => !c.skipGlobalTrade,
        run: () => Markets.runGlobalTrade(),
        runAsync: c =>
          Markets.runGlobalTradeIncrementally({ isCancelled: c.isCancelled, frameBudgetMs: c.frameBudgetMs })
      },
      {
        id: "Caravans.spawnFromDeals",
        // Departing cargo pays its carriers: towns and importing or exporting markets (carrier-freight-payment.md F2).
        moves: ["granary", "goods", "tradeCapital", "urbanHousehold", "market", "burg"],
        tick: "production:spawnCaravans",
        when: c => !c.skipGlobalTrade,
        run: () => Caravans.spawnFromDeals(getDeals()),
        runAsync: c =>
          Caravans.spawnFromDealsIncrementally(getDeals(), {
            isCancelled: c.isCancelled,
            frameBudgetMs: c.frameBudgetMs
          })
      },
      {
        id: "settleByproductExport",
        moves: ["goods", "market"],
        tick: "production:byproductExport",
        cancelCheckBefore: true,
        run: () => settleByproductExport()
      },
      {
        id: "settleSaltpeterImport",
        moves: ["goods"],
        tick: "production:saltpeterImport",
        run: () => settleSaltpeterImport()
      },
      {
        id: "settleLivestockFeed",
        moves: ["goods", "granary", "market", "ruralHousehold"],
        tick: "production:livestockFeed",
        run: () => settleLivestockFeed()
      },
      // Before the footwear: the farm families keep the month's money for their tools, nails and pots.
      {
        id: "holdFarmIronwareBudgets",
        moves: ["ruralHousehold"],
        tick: "production:farmIronwareBudget",
        run: () => holdFarmIronwareBudgets()
      },
      {
        id: "fillBurgsDemand",
        moves: ["goods", "market", "burg", "ruralHousehold"],
        tick: "production:fillDemand",
        run: c => c.production.fillBurgsDemand(built(c).sortedBurgs, built(c).index)
      },
      {
        id: "settleMarketMaintenance",
        moves: ["market", "urbanHousehold"],
        tick: "production:marketMaintenance",
        run: () => settleMarketMaintenance()
      },
      { id: "settleArmsTheft", moves: ["goods"], tick: "production:armsTheft", run: () => settleArmsTheft() },
      {
        id: "syncLedgers",
        tick: "production:syncLedgers",
        steps: [
          { id: "syncBurgMarketLedgers", run: () => syncBurgMarketLedgers() },
          // Garments are durable household purchases, not an ordinary Burg utility input. Settle their
          // market-wide (urban + rural) replacement demand after this cycle's production and trade.
          {
            id: "settleTextileHouseholdDemand",
            moves: ["goods", "market", "urbanHousehold", "ruralHousehold"],
            tick: "production:householdTextiles",
            run: c =>
              settleTextileHouseholdDemand((burgId, points) =>
                c.production.recordServiceEmployment(built(c), burgId, "textiles", points)
              )
          },
          // The farm families pay for their part (`householdGoodsPayment` countryside), the towns too with "pay";
          // otherwise the towns' treasuries may pay for the consigned goods their households took (`freeGoodsTownPayment`).
          {
            id: "settleFoodProcessingHouseholds",
            moves: ["goods", "market", "burg", "urbanHousehold", "ruralHousehold"],
            run: () => settleFoodProcessingHouseholds()
          },
          // Households replace their cauldrons and hearth iron from the rural wallet (docs/plan/iron-uses-1300.md §7.5).
          // The town and the state buy the nails and horseshoes their works wear out (same §7.5).
          // The parishes buy their village churches' lead from the tithe (mineral-earth-composition.md §13).
          {
            id: "settleIronwareHouseholds",
            moves: ["goods", "market", "urbanHousehold", "ruralHousehold", "lordPurse"],
            run: () => settleIronwareHouseholds()
          },
          {
            id: "settleIronwareBuyers",
            moves: ["goods", "market", "burg", "ruralHousehold", "state"],
            run: () => settleIronwareBuyers()
          },
          {
            id: "recordCarcassAndBreadWork",
            run: c => c.production.recordCarcassAndBreadWork(built(c), c.slaughter!)
          },
          // A0: record market×good demand / production estimate / trade / end stock for the year rollup.
          { id: "recordFlowCycleEnd", run: () => recordFlowCycleEnd() },
          // After enough flow samples, grow land fleets toward measured annual export slots.
          {
            id: "MerchantTransportAssets.topUpFleetsFromExportDemand",
            run: () => MerchantTransportAssets.topUpFleetsFromExportDemand()
          },
          {
            id: "setCraftEmploymentRecords",
            run: c =>
              setCraftEmploymentRecords(
                Array.from(built(c).craftWorkersByBurg.entries())
                  .filter(([, workers]) => workers > 0)
                  .map(([burgId, workers]) => ({ burgId, workers }))
              )
          },
          {
            id: "setCraftDomainEmploymentRecords",
            run: c => {
              const records: CraftDomainEmploymentRecord[] = [];
              for (const [key, workers] of built(c).craftDomainWorkersByKey) {
                if (workers <= 0) continue;
                const [burgId, domain] = parseCraftDomainKey(key);
                records.push({ burgId, domain, workers });
              }
              setCraftDomainEmploymentRecords(records);
            }
          }
        ]
      }
    ]
  }
];
