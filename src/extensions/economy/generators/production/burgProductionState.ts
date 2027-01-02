import { getGoodCellColumn, getStrategicProcurementOrders, getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getTownWorkCapacity } from "../bodyReserve";
import { type ConstructionOperation, getConstructionProductivityMultiplier } from "../constructionEmployment";
import {
  calibratedReserveFactor,
  getAnnualLotsPerTownPerson,
  getCalibratedMonthlyLots,
  getGoodDemandCalibration
} from "../craftDemandCalibration";
import { laborPeople } from "../craftScale";
import { isMadeToOrder } from "../firearmSupply";
import { getMonthlyHouseholdContainerDemand } from "../foodProcessingLedger";
import { hasForestGlasshouses } from "../forestGlasshouses";
import { hasForestTarKilns } from "../forestTarKilns";
import { Goods, getDemandTargets, isGoodEnabled } from "../goods-generator";
import { Markets } from "../markets-generator";
import type { Market } from "../marketTypes";
import { MerchantYardMaterials } from "../merchantYardMaterials";
import { MetallurgWork } from "../metallurgWork";
import { isMineSuppliedGoodName } from "../mineralResources";
import { getModifiers, MAX_BONUS_PRODUCTION } from "../production-utils";
import type { ProductionRecord } from "../productionRecordTypes";
import {
  getSmithingProductProgram,
  SMITHING_PRODUCT_GOOD_NAMES,
  type SmithingProductProgram
} from "../smithingProductProgram";
import type { LaborMarket } from "../strategicLaborMarkets";
import { getStrategicProductionDemandByGood, type StrategicProductionDemand } from "../strategicProductionDemand";
import { getTextileMarketOrders } from "../textileDemand";
import { HOUSEHOLD_GARMENT_NAMES } from "../textileRecipeContracts";
import {
  getMonthlySoapPotashFloor,
  getMonthlyTownSoapFloor,
  isTownSoapEnabled,
  isTownSoapGood,
  SOFT_SOAP,
  WHITE_SOAP
} from "../townSoap";
import { TransportAssetOrders } from "../transportAssetOrders";
import { getTownPotterShare } from "../villageKilns";
import { calculateDemandCoverage, scaleDemandTargets } from "./demandCoverage";
import { recordBurgShelf } from "./householdPurchases";
import { burgProductionEndObserver } from "./productionObservers";
import type { ProductionStages } from "./productionStages";
import type { BurgProductionState, ProductionIndex } from "./productionTypes";

export const BONUS_URBAN_PRODUCTION = 1;

/** Share of the Tools a town could not forge that its smiths mend instead (urban-craft-staffing.md §6.2, provisional). */
export const SMITH_REPAIR_SHARE = 0.3;

export function createBurgProductionState(
  stages: ProductionStages,
  burg: Burg,
  market: Market,
  index: ProductionIndex,
  strategicLaborMarket: LaborMarket | undefined,
  constructionOperation: ConstructionOperation | undefined,
  workforce: number
): BurgProductionState {
  const population = rn(burg.population || 0, 2);
  const inventory: number[] = [];
  const demandTargets = scaleDemandTargets(getDemandTargets(population), index);
  const demandCoverage = calculateDemandCoverage(inventory, index.demandCoverageByGood);
  const records: ProductionRecord[] = [];
  const smithingProgramByGood = new Map<string, SmithingProductProgram>();
  if (burg.i) {
    for (const goodName of SMITHING_PRODUCT_GOOD_NAMES) {
      const program = getSmithingProductProgram(burg.i, goodName);
      if (program) smithingProgramByGood.set(goodName, program);
    }
  }

  const good = Goods.get(getGoodCellColumn()[burg.cell]);
  if (good && isGoodEnabled(good) && !isMineSuppliedGoodName(good.name)) {
    const modifier = getModifiers(good, burg.cell);
    // No lower clamp (matches the rural counterpart, getCellProduction in production-utils.ts):
    // burg.population is the raw pre-scaling population score (~0.05-20, the same unit
    // burgGroups.ts's getDefaultGroups() thresholds use — e.g. fort: max 1, village: 0.1-2), so a MIN
    // floor here would give every hamlet/village/fort the same flat bonus regardless of how far
    // below that floor its actual size is. See docs/analytics/urban-resource-bonus-rebalance.md.
    const bonus = Math.min(population * BONUS_URBAN_PRODUCTION, MAX_BONUS_PRODUCTION);
    // Dynamic stand-in for the old static `burg.shanty` flag: an underdeveloped Burg's
    // buildingStock throttles its own local-bonus output (docs/plan/
    // urban-construction-industry.md §3.3, decision §7.1-2a). 1 (no penalty) for Burgs
    // without a construction operation yet.
    const localBonus = bonus * modifier * getConstructionProductivityMultiplier(constructionOperation);
    if (localBonus > 0) {
      inventory[good.i] = (inventory[good.i] || 0) + localBonus;
      records.push({ goodId: good.i, units: rn(localBonus, 2) });
      recordBurgShelf("burgShelfMade", good.i, localBonus, market.i, burg.i);
    }
  }

  const workCapacity = getTownWorkCapacity(burg);

  return {
    burg,
    market,
    population,
    workforce: workforce * workCapacity,
    workCapacity,
    undoneLots: new Map(),
    demandTargets,
    inventory,
    demandCoverage,
    records,
    ingredientCosts: 0,
    activeGoalGoodId: null,
    smithingProgramByGood,
    strategicLaborMarket,
    strategicDemandByGood: getCombinedStrategicDemand(market.i),
    ...buildRemainingCalibratedLots(stages, burg, population, index, market.i)
  };
}

/**
 * Seeds this cycle's per-good calibrated lot targets (docs/plan/craft-demand-calibration.md
 * §3.5). Empty unless applyCalibration is on. Only goods with a demand calibration row are
 * tracked — every other good keeps runWorkerLoop()'s pre-PR-3, uncapped batching behavior.
 */
export function buildRemainingCalibratedLots(
  stages: ProductionStages,
  burg: Burg,
  population: number,
  index: ProductionIndex,
  marketId: number
): Pick<BurgProductionState, "remainingCalibratedLots" | "orderedCalibratedLots" | "calibratedTargetTrace"> {
  const remainingCalibratedLots = new Map<number, number>();
  const orderedCalibratedLots = new Map<number, number>();
  // Observation only: the floor before the reserve throttle, and the throttle.
  const calibratedTargetTrace = burgProductionEndObserver ? new Map<number, [number, number]>() : undefined;
  if (!getEconomyCalibrationState().applyCalibration)
    return { remainingCalibratedLots, orderedCalibratedLots, calibratedTargetTrace };

  // A cartwright's order is made on top of the authored floor: Harnesses' floor covers only the
  // cavalry's, so the smiths could not make the fittings the carts went without (§10.12).
  const transportMaterialDemand = TransportAssetOrders.getMaterialDemandByGood(marketId);
  // So are the State's own orders for the goods the military ledger counts (Arms, Arrows,
  // Harnesses, Bullets): the authored floor of a town's workshops fell far short of a large
  // army's (port-freight-queue-and-warehouses.md §10.18, §10.22). The demand is net of the goods
  // already in the market, so the burgs of one market do not each make the whole order.
  const militaryDemand = MetallurgWork.getProductionDemandByGood(marketId);
  const militaryOrder = (goodId: number): number => militaryDemand.get(goodId)?.outstandingUnits ?? 0;
  // And so are the shipwrights' procurement orders for the goods that count them (Nails, Ropes,
  // Sails, Tar): a household floor would otherwise cap a yard's rigging and caulking at the
  // town's own use (urban-craft-staffing.md §10.2).
  const procurementDemand = getStrategicProductionDemandByGood(getStrategicProcurementOrders(), marketId);
  const procurementOrder = (goodId: number): number => procurementDemand.get(goodId)?.outstandingUnits ?? 0;
  // The merchants' yards have no orders: what their hulls need and the market lacks is made as
  // the cartwrights' fittings are (merchant-yard-material-supply.md §4).
  const yardShortfall = MerchantYardMaterials.getShortfallByGood(marketId);
  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  const laborPeopleBurg = laborPeople(population, populationRate);
  const port = Boolean(burg.port);
  const capital = Boolean(burg.capital);
  const marketLaborPeople = laborPeople(stages.getUrbanPopulationOfMarket(marketId), populationRate);
  const market = Markets.get(marketId);
  for (const good of index.productiveGoods) {
    const row = getGoodDemandCalibration(good.name);
    if (!row) {
      if (isMadeToOrder(good.name)) {
        const ordered =
          militaryOrder(good.i) +
          procurementOrder(good.i) +
          (marketLaborPeople > 0
            ? ((market?.merchantOrderLots?.[good.i] ?? 0) * laborPeopleBurg) / marketLaborPeople
            : 0);
        remainingCalibratedLots.set(good.i, ordered);
        if (ordered > 0) orderedCalibratedLots.set(good.i, ordered);
      }
      continue;
    }
    // Pine-forest kilns burn the market's Tar, the shipyards' and cartwrights' orders included
    // (forest-tar-kilns.md §3.4).
    if (good.name === "Tar" && hasForestTarKilns(market)) continue;
    // Without the town soap need, soap is made by profit as an uncalibrated good.
    if ((row.floorFromTownSoap || row.floorFromSoapPotash) && !isTownSoapEnabled()) continue;
    let lots = getCalibratedMonthlyLots({ goodName: good.name, laborPeopleBurg, port, capital, market });
    // Forest glasshouses make an inland market's Glass; its town glaziers keep the finishing work.
    // Port towns keep their glasshouses, as Venice and Barcelona melted plant soda ash shipped in.
    if (good.name === "Glass" && !port && hasForestGlasshouses(market)) lots = 0;
    // A per-head floor stops when the market already holds months of it; orders do not.
    if (row.annualLotsPerPerson != null) {
      let marketLots = (marketLaborPeople * (getAnnualLotsPerTownPerson(row, market) ?? 0)) / 12;
      // Casks follow what the market's households drink, shared by the towns' people (§12 item 20).
      if (row.floorFromHouseholdDrinks && market && marketLaborPeople > 0) {
        const key = `${marketId}:${good.i}`;
        let floor = stages.householdContainerLots.get(key);
        if (floor === undefined) {
          floor = getMonthlyHouseholdContainerDemand(market, good);
          stages.householdContainerLots.set(key, floor);
        }
        marketLots = floor;
        lots = (marketLots * laborPeopleBurg) / marketLaborPeople;
      }
      // Soap follows the towns' soap need, soft soap also the white the market cannot make.
      if (row.floorFromTownSoap && market && marketLaborPeople > 0 && isTownSoapGood(good.name)) {
        const key = `${marketId}:${good.i}`;
        let floor = stages.householdContainerLots.get(key);
        if (floor === undefined) {
          const whiteSoap = index.goods.find(candidate => candidate.name === WHITE_SOAP);
          floor = getMonthlyTownSoapFloor(market, good.name, whiteSoap);
          stages.householdContainerLots.set(key, floor);
        }
        marketLots = floor;
        lots = (marketLots * laborPeopleBurg) / marketLaborPeople;
      }
      // Potash follows what the market's soft soap floor boils (town-soap.md §3.5).
      if (row.floorFromSoapPotash && market && marketLaborPeople > 0) {
        const key = `${marketId}:${good.i}`;
        let floor = stages.householdContainerLots.get(key);
        if (floor === undefined) {
          const softSoap = index.goods.find(candidate => candidate.name === SOFT_SOAP);
          const whiteSoap = index.goods.find(candidate => candidate.name === WHITE_SOAP);
          floor = getMonthlySoapPotashFloor(market, softSoap, whiteSoap, good.i);
          stages.householdContainerLots.set(key, floor);
        }
        marketLots = floor;
        lots = (marketLots * laborPeopleBurg) / marketLaborPeople;
      }
      // The farm families buy off the same shelf what they cannot make at home: with the townsfolk's own wardrobes and
      // blankets for a floor, they took half of what the towns made (docs/analytics/wool-cloth-stock-20261229.md,
      // docs/analytics/town-blankets-20261229.md).
      const garment = HOUSEHOLD_GARMENT_NAMES.has(good.name);
      if (market && marketLaborPeople > 0 && (garment || good.name === "Wool Blankets")) {
        const orders = getTextileMarketOrders(market);
        const ordered = garment ? orders.wardrobes : orders.blankets;
        if (ordered > marketLots) {
          marketLots = ordered;
          lots = (marketLots * laborPeopleBurg) / marketLaborPeople;
        }
      }
      // The village kilns have fired their part of the month's ware (villageKilns.ts): the town potters make the rest,
      // braked by the stock as it stood before it.
      let stock = market?.goods[good.i]?.stock ?? 0;
      if (good.name === "Ceramics") {
        lots *= getTownPotterShare(market);
        stock = Math.max(0, stock - (market?.villageKilns?.townLots ?? 0));
      }
      const reserve = calibratedReserveFactor(stock, marketLots);
      calibratedTargetTrace?.set(good.i, [lots, reserve]);
      lots *= reserve;
    } else if (lots > 0) {
      // Apply the same 3-month reserve throttle to fixture-based calibrated goods (e.g. Paper, Lime)
      // so recipe-derived goods do not accumulate unboundedly when downstream demand is tiny.
      const marketLots = getCalibratedMonthlyLots({
        goodName: good.name,
        laborPeopleBurg: marketLaborPeople,
        port,
        capital,
        market
      });
      const reserve = calibratedReserveFactor(market?.goods[good.i]?.stock ?? 0, marketLots);
      calibratedTargetTrace?.set(good.i, [lots, reserve]);
      lots *= reserve;
    }
    // Merchants' orders for short markets elsewhere, shared by the market's towns by their hands
    // (docs/plan/merchant-production-orders.md §2.3).
    const merchantOrder =
      marketLaborPeople > 0 ? ((market?.merchantOrderLots?.[good.i] ?? 0) * laborPeopleBurg) / marketLaborPeople : 0;
    const ordered =
      merchantOrder +
      (transportMaterialDemand.get(good.i) ?? 0) +
      (yardShortfall.get(good.i) ?? 0) +
      (row.provenances.includes("militaryLedger") ? militaryOrder(good.i) : 0) +
      (row.provenances.includes("strategicOrder") ? procurementOrder(good.i) : 0);
    remainingCalibratedLots.set(good.i, Math.max(0, lots) + ordered);
    if (ordered > 0) orderedCalibratedLots.set(good.i, ordered);
  }
  return { remainingCalibratedLots, orderedCalibratedLots, calibratedTargetTrace };
}

/**
 * Public Metallurg orders and import procurement share one production-priority seam. Generic
 * production remains the sole owner of worker allocation, recipes, and material purchasing.
 */
export function getCombinedStrategicDemand(marketId: number): Map<number, StrategicProductionDemand> {
  const combined = new Map(getStrategicProductionDemandByGood(getStrategicProcurementOrders(), marketId));
  for (const demand of MetallurgWork.getProductionDemandByGood(marketId).values()) {
    const existing = combined.get(demand.goodId);
    if (existing) {
      existing.outstandingUnits += demand.outstandingUnits;
      existing.priorityCycles = Math.max(existing.priorityCycles, demand.priorityCycles);
    } else {
      combined.set(demand.goodId, { ...demand });
    }
  }
  // Fittings the cartwrights went without are made to their order
  // (port-freight-queue-and-warehouses.md §10.12).
  // So are the materials the merchants' yards lack (merchant-yard-material-supply.md §4).
  for (const source of [
    TransportAssetOrders.getMaterialDemandByGood(marketId),
    MerchantYardMaterials.getShortfallByGood(marketId)
  ]) {
    for (const [goodId, units] of source) {
      const existing = combined.get(goodId);
      if (existing) existing.outstandingUnits += units;
      else combined.set(goodId, { goodId, outstandingUnits: units, priorityCycles: 1 });
    }
  }
  // The orders for Tar go to the market's kilns where it has them (forest-tar-kilns.md §3.4).
  if (hasForestTarKilns(Markets.get(marketId)))
    for (const goodId of combined.keys()) if (Goods.get(goodId)?.name === "Tar") combined.delete(goodId);
  return combined;
}
