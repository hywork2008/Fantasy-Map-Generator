import {
  getApi,
  getGoods,
  getMarkets,
  getMineOperations,
  getMineralDeposits,
  getSmelterOperations,
  getWorldContext,
  setSmelterOperations
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getExtractionObserver, type SmelterMonthObservation } from "./extractionObserver";
import { getFellableWood, harvestWood } from "./forestStock";
import { Goods, hasLegacyCharcoalValue, isGoodEnabled } from "./goods-generator";
import { getGoodUnitsPerTon } from "./goodUnits";
import { getGuildBonus } from "./guildKnowledge";
import { Markets } from "./markets-generator";
import { getIngotGoodName, type MineralDeposit, ORE_COMMODITIES, type OreCommodity } from "./mineralResources";
import { SMELTER_EMPLOYMENT_BASE_PEOPLE, type SmelterOperation } from "./smelterOperationsTypes";
import { MARKET_SMELTING_STOCK_SHARE, type SmelterOreBid, SmelterOreDemand } from "./smelterOreDemand";

export type { SmelterOperation } from "./smelterOperationsTypes";
export {
  GUILD_SITE_KNOWLEDGE_CAP_PEOPLE,
  getSmelterEmploymentPeople,
  SMELTER_EMPLOYMENT_BASE_PEOPLE,
  SMELTER_EMPLOYMENT_PEOPLE_PER_ANNUAL_TON
} from "./smelterOperationsTypes";

import { setStateCash } from "./accounts";
import { getMarketPriceLevel } from "./currencySufficiency";
import { getMarketValue, settleExtractionPayment } from "./extractionPayments";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Good } from "./goodsGeneratorTypes";
import {
  EXTRACTION_UNSOLD_PRICE_RATIO,
  getExtractionCrewPeople,
  getHiringPriceRatio,
  getHiringShareAtPrices,
  getMarketPriceRatio,
  getStockMonths,
  getStockMonthsHiringShare,
  getWorkedYields,
  getWorksStateId,
  type HiringPrice,
  MODERN_ALLOY_COMMODITIES,
  recordHiringPrices,
  recordStockDemand
} from "./mineOperations";
import { nominal } from "./moneyScale";

const DEFAULT_SMELTING_YIELD = 0.8;
const DEFAULT_SECURITY_INVESTMENT = 0;
/**
 * Medieval ore reduction requires charcoal both as furnace fuel and as the reducing agent. Per
 * tonne of ore: precious-metal ore is counted in kg (goodUnits.ts), the furnace still in tonnes.
 * Silver keeps it: a sack a kg of silver ore, about the wood of smelting its lead (0.7-1.0 sacks a kg of
 * silver) and refining it. So do gold and the modern alloy ores, which have no 1300 sources
 * (docs/plan/charcoal-value-1300.md §4.3.1). A map still pricing Charcoal at its old 3 burns it for every ore.
 */
const LEGACY_CHARCOAL_PER_ORE_TON = 1;
const CHARCOAL_SACK_KG = 50;
/**
 * Bloomery iron: about 5.3 kg of charcoal a kilogram of iron at Byrkeknott, 1408-09 (Tudeley 1329-54: about 7.8),
 * 106 sacks of 50 kg a tonne of iron (docs/plan/charcoal-value-1300.md §2.2, Decision 14A).
 */
export const IRON_CHARCOAL_SACKS_PER_INGOT_TON = (5.3 * 1000) / CHARCOAL_SACK_KG;

/**
 * Charcoal sacks a tonne of metal burns in its furnaces (docs/plan/charcoal-value-1300.md §2.3, §4.3.1,
 * Decision 16A). Copper: 25 t, between Falun (20-30 t, 1640-80) and Mansfeld (about 39 t, 1510), the
 * roasting, matte smelting and refining of sulphide ore. Tin: about 3 t in the blowing house (Pryce, 1778).
 * Lead: the bole and the ore hearth burned about 1.7 t of wood, not charcoal; counted as the 7 sacks that
 * wood makes, since the furnace burns its Wood as Charcoal (ensureCharcoalReserve).
 */
const CHARCOAL_SACKS_PER_METAL_TON: Readonly<Partial<Record<string, number>>> = {
  iron: IRON_CHARCOAL_SACKS_PER_INGOT_TON,
  copper: (25 * 1000) / CHARCOAL_SACK_KG,
  tin: (3 * 1000) / CHARCOAL_SACK_KG,
  lead: 7
};

/** Charcoal sacks a tonne of the commodity's ore burns. */
export function getCharcoalPerOreTon(commodity: string): number {
  const perMetalTon = CHARCOAL_SACKS_PER_METAL_TON[commodity];
  if (perMetalTon === undefined || hasLegacyCharcoalValue()) return LEGACY_CHARCOAL_PER_ORE_TON;
  return perMetalTon * DEFAULT_SMELTING_YIELD;
}

/** Charcoal sacks a tonne of a furnace's mixed ores burns, weighted by each ore's capacity. */
function getMixedCharcoalPerOreTon(yields: readonly { commodity: string; annualCapacityTons: number }[]): number {
  let tons = 0;
  let sacks = 0;
  for (const yieldInfo of yields) {
    if (!(yieldInfo.annualCapacityTons > 0)) continue;
    tons += yieldInfo.annualCapacityTons;
    sacks += yieldInfo.annualCapacityTons * getCharcoalPerOreTon(yieldInfo.commodity);
  }
  return tons > 0 ? sacks / tons : LEGACY_CHARCOAL_PER_ORE_TON;
}
/** Gangue and furnace waste retained locally after each tonne of ore is processed. */
const SLAG_PER_ORE_TON = 0.25;
const CHARCOAL_GOOD_NAME = "charcoal";
const SLAG_GOOD_NAME = "slag";
const BASE_THEFT_RISK = 0.008;
const SECURITY_UPKEEP_BASE = 0.1;
const SECURITY_UPKEEP_PER_ANNUAL_TON = 0.01;
const FRONTIER_WILDERNESS = 0;
const FRONTIER_OUTPOST = 1;
const FRONTIER_SETTLEMENT = 2;
const FRONTIER_INCORPORATED = 3;
/** How much toolsInvestmentStock=1 (IndustrialTechInvestment) raises processingFactor. */
const SMELTER_TECH_BONUS_MAX = 0.3;
/** Base workforce points for furnace tending, hauling, and charcoal handling. */
const REQUIRED_WORKERS_BASE = 0.5;
/**
 * Additional workforce points per annual tonne of geological capacity. Deposit capacity is far
 * larger than a single small burg's initial labour pool, so this must stay below mine staffing
 * scale or unprocessed Ore permanently accumulates while Ingots remain unavailable.
 */
const REQUIRED_WORKERS_PER_ANNUAL_TON = 0.0025;

/** An unfinished State military order that needs a particular refined Ingot. */
export interface StateMilitaryIngotShortage {
  stateId: number;
  ingotGoodId: number;
  requestedIngotUnits: number;
}

/** Charcoal that must be available at a specific State-owned smelter market. */
export interface SmelterFuelProcurementDemand {
  stateId: number;
  destinationMarketId: number;
  goodId: number;
  requestedUnits: number;
}

/**
 * Headcount needed to run a smelter's processing at full capacity. Reused by
 * `produceMonth()` (as `workerFactor`'s denominator) and by the annual Burg-anchored
 * employment reconciliation in `basicEmployment.ts` (docs/plan/urban-employment-demand.md §3.2).
 */
export function getSmelterRequiredWorkers(smelter: Pick<SmelterOperation, "annualCapacityTons">): number {
  return REQUIRED_WORKERS_BASE + smelter.annualCapacityTons * REQUIRED_WORKERS_PER_ANNUAL_TON;
}

/**
 * Iron a bloomery hearth makes in a year, with its bellows driven by a waterwheel and by hand or foot
 * (docs/plan/iron-distribution.md §5 J-1.6 step 2, option W1a): a hand- or foot-blown bloomery made about 2 t;
 * from about 1300 the larger water-blown hearths of the Lake District made 12–15 t (Cumbria Industries; King,
 * "How iron was made 1500–1700"). Most English iron of c.1300 came from hearths without water power, which made
 * the same iron by building more hearths and treading more bellows.
 */
const WATER_BLOWN_HEARTH_IRON_TONS = 13.5;
const FOOT_BLOWN_HEARTH_IRON_TONS = 2;
/** People working one bloomery hearth: Tudeley (Kent, 1329–1354) employed four smiths at its furnace. */
const BLOOMERY_HEARTH_CREW_PEOPLE = 4;
/** `waterPower` of a site with neither a river nor a haven (`selectSite()`): all its hearths are foot-blown. */
const NO_WATER_POWER = 0.4;

/**
 * Share of a furnace's hearths blown by a waterwheel: 1 on a river, 0 off river and haven, between them at a
 * haven (`selectSite()`'s 1, 0.75 and 0.4). Undefined (a fixture without a site) is a river site.
 */
export function getWaterBlownHearthShare(smelter: Partial<Pick<SmelterOperation, "waterPower">>): number {
  const waterPower = smelter.waterPower ?? 1;
  return Math.max(0, Math.min(1, (waterPower - NO_WATER_POWER) / (1 - NO_WATER_POWER)));
}

/**
 * People who work the hearths that smelt a furnace's iron ore (option W1a): the hearths its year of iron takes,
 * water- and foot-blown by its site (`getWaterBlownHearthShare()`), times a hearth's crew.
 */
export function getIronHearthPeople(
  smelter: Pick<SmelterOperation, "annualCapacityTons" | "smeltingYield"> &
    Partial<Pick<SmelterOperation, "burgId" | "waterPower">>,
  deposit: Pick<MineralDeposit, "yields"> | undefined
): number {
  const oreYields = getSmelterWorkedYields(smelter, deposit).filter(yieldInfo =>
    (ORE_COMMODITIES as readonly string[]).includes(yieldInfo.commodity)
  );
  const totalOre = oreYields.reduce((sum, yieldInfo) => sum + yieldInfo.annualCapacityTons, 0);
  const iron = oreYields.find(yieldInfo => yieldInfo.commodity === "iron");
  if (!iron || !(totalOre > 0)) return 0;
  const ironTons =
    getSmelterWorkedCapacityTons(smelter, deposit) * (iron.annualCapacityTons / totalOre) * smelter.smeltingYield;
  const water = getWaterBlownHearthShare(smelter);
  const hearths = ironTons * (water / WATER_BLOWN_HEARTH_IRON_TONS + (1 - water) / FOOT_BLOWN_HEARTH_IRON_TONS);
  return hearths * BLOOMERY_HEARTH_CREW_PEOPLE;
}

/**
 * Real-people crew of a smelter. Its iron is worked by hearths (`getIronHearthPeople()`, docs/plan/
 * iron-distribution.md §5 J-1.6 step 2, option W1a); its other ores by the same rule as a mine's
 * (`getMineEmploymentPeople`): as many people as the value it adds to them pays for. Never fewer than a furnace
 * crew (`SMELTER_EMPLOYMENT_BASE_PEOPLE`). At base prices copper, tin and lead ingots are worth less than their
 * ore and charcoal, so those smelters keep the bare crew (docs/plan/farm-labour-calibration.md §14).
 */
export function getSmelterCrewPeople(
  smelter: Pick<SmelterOperation, "annualCapacityTons" | "smeltingYield"> &
    Partial<Pick<SmelterOperation, "burgId" | "waterPower">>,
  deposit: Pick<MineralDeposit, "yields"> | undefined
): number {
  const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
  const charcoal = goodsByName.get(CHARCOAL_GOOD_NAME);
  const oreYields = getSmelterWorkedYields(smelter, deposit).filter(yieldInfo =>
    (ORE_COMMODITIES as readonly string[]).includes(yieldInfo.commodity)
  );
  const totalOre = oreYields.reduce((sum, yieldInfo) => sum + yieldInfo.annualCapacityTons, 0);
  let annualValueAdded = 0;
  for (const yieldInfo of oreYields) {
    const commodity = yieldInfo.commodity as OreCommodity;
    // Iron is counted by its hearths below.
    if (commodity === "iron") continue;
    const ore = goodsByName.get(`${commodity} ore`);
    const ingot = goodsByName.get(getIngotGoodName(commodity));
    // Precious-metal ore at coin value: the furnace crew does not grow with the metal's worth.
    if (!ore || !ingot || !(totalOre > 0) || getGoodUnitsPerTon(ore) !== 1) continue;
    const perOreTon =
      smelter.smeltingYield * ingot.value - ore.value - getCharcoalPerOreTon(commodity) * (charcoal?.value ?? 0);
    annualValueAdded +=
      getSmelterWorkedCapacityTons(smelter, deposit) * (yieldInfo.annualCapacityTons / totalOre) * perOreTon;
  }
  return Math.max(
    SMELTER_EMPLOYMENT_BASE_PEOPLE,
    getExtractionCrewPeople(annualValueAdded) + getIronHearthPeople(smelter, deposit)
  );
}

/**
 * The yields of its deposit a furnace smelts apart (`getWorkedYields()`, by the State of its town): a laterite's
 * nickel and a chromite's chromium stay unparted until that State adopts `ALLOY_SEPARATION_TECHNOLOGY`. Without a
 * town, all of them.
 */
function getSmelterWorkedYields(
  smelter: Partial<Pick<SmelterOperation, "burgId">>,
  deposit: Pick<MineralDeposit, "yields"> | undefined
): readonly MineralDeposit["yields"][number][] {
  const yields = deposit?.yields ?? [];
  return smelter.burgId === undefined ? yields : getWorkedYields(yields, getWorksStateId(smelter.burgId));
}

/**
 * The part of a furnace's capacity (`annualCapacityTons`, built for all its deposit's ores) that smelts the ores it
 * works apart (`getSmelterWorkedYields()`). The ore it leaves unparted takes none: a chromite's iron is a third of
 * its ore, so a furnace that gave the chromium's share to the iron would bid for three times its mine's iron ore
 * (docs/plan/iron-supply.md §26.23).
 */
export function getSmelterWorkedCapacityTons(
  smelter: Pick<SmelterOperation, "annualCapacityTons"> & Partial<Pick<SmelterOperation, "burgId">>,
  deposit: Pick<MineralDeposit, "yields"> | undefined
): number {
  const isOre = (yieldInfo: { commodity: string }) =>
    (ORE_COMMODITIES as readonly string[]).includes(yieldInfo.commodity);
  const allOre = (deposit?.yields ?? [])
    .filter(isOre)
    .reduce((sum, yieldInfo) => sum + yieldInfo.annualCapacityTons, 0);
  if (!(allOre > 0)) return smelter.annualCapacityTons;
  const workedOre = getSmelterWorkedYields(smelter, deposit)
    .filter(isOre)
    .reduce((sum, yieldInfo) => sum + yieldInfo.annualCapacityTons, 0);
  return smelter.annualCapacityTons * (workedOre / allOre);
}

/**
 * Ingots a furnace hires its crew for by their price, not by the months of them its market holds: the silver and gold
 * mines were worked for their precious metal, the lead and copper beside it a by-product, and the mint takes the
 * bullion at its coin value however much the market holds, while the wool trade's silver piles where it sells above
 * it (docs/plan/mineral-earth-composition.md §12, Decision 15C).
 */
const PRICE_HIRED_ORE_COMMODITIES: ReadonlySet<string> = new Set(["silver", "gold"]);

/**
 * The ingots a furnace hires its crew for, weighted by the ingot value it smelts (in units, as a mine's
 * `getMineHiringPrices()`: silver and gold by the kg), at its market's prices this month.
 */
export function getSmelterHiringPrices(
  smelter: Pick<SmelterOperation, "marketId"> & Partial<Pick<SmelterOperation, "burgId">>,
  deposit: Pick<MineralDeposit, "yields"> | undefined
): HiringPrice[] {
  const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
  const prices: HiringPrice[] = [];
  for (const yieldInfo of getSmelterWorkedYields(smelter, deposit)) {
    if (!(ORE_COMMODITIES as readonly string[]).includes(yieldInfo.commodity)) continue;
    const ingot = goodsByName.get(getIngotGoodName(yieldInfo.commodity as OreCommodity));
    if (!ingot || !isGoodEnabled(ingot) || !(ingot.value > 0)) continue;
    prices.push({
      goodId: ingot.i,
      weight: yieldInfo.annualCapacityTons * ingot.value * getGoodUnitsPerTon(ingot),
      ratio: getMarketPriceRatio(smelter.marketId, ingot),
      ...(PRICE_HIRED_ORE_COMMODITIES.has(yieldInfo.commodity) ? { byPrice: true } : {})
    });
  }
  return prices;
}

/**
 * Share of its crew a furnace keeps hired at its market's ingot prices: price ÷ base value, weighted by the
 * ingot value it smelts, between `MINE_MIN_HIRING_SHARE` and 1, the same rule as a mine's
 * (`getMineHiringShare()`, docs/plan/iron-supply.md §26.7), at the mean price of the months it recorded
 * (`getHiringPriceRatio()`, §26.11). An ingot that does not sell at all (`EXTRACTION_UNSOLD_PRICE_RATIO`) adds
 * nothing, and a furnace none of whose ingots sell stands idle. The furnace's output scales with its crew
 * (`getProcessingFactor()`), so a crew cut at a low price cuts the ingots it pours.
 */
export function getSmelterPriceHiringShare(
  smelter: Pick<SmelterOperation, "marketId" | "priceRatioMonths"> & Partial<Pick<SmelterOperation, "burgId">>,
  deposit: Pick<MineralDeposit, "yields"> | undefined
): number {
  return getHiringShareAtPrices(smelter, getSmelterHiringPrices(smelter, deposit));
}

/**
 * Share of its crew a furnace keeps hired. With `smelterHiringBasis` `stockMonths` (docs/plan/iron-supply.md
 * §26.13): by the months of demand its market holds in each ingot it smelts (`getStockMonths()`), weighted
 * by the ingot value it smelts (`getStockMonthsHiringShare()`); its silver and gold by their price (Decision 15C). The
 * price of ingots follows the units sold, not
 * the stock, so hiring by price kept the crews of the big piling markets and cut those of the small markets that
 * fed the far ones (§26.12). With `price`: `getSmelterPriceHiringShare()` (§26.8).
 */
export function getSmelterHiringShare(
  smelter: Pick<SmelterOperation, "marketId" | "priceRatioMonths" | "stockDemandMonths"> &
    Partial<Pick<SmelterOperation, "burgId">>,
  deposit: Pick<MineralDeposit, "yields"> | undefined
): number {
  const settings = getMarketSettings();
  if (settings.smelterHiringBasis === "price") return getSmelterPriceHiringShare(smelter, deposit);
  const prices = getSmelterHiringPrices(smelter, deposit);
  let base = 0;
  let kept = 0;
  for (const price of prices) {
    base += price.weight;
    if (price.byPrice) {
      const ratio = getHiringPriceRatio(smelter.priceRatioMonths, price.goodId, price.ratio);
      kept += ratio <= EXTRACTION_UNSOLD_PRICE_RATIO ? 0 : price.weight * Math.min(1, ratio);
      continue;
    }
    kept +=
      price.weight *
      getStockMonthsHiringShare(
        getStockMonths(smelter, price.goodId),
        settings.smelterHiringStockMonths,
        settings.smelterHiringFloorStockMonths
      );
  }
  return base > 0 ? kept / base : 1;
}

/** Creates one independently sited smelter for each active metal mine and settles monthly refining. */
export class SmelterOperationsModule {
  generate(): void {
    const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
    const previousByDeposit = new Map(getSmelterOperations().map(operation => [operation.depositId, operation]));
    const operations: SmelterOperation[] = [];

    for (const mine of getMineOperations()) {
      const deposit = depositsById.get(mine.depositId);
      if (!mine.active || !deposit || deposit.exhausted || !this.hasMetalOre(deposit.yields)) continue;

      const site = this.selectSite(deposit.cell);
      const burgId = this.findNearestBurgId(site.cell, mine.marketId);
      if (!burgId) continue;

      const previous = previousByDeposit.get(deposit.i);
      const relocated = previous !== undefined && (previous.marketId !== mine.marketId || previous.burgId !== burgId);
      const annualCapacityTons = this.getAnnualCapacity(deposit.yields);
      operations.push({
        i: operations.length + 1,
        depositId: deposit.i,
        cell: site.cell,
        burgId,
        marketId: mine.marketId,
        waterPower: site.waterPower,
        fuelAccess: site.fuelAccess,
        technology: previous?.technology ?? mine.technology,
        toolsInvestmentStock: previous?.toolsInvestmentStock ?? 0,
        // The ingots piled at the works stay its own when its town or market changes (regeneration-balance.md §4.2).
        ...(previous?.heldIngots ? { heldIngots: previous.heldIngots } : {}),
        // A furnace that stays put keeps the prices it has hired at; a moved one starts from its new market's.
        ...(previous?.priceRatioMonths && !relocated ? { priceRatioMonths: previous.priceRatioMonths } : {}),
        ...(previous?.stockDemandMonths && !relocated ? { stockDemandMonths: previous.stockDemandMonths } : {}),
        smeltingYield: previous?.smeltingYield ?? DEFAULT_SMELTING_YIELD,
        annualCapacityTons,
        // A newly built or relocated smelter staffs up immediately; annual reconciliation
        // (basicEmployment.ts) pulls this back down toward the Burg's actually-available
        // adults over subsequent years. Keep the previous crew only while the site stays put.
        workers: previous && !relocated ? previous.workers : getSmelterRequiredWorkers({ annualCapacityTons }),
        securityInvestment: previous?.securityInvestment ?? DEFAULT_SECURITY_INVESTMENT,
        lastSecurityUpkeep: 0,
        lastTheftLoss: 0,
        lastTheftRisk: 0,
        active: true
      });
    }

    setSmelterOperations(operations);
    this.recordOreDemand();
  }

  clear(): void {
    setSmelterOperations([]);
    SmelterOreDemand.clear();
  }

  /**
   * Converts State military Ingot shortages into local Charcoal reserve targets at the smelters
   * that can refine the corresponding Ore. This is intentionally demand-limited: an idle iron
   * district receives fuel for the current military gap, not an arbitrary fill of its geological
   * capacity. The reserve accounts for `MARKET_SMELTING_STOCK_SHARE`, which keeps half of a
   * market's fuel stock available to ordinary users while the furnace operates.
   */
  getStateMilitaryFuelDemands(
    shortages: readonly StateMilitaryIngotShortage[]
  ): readonly SmelterFuelProcurementDemand[] {
    const goodsById = new Map(getGoods().map(good => [good.i, good]));
    const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
    const charcoal = getGoods().find(good => good.name.toLowerCase() === CHARCOAL_GOOD_NAME);
    if (!charcoal) return [];

    const shortagesByCommodity = new Map<string, number>();
    for (const shortage of shortages) {
      if (!(shortage.requestedIngotUnits > 0)) continue;
      const ingot = goodsById.get(shortage.ingotGoodId);
      const commodity = ingot && this.getCommodityForIngot(ingot.name);
      if (!commodity) continue;
      const key = `${shortage.stateId}:${commodity}`;
      const requestedTons = shortage.requestedIngotUnits / getGoodUnitsPerTon(ingot);
      shortagesByCommodity.set(key, (shortagesByCommodity.get(key) ?? 0) + requestedTons);
    }

    const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
    const marketsById = new Map(getMarkets().map(market => [market.i, market]));
    const requiredOreByMarket = new Map<number, { stateId: number; tons: number; charcoal: number }>();
    const { burgs } = getWorldContext().pack;

    for (const [key, requestedIngotTons] of shortagesByCommodity) {
      const separator = key.indexOf(":");
      const stateId = Number(key.slice(0, separator));
      const commodity = key.slice(separator + 1) as OreCommodity;
      const ore = goodsByName.get(`${commodity} ore`);
      if (!ore) continue;
      const eligibleSmelters = getSmelterOperations().flatMap(smelter => {
        const deposit = depositsById.get(smelter.depositId);
        const market = marketsById.get(smelter.marketId);
        const yieldInfo = getSmelterWorkedYields(smelter, deposit).find(
          yieldCandidate => yieldCandidate.commodity === commodity
        );
        if (
          !smelter.active ||
          !deposit ||
          !market ||
          !yieldInfo ||
          burgs[smelter.burgId]?.state !== stateId ||
          !((market.goods[ore.i]?.stock ?? 0) > 0)
        ) {
          return [];
        }
        const monthlyOreCapacity = this.getMonthlyOreCapacity(smelter, deposit, yieldInfo);
        return monthlyOreCapacity > 0 ? [{ smelter, monthlyOreCapacity }] : [];
      });
      const totalOreCapacity = eligibleSmelters.reduce((sum, entry) => sum + entry.monthlyOreCapacity, 0);
      if (!(totalOreCapacity > 0)) continue;

      const weightedYield =
        eligibleSmelters.reduce((sum, entry) => sum + entry.monthlyOreCapacity * entry.smelter.smeltingYield, 0) /
        totalOreCapacity;
      const oreNeeded = requestedIngotTons / Math.max(0.0001, weightedYield);
      const plannedOre = Math.min(oreNeeded, totalOreCapacity);
      for (const entry of eligibleSmelters) {
        const allocatedOre = plannedOre * (entry.monthlyOreCapacity / totalOreCapacity);
        const charcoalSacks = allocatedOre * getCharcoalPerOreTon(commodity);
        const existing = requiredOreByMarket.get(entry.smelter.marketId);
        if (existing) {
          existing.tons += allocatedOre;
          existing.charcoal += charcoalSacks;
        } else
          requiredOreByMarket.set(entry.smelter.marketId, { stateId, tons: allocatedOre, charcoal: charcoalSacks });
      }
    }

    return Array.from(requiredOreByMarket, ([destinationMarketId, requirement]) => {
      const market = marketsById.get(destinationMarketId)!;
      const availableFuel = market.goods[charcoal.i]?.stock ?? 0;
      const targetFuelStock = requirement.charcoal / MARKET_SMELTING_STOCK_SHARE;
      return {
        stateId: requirement.stateId,
        destinationMarketId,
        goodId: charcoal.i,
        requestedUnits: Math.max(0, targetFuelStock - availableFuel)
      };
    }).filter(demand => demand.requestedUnits > 0.0001);
  }

  /** Converts each metal Ore's retained local-market stock into its matching Ingot. */
  produceMonth(): void {
    const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
    const minesByDeposit = new Map(getMineOperations().map(operation => [operation.depositId, operation]));
    const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));

    for (const smelter of getSmelterOperations()) {
      if (!smelter.active) continue;
      const prices = getSmelterHiringPrices(smelter, depositsById.get(smelter.depositId));
      recordHiringPrices(smelter, prices);
      recordStockDemand(
        smelter,
        prices.map(price => price.goodId)
      );
    }

    const observe = getExtractionObserver()?.smelter;
    for (const smelter of getSmelterOperations()) {
      smelter.lastSecurityUpkeep = 0;
      smelter.lastTheftLoss = 0;
      smelter.lastTheftRisk = 0;
      const deposit = depositsById.get(smelter.depositId);
      const mine = minesByDeposit.get(smelter.depositId);
      const observation: SmelterMonthObservation | undefined = observe
        ? {
            smelterId: smelter.i,
            depositId: smelter.depositId,
            marketId: smelter.marketId,
            burgId: smelter.burgId,
            ores: []
          }
        : undefined;
      const stop = (reason: NonNullable<SmelterMonthObservation["stoppedBy"]>) => {
        if (observation) observe?.({ ...observation, stoppedBy: reason });
      };
      if (!smelter.active || !deposit || deposit.exhausted || !mine?.active) {
        stop(!deposit ? "noDeposit" : deposit.exhausted ? "exhausted" : !mine?.active ? "mineStopped" : "inactive");
        smelter.active = false;
        continue;
      }

      const effectiveSecurity = this.settleSecurityUpkeep(smelter);

      const oreYields = getSmelterWorkedYields(smelter, deposit).filter(yieldInfo =>
        this.isOreCommodity(yieldInfo.commodity)
      );
      const totalAnnualOreCapacity = this.getAnnualCapacity(oreYields);
      if (!totalAnnualOreCapacity) {
        stop("noOreYield");
        continue;
      }

      const charcoal = goodsByName.get(CHARCOAL_GOOD_NAME);
      if (!charcoal || !isGoodEnabled(charcoal)) {
        stop("noCharcoalGood");
        continue;
      }
      const slag = goodsByName.get(SLAG_GOOD_NAME);

      const processingFactor = this.getProcessingFactor(smelter);
      const monthlyCapacity = (getSmelterWorkedCapacityTons(smelter, deposit) * processingFactor) / 12;
      if (observation) {
        observation.monthlyCapacityTons = monthlyCapacity;
        observation.processingFactor = processingFactor;
      }
      if (monthlyCapacity <= 0) {
        stop("noCapacity");
        continue;
      }
      const { unsoldIngotIds, anyIngotSells, skippedModernIngotIds, smeltedOreGoodIds } = this.getIngotSales(
        smelter,
        oreYields,
        goodsByName
      );
      if (smeltedOreGoodIds.length)
        this.ensureCharcoalReserve(smelter, monthlyCapacity, smeltedOreGoodIds, goodsByName);
      let valueAdded = 0;

      for (const yieldInfo of oreYields) {
        const commodity = yieldInfo.commodity;
        if (!this.isOreCommodity(commodity)) continue;
        const ore = goodsByName.get(`${commodity} ore`);
        const ingot = goodsByName.get(getIngotGoodName(commodity));
        const oreRow: SmelterMonthObservation["ores"][number] | undefined = observation
          ? { commodity, oreGoodId: ore?.i, ingotGoodId: ingot?.i, gate: "ok" }
          : undefined;
        if (oreRow) observation?.ores.push(oreRow);
        if (!ore || !ingot || !isGoodEnabled(ore) || !isGoodEnabled(ingot)) {
          if (oreRow) oreRow.gate = "noGood";
          continue;
        }
        const unsold = unsoldIngotIds.has(ingot.i);
        if (skippedModernIngotIds.has(ingot.i) || (unsold && !anyIngotSells)) {
          if (oreRow) oreRow.gate = skippedModernIngotIds.has(ingot.i) ? "unsoldModern" : "unsold";
          continue;
        }
        // Capacity, charcoal and slag are per tonne of ore; the market counts the ore in its own unit.
        const unitsPerTon = getGoodUnitsPerTon(ore);
        if (!unsold)
          valueAdded += this.releaseHeldIngots(smelter, ingot, monthlyCapacity * smelter.smeltingYield * unitsPerTon);

        const market = Markets.get(smelter.marketId);
        const availableCharcoal = market?.goods[charcoal.i]?.stock ?? 0;
        const charcoalPerOreTon = getCharcoalPerOreTon(commodity);
        const charcoalBoundCapacity = (availableCharcoal * MARKET_SMELTING_STOCK_SHARE) / charcoalPerOreTon;
        const capacityShare = Math.min(
          monthlyCapacity * (yieldInfo.annualCapacityTons / totalAnnualOreCapacity),
          charcoalBoundCapacity
        );
        if (oreRow) {
          oreRow.oreStock = market?.goods[ore.i]?.stock ?? 0;
          oreRow.charcoalStock = availableCharcoal;
          oreRow.capacityTons = monthlyCapacity * (yieldInfo.annualCapacityTons / totalAnnualOreCapacity);
          oreRow.charcoalBoundTons = charcoalBoundCapacity;
        }
        const oreConsumed = Markets.consumeForSmelting(
          smelter.marketId,
          ore.i,
          capacityShare * unitsPerTon,
          MARKET_SMELTING_STOCK_SHARE
        );
        if (!oreConsumed) {
          if (oreRow) oreRow.gate = "noOre";
          continue;
        }
        const oreTons = oreConsumed / unitsPerTon;

        // Ore is only drawn after the available Charcoal reserve has bounded capacity above, so
        // this second market draw is exact and prevents a fuel-free Ingot from being created.
        const charcoalConsumed = Markets.consumeForSmelting(
          smelter.marketId,
          charcoal.i,
          oreTons * charcoalPerOreTon,
          MARKET_SMELTING_STOCK_SHARE
        );
        if (oreRow) {
          oreRow.oreConsumed = oreConsumed;
          oreRow.charcoalConsumed = charcoalConsumed;
        }
        // The draws round to 0.0001 of a unit: an ore draw rounded up asks for that much more charcoal at the ore's
        // rate, which at the bloomery's 85 sacks a tonne passed a fixed 0.0001 and lost the drawn ore.
        if (charcoalConsumed < oreTons * charcoalPerOreTon - 0.0001 * Math.max(1, charcoalPerOreTon)) {
          if (oreRow) oreRow.gate = "noCharcoal";
          continue;
        }

        const refinedIngots = oreConsumed * smelter.smeltingYield;
        const theftLoss = this.rollTheft(smelter, deposit.accessibility, refinedIngots, effectiveSecurity);
        const deliveredIngots = Math.max(0, refinedIngots - theftLoss);
        if (oreRow) {
          oreRow.ingotsDelivered = deliveredIngots;
          oreRow.held = unsold;
          oreRow.theftLoss = theftLoss;
        }
        if (unsold) {
          smelter.heldIngots = {
            ...smelter.heldIngots,
            [ingot.i]: rn((smelter.heldIngots?.[ingot.i] ?? 0) + deliveredIngots, 4)
          };
        } else if (deliveredIngots > 0) Markets.addSmelterSupply(smelter.marketId, ingot.i, deliveredIngots);
        // The smelter is paid for what it adds: the ingots it sells less the ore and charcoal it drew.
        valueAdded +=
          (unsold ? 0 : getMarketValue(smelter.marketId, ingot.i, deliveredIngots, ingot.value)) -
          getMarketValue(smelter.marketId, ore.i, oreConsumed, ore.value) -
          getMarketValue(smelter.marketId, charcoal.i, charcoalConsumed, charcoal.value);
        if (slag && isGoodEnabled(slag)) {
          const slagUnits = oreTons * SLAG_PER_ORE_TON;
          if (getMarketPriceRatio(smelter.marketId, slag) > EXTRACTION_UNSOLD_PRICE_RATIO) {
            Markets.addSmelterSupply(smelter.marketId, slag.i, slagUnits);
          } else if (slagUnits > 0) {
            // Slag dumped at the slag heap when market price sits at floor: record balanced source/sink.
            recordGoodFlow({
              direction: "source",
              category: "smelterSupply",
              goodId: slag.i,
              units: slagUnits,
              marketId: smelter.marketId
            });
            recordGoodFlow({
              direction: "sink",
              category: "spoilage",
              goodId: slag.i,
              units: slagUnits,
              marketId: smelter.marketId
            });
          }
        }
      }
      if (observation) observe?.(observation);
      settleExtractionPayment({
        marketId: smelter.marketId,
        burgId: smelter.burgId,
        people:
          getSmelterCrewPeople(smelter, deposit) * Math.min(1, smelter.workers / getSmelterRequiredWorkers(smelter)),
        outputValue: valueAdded
      });
    }
    this.recordOreDemand();
  }

  /**
   * A furnace does not smelt an ore whose ingot would not sell. Where another ingot of the same
   * ore still sells (lead from argentiferous galena smelted for its silver), it smelts anyway
   * and piles the unsold ingot at the works instead of glutting the market (§19).
   */
  private getIngotSales(
    smelter: SmelterOperation,
    oreYields: readonly { commodity: string }[],
    goodsByName: ReadonlyMap<string, Good>
  ): {
    unsoldIngotIds: Set<number>;
    anyIngotSells: boolean;
    skippedModernIngotIds: Set<number>;
    smeltedOreGoodIds: number[];
  } {
    const unsoldIngotIds = new Set<number>();
    let anyIngotSells = false;
    const skippedModernIngotIds = new Set<number>();
    const market = Markets.get(smelter.marketId);
    for (const yieldInfo of oreYields) {
      const ingot = goodsByName.get(getIngotGoodName(yieldInfo.commodity as OreCommodity));
      if (!ingot || !isGoodEnabled(ingot)) continue;
      const unsoldRatio = getMarketPriceRatio(smelter.marketId, ingot) <= EXTRACTION_UNSOLD_PRICE_RATIO;
      const zeroDemandSampled =
        MODERN_ALLOY_COMMODITIES.has(yieldInfo.commodity) &&
        !((market?.rawGoodDemand?.[ingot.i] ?? 0) > 0) &&
        (market?.goods?.[ingot.i]?.stock ?? 0) >= 1;
      if (MODERN_ALLOY_COMMODITIES.has(yieldInfo.commodity) && (unsoldRatio || zeroDemandSampled)) {
        skippedModernIngotIds.add(ingot.i);
        unsoldIngotIds.add(ingot.i);
        continue;
      }
      if (unsoldRatio) unsoldIngotIds.add(ingot.i);
      else anyIngotSells = true;
    }
    const smeltedOreGoodIds = oreYields.flatMap(yieldInfo => {
      const ore = goodsByName.get(`${yieldInfo.commodity} ore`);
      const ingot = goodsByName.get(getIngotGoodName(yieldInfo.commodity as OreCommodity));
      if (!ore || !ingot || !isGoodEnabled(ore) || skippedModernIngotIds.has(ingot.i)) return [];
      return anyIngotSells || !unsoldIngotIds.has(ingot.i) ? [ore.i] : [];
    });
    return { unsoldIngotIds, anyIngotSells, skippedModernIngotIds, smeltedOreGoodIds };
  }

  /**
   * Records the Ore stock each market's furnaces need to work at full capacity next month
   * (docs/plan/iron-supply.md §11.5 option F): each furnace's month of capacity in the ores it would
   * smelt, bounded by the charcoal it could coal — the market's Charcoal, the Wood it may buy there
   * and, for a forest-sited furnace, its own woods, as `ensureCharcoalReserve()` does — over the
   * share of the stock it draws a month. Furnaces of one market and woods shared by two draw on one
   * pool, in the order they smelt. Each furnace also states the most it would pay for a unit of Ore
   * (§12.4 option H), which caps the demand the pricing and the trade count.
   */
  recordOreDemand(): void {
    const bidsByMarket = new Map<number, Map<number, SmelterOreBid[]>>();
    const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
    const charcoal = goodsByName.get(CHARCOAL_GOOD_NAME);
    const wood = goodsByName.get("wood");
    if (!charcoal || !isGoodEnabled(charcoal)) {
      SmelterOreDemand.update(bidsByMarket);
      return;
    }
    const woodEnabled = Boolean(wood && isGoodEnabled(wood));
    const woodPerCharcoal = wood ? (charcoal.recipes?.[0]?.[wood.i] ?? 1.5) : 1.5;
    const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
    const minesByDeposit = new Map(getMineOperations().map(operation => [operation.depositId, operation]));
    // Charcoal each market can still give its furnaces: its stock and what its Wood would coal.
    const marketCharcoal = new Map<number, number>();
    // The market's Charcoal stock alone, for the Wood the furnaces ask for (option L2a).
    const marketCharcoalStock = new Map<number, number>();
    const fellableByCell = new Map<number, number>();
    const { cells } = getWorldContext().pack;

    for (const smelter of getSmelterOperations()) {
      const deposit = depositsById.get(smelter.depositId);
      const mine = minesByDeposit.get(smelter.depositId);
      const market = Markets.get(smelter.marketId);
      if (!smelter.active || !deposit || deposit.exhausted || !mine?.active || !market) continue;
      const oreYields = getSmelterWorkedYields(smelter, deposit).filter(yieldInfo =>
        this.isOreCommodity(yieldInfo.commodity)
      );
      const totalAnnualOreCapacity = this.getAnnualCapacity(oreYields);
      const monthlyCapacity = (getSmelterWorkedCapacityTons(smelter, deposit) * this.getProcessingFactor(smelter)) / 12;
      if (!(totalAnnualOreCapacity > 0) || !(monthlyCapacity > 0)) continue;
      const smelted = new Set(this.getIngotSales(smelter, oreYields, goodsByName).smeltedOreGoodIds);
      const smeltedYields = oreYields.filter(yieldInfo => {
        const ore = goodsByName.get(`${yieldInfo.commodity} ore`);
        return ore && smelted.has(ore.i);
      });
      if (!smeltedYields.length) continue;

      if (!marketCharcoal.has(market.i)) {
        const woodStock = woodEnabled && wood ? (market.goods[wood.i]?.stock ?? 0) : 0;
        marketCharcoal.set(
          market.i,
          (market.goods[charcoal.i]?.stock ?? 0) +
            (woodStock * MARKET_SMELTING_STOCK_SHARE) / Math.max(0.0001, woodPerCharcoal)
        );
      }
      const ownCells =
        woodEnabled && smelter.fuelAccess >= 0.75
          ? [...new Set([smelter.cell, ...(cells.c?.[smelter.cell] ?? [])])]
          : [];
      const ownCharcoal =
        ownCells.reduce((sum, cell) => sum + (fellableByCell.get(cell) ?? getFellableWood(cell)), 0) /
        Math.max(0.0001, woodPerCharcoal);
      const fromMarket = marketCharcoal.get(market.i) ?? 0;
      const fullTons = monthlyCapacity * (this.getAnnualCapacity(smeltedYields) / totalAnnualOreCapacity);
      const charcoalPerOreTon = getMixedCharcoalPerOreTon(smeltedYields);
      const bids = bidsByMarket.get(market.i) ?? new Map<number, SmelterOreBid[]>();
      const priceLevel = getMarketPriceLevel(market);
      const priceOf = (good: Good) => market.goods[good.i]?.price || good.value * priceLevel;
      if (woodEnabled && wood) {
        this.addWoodBid(bids, smelter, smeltedYields, goodsByName, priceOf, wood, woodPerCharcoal, {
          charcoalWanted: (fullTons * charcoalPerOreTon) / MARKET_SMELTING_STOCK_SHARE,
          ownCharcoal,
          market,
          charcoal,
          marketCharcoalStock
        });
        if (bids.size) bidsByMarket.set(market.i, bids);
      }
      // The furnace keeps twice a month's charcoal and burns half of it (MARKET_SMELTING_STOCK_SHARE).
      const smeltableTons = Math.min(
        fullTons,
        ((ownCharcoal + fromMarket) * MARKET_SMELTING_STOCK_SHARE) / charcoalPerOreTon
      );
      if (!(smeltableTons > 0)) continue;

      // Take the charcoal it would keep off the pools: its own woods first, then the market.
      let charcoalTaken = (smeltableTons * charcoalPerOreTon) / MARKET_SMELTING_STOCK_SHARE;
      for (const cell of ownCells) {
        if (charcoalTaken <= 0) break;
        const fellable = fellableByCell.get(cell) ?? getFellableWood(cell);
        const felled = Math.min(fellable, charcoalTaken * woodPerCharcoal);
        fellableByCell.set(cell, fellable - felled);
        charcoalTaken -= felled / Math.max(0.0001, woodPerCharcoal);
      }
      marketCharcoal.set(market.i, Math.max(0, fromMarket - Math.max(0, charcoalTaken)));

      const smeltedCapacity = this.getAnnualCapacity(smeltedYields);
      for (const yieldInfo of smeltedYields) {
        const ore = goodsByName.get(`${yieldInfo.commodity} ore`);
        const ingot = goodsByName.get(getIngotGoodName(yieldInfo.commodity as OreCommodity));
        if (!ore || !ingot) continue;
        const unitsPerTon = getGoodUnitsPerTon(ore);
        const tons = smeltableTons * (yieldInfo.annualCapacityTons / smeltedCapacity);
        const oreCharcoal = getCharcoalPerOreTon(yieldInfo.commodity);
        // A unit of Ore smelts into `smeltingYield` units of Ingot (produceMonth) and burns its
        // tonne's share of Charcoal (docs/plan/iron-supply.md §12.4 option H).
        const pricePerUnit = priceOf(ingot) * smelter.smeltingYield - (priceOf(charcoal) * oreCharcoal) / unitsPerTon;
        const oreBids = bids.get(ore.i) ?? [];
        oreBids.push({ units: (tons * unitsPerTon) / MARKET_SMELTING_STOCK_SHARE, pricePerUnit });
        bids.set(ore.i, oreBids);
      }
      bidsByMarket.set(market.i, bids);
    }
    SmelterOreDemand.update(bidsByMarket);
  }

  /**
   * The Wood a furnace asks its market for (docs/plan/iron-distribution.md §5 J-1.6 step 2, option L2a): the cordwood
   * it would coal at the works (`ensureCharcoalReserve()`) for the Charcoal a full month's capacity burns, past what
   * its own woods and its market's Charcoal give. Charcoal crumbles and is not carried between markets
   * (`charcoalMaxTradeDays`), so a furnace in a treeless market draws its fuel in as Wood. Like an Ore bid it is the
   * stock it needs (it draws `MARKET_SMELTING_STOCK_SHARE` of it), at no more than what its ingots leave over the ore,
   * per unit of Wood the ore burns.
   */
  private addWoodBid(
    bids: Map<number, SmelterOreBid[]>,
    smelter: SmelterOperation,
    smeltedYields: readonly { commodity: string; annualCapacityTons: number }[],
    goodsByName: ReadonlyMap<string, Good>,
    priceOf: (good: Good) => number,
    wood: Good,
    woodPerCharcoal: number,
    fuel: {
      charcoalWanted: number;
      ownCharcoal: number;
      market: { i: number; goods: Record<number, { stock?: number } | undefined> };
      charcoal: Good;
      marketCharcoalStock: Map<number, number>;
    }
  ): void {
    const stockLeft = fuel.marketCharcoalStock.get(fuel.market.i) ?? fuel.market.goods[fuel.charcoal.i]?.stock ?? 0;
    const fromStock = Math.min(stockLeft, Math.max(0, fuel.charcoalWanted - fuel.ownCharcoal));
    fuel.marketCharcoalStock.set(fuel.market.i, stockLeft - fromStock);
    const units =
      (Math.max(0, fuel.charcoalWanted - fuel.ownCharcoal - fromStock) * woodPerCharcoal) / MARKET_SMELTING_STOCK_SHARE;
    if (!(units > 0)) return;
    const totalTons = this.getAnnualCapacity(smeltedYields);
    let valuePerOreTon = 0;
    for (const yieldInfo of smeltedYields) {
      const ore = goodsByName.get(`${yieldInfo.commodity} ore`);
      const ingot = goodsByName.get(getIngotGoodName(yieldInfo.commodity as OreCommodity));
      if (!ore || !ingot || !(totalTons > 0)) continue;
      const unitsPerTon = getGoodUnitsPerTon(ore);
      valuePerOreTon +=
        (yieldInfo.annualCapacityTons / totalTons) *
        (priceOf(ingot) * smelter.smeltingYield - priceOf(ore)) *
        unitsPerTon;
    }
    const pricePerUnit =
      valuePerOreTon / (getMixedCharcoalPerOreTon(smeltedYields) * Math.max(0.0001, woodPerCharcoal));
    if (!(pricePerUnit > 0)) return;
    const woodBids = bids.get(wood.i) ?? [];
    woodBids.push({ units, pricePerUnit });
    bids.set(wood.i, woodBids);
  }

  /**
   * Puts up to `maxUnits` of a pile of ingots smelted while unsold back on the market once they sell
   * again, and returns their market value.
   */
  private releaseHeldIngots(smelter: SmelterOperation, ingot: Good, maxUnits: number): number {
    const held = smelter.heldIngots?.[ingot.i] ?? 0;
    const released = Math.min(held, Math.max(0, maxUnits));
    if (!(released > 0)) return 0;
    const remaining = rn(held - released, 4);
    const { [ingot.i]: _released, ...rest } = smelter.heldIngots ?? {};
    smelter.heldIngots = remaining > 0 ? { ...rest, [ingot.i]: remaining } : rest;
    Markets.addSmelterSupply(smelter.marketId, ingot.i, released);
    return getMarketValue(smelter.marketId, ingot.i, released, ingot.value);
  }

  /**
   * Deducts site security from the owning state's treasury. If that treasury cannot
   * cover the configured level, the site keeps its configured investment but the
   * current month's theft protection is reduced proportionally.
   */
  private settleSecurityUpkeep(smelter: SmelterOperation): number {
    const securityInvestment = this.clampUnit(smelter.securityInvestment);
    smelter.securityInvestment = securityInvestment;
    if (securityInvestment <= 0) return 0;

    const burg = getWorldContext().pack.burgs[smelter.burgId];
    const state = burg?.state ? getWorldContext().pack.states[burg.state] : undefined;
    if (!state || state.removed) return 0;

    const requestedUpkeep =
      (nominal(SECURITY_UPKEEP_BASE) + smelter.annualCapacityTons * nominal(SECURITY_UPKEEP_PER_ANNUAL_TON)) *
      securityInvestment;
    const treasury = Math.max(0, state.treasury ?? 0);
    const paidUpkeep = Math.min(treasury, requestedUpkeep);
    setStateCash(state, rn(treasury - paidUpkeep, 2), "smelter.upkeep");
    smelter.lastSecurityUpkeep = rn(paidUpkeep, 2);
    return requestedUpkeep > 0 ? securityInvestment * (paidUpkeep / requestedUpkeep) : 0;
  }

  /** Rolls theft against refined, not-yet-marketed Ingots. */
  private rollTheft(
    smelter: SmelterOperation,
    accessibility: number,
    refinedIngots: number,
    effectiveSecurity: number
  ): number {
    if (refinedIngots <= 0) return 0;
    const risk = this.getTheftRisk(smelter, accessibility, effectiveSecurity);
    smelter.lastTheftRisk = Math.max(smelter.lastTheftRisk, risk);
    if (Math.random() >= risk) return 0;

    // A raid takes a material share of the just-refined batch, never the market's stock.
    const loss = rn(refinedIngots * (0.25 + Math.random() * 0.5), 4);
    smelter.lastTheftLoss = rn(smelter.lastTheftLoss + loss, 4);
    return loss;
  }

  private getTheftRisk(smelter: SmelterOperation, accessibility: number, effectiveSecurity: number): number {
    const { cells, burgs, states } = getWorldContext().pack;
    const cell = smelter.cell;
    const stage = this.getFrontierStage(cell, cells.state?.[cell] ?? 0);
    const frontierMultiplier =
      stage >= FRONTIER_INCORPORATED
        ? 0.05
        : stage === FRONTIER_SETTLEMENT
          ? 0.35
          : stage === FRONTIER_OUTPOST
            ? 0.75
            : 1.25;
    const danger = Math.max(0, Math.min(255, cells.danger?.[cell] ?? 0));
    const dangerMultiplier = 1 + (3 * danger) / 255;
    const stateId = burgs[smelter.burgId]?.state ?? 0;
    const supplyStrain = this.clampUnit(states[stateId]?.supplyStrain ?? 0);
    const warMultiplier = 1 + supplyStrain;
    const isolationMultiplier = 1 + (1 - this.clampUnit(accessibility));
    const securityMultiplier = 1 - this.clampUnit(effectiveSecurity);
    return this.clampUnit(
      BASE_THEFT_RISK * frontierMultiplier * dangerMultiplier * warMultiplier * isolationMultiplier * securityMultiplier
    );
  }

  /** State-owned ordinary map cells are treated as incorporated even before frontier data exists. */
  private getFrontierStage(cell: number, stateId: number): number {
    if (stateId) return FRONTIER_INCORPORATED;
    const stage = getApi().simulationContext?.frontier?.cellStages?.[cell];
    return typeof stage === "number" ? stage : FRONTIER_WILDERNESS;
  }

  private clampUnit(value: number): number {
    return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  }

  private getMonthlyOreCapacity(
    smelter: SmelterOperation,
    deposit: Pick<MineralDeposit, "yields">,
    yieldInfo: { annualCapacityTons: number }
  ): number {
    const totalAnnualOreCapacity = this.getAnnualCapacity(
      getSmelterWorkedYields(smelter, deposit).filter(candidate => this.isOreCommodity(candidate.commodity))
    );
    if (!(totalAnnualOreCapacity > 0)) return 0;
    return (
      (getSmelterWorkedCapacityTons(smelter, deposit) *
        this.getProcessingFactor(smelter) *
        (yieldInfo.annualCapacityTons / totalAnnualOreCapacity)) /
      12
    );
  }

  /**
   * Keeps the furnace in charcoal for the ore its market holds (docs/plan/farm-labour-calibration.md
   * §17). An ironmaster did not wait for the town's market to stock charcoal: he bought cordwood and
   * hired colliers to coal it near the works, because charcoal crumbles and was not carted far. A
   * forest-sited furnace burns its own woods first; any furnace then coals cordwood bought at its
   * market. Before, only forest-sited furnaces made charcoal, and every other furnace stood idle
   * beside heaps of ore and wood while the market's few charcoal makers supplied the smiths.
   * The colliers are paid what the coaling adds to the wood, like the miners (settleExtractionPayment).
   */
  private ensureCharcoalReserve(
    smelter: SmelterOperation,
    monthlyOreCapacity: number,
    oreGoodIds: readonly number[],
    goodsByName: ReadonlyMap<string, Good>
  ): void {
    if (monthlyOreCapacity <= 0) return;
    const charcoal = goodsByName.get(CHARCOAL_GOOD_NAME);
    const wood = goodsByName.get("wood");
    if (!charcoal || !wood || !isGoodEnabled(charcoal) || !isGoodEnabled(wood)) return;

    const market = Markets.get(smelter.marketId);
    if (!market) return;
    const oreAvailable = oreGoodIds.map(goodId => {
      const ore = Goods.get(goodId);
      return {
        commodity: ore ? ore.name.toLowerCase().replace(/ ore$/, "") : "",
        annualCapacityTons: (market.goods[goodId]?.stock ?? 0) / (ore ? getGoodUnitsPerTon(ore) : 1)
      };
    });
    const oreAvailableTons = oreAvailable.reduce((sum, entry) => sum + entry.annualCapacityTons, 0);
    const oreToSmelt = Math.min(monthlyOreCapacity, oreAvailableTons * MARKET_SMELTING_STOCK_SHARE);
    const available = market.goods[charcoal.i]?.stock ?? 0;
    const needed = (oreToSmelt * getMixedCharcoalPerOreTon(oreAvailable)) / MARKET_SMELTING_STOCK_SHARE;
    let shortfall = needed - available;
    if (shortfall <= 0.0001) return;

    const woodPerCharcoal = charcoal.recipes?.[0]?.[wood.i] ?? 1.5;
    let made = 0;
    if (smelter.fuelAccess >= 0.75) {
      const harvestedWood = this.harvestLocalWood(smelter.cell, shortfall * woodPerCharcoal);
      made += harvestedWood / Math.max(0.0001, woodPerCharcoal);
      shortfall -= harvestedWood / Math.max(0.0001, woodPerCharcoal);
    }
    let boughtWood = 0;
    if (shortfall > 0.0001) {
      boughtWood = Markets.consumeForSmelting(
        smelter.marketId,
        wood.i,
        shortfall * woodPerCharcoal,
        MARKET_SMELTING_STOCK_SHARE
      );
      made += boughtWood / Math.max(0.0001, woodPerCharcoal);
    }
    if (!(made > 0)) return;
    Markets.addSmelterSupply(smelter.marketId, charcoal.i, made);

    const annualValueAdded =
      12 *
      (getMarketValue(smelter.marketId, charcoal.i, made, charcoal.value) -
        getMarketValue(smelter.marketId, wood.i, made * woodPerCharcoal, wood.value));
    settleExtractionPayment({
      marketId: smelter.marketId,
      burgId: smelter.burgId,
      people: getExtractionCrewPeople(annualValueAdded),
      outputValue: annualValueAdded / 12
    });
  }

  private harvestLocalWood(cellId: number, requestedWood: number): number {
    const cells = getWorldContext().pack.cells;
    const candidateIds = [...new Set([cellId, ...(cells.c?.[cellId] ?? [])])];
    let remaining = requestedWood;
    let harvested = 0;
    for (const candidate of candidateIds) {
      if (remaining <= 0) break;
      const taken = harvestWood(candidate, remaining);
      harvested += taken;
      remaining -= taken;
    }
    return harvested;
  }

  private getProcessingFactor(smelter: SmelterOperation): number {
    const workerFactor = Math.min(1, smelter.workers / getSmelterRequiredWorkers(smelter));
    // toolsInvestmentStock (IndustrialTechInvestment.settleAnnual()) applies as its own
    // multiplier, independent of the prospect()-derived `technology` — docs/plan/rural-agtech-investment.md §6.2.
    const investmentBonus = 1 + SMELTER_TECH_BONUS_MAX * (smelter.toolsInvestmentStock ?? 0);
    // The Burg's Metallurgy guild technique (GuildKnowledge.settleAnnual()) applies as a third,
    // independent multiplier — docs/plan/knowledge-guild-system.md §6, §9 Phase 1.
    const guildBonus = getGuildBonus(smelter.burgId, "metallurgy");
    // No fuel-access factor: the furnace's fuel is the Charcoal it draws and pays for (charcoalBound, valueAdded),
    // coaled from the market's Wood when it has no forest; cutting its capacity for the distance to a forest too
    // counted the fuel twice (docs/plan/iron-supply.md §26). No water-power factor either: a site without a
    // waterwheel built more foot-blown hearths and needs their crews instead (`getIronHearthPeople()`,
    // docs/plan/iron-distribution.md §5 J-1.6 step 2, option W1a); a short crew cuts `workerFactor`.
    return Math.min(1, smelter.technology * investmentBonus * guildBonus * workerFactor);
  }

  private getCommodityForIngot(ingotName: string): OreCommodity | undefined {
    const normalized = ingotName.toLowerCase();
    return ORE_COMMODITIES.find(commodity => getIngotGoodName(commodity) === normalized);
  }

  /**
   * The crew of the furnace `generate()` would build for `deposit`, before it is built: a mining town is founded before
   * its smelter and houses both crews (docs/plan/mineral-earth-composition.md §11, Decision 13A). `burgId` is the town
   * whose State parts the ores. 0 for a deposit with no metal ore.
   */
  estimateCrewPeople(deposit: MineralDeposit, burgId?: number): number {
    if (deposit.exhausted || !this.hasMetalOre(deposit.yields)) return 0;
    const { waterPower } = this.selectSite(deposit.cell);
    return getSmelterCrewPeople(
      {
        annualCapacityTons: this.getAnnualCapacity(deposit.yields),
        smeltingYield: DEFAULT_SMELTING_YIELD,
        waterPower,
        burgId
      },
      deposit
    );
  }

  private hasMetalOre(yields: readonly { commodity: string }[]): boolean {
    return yields.some(yieldInfo => this.isOreCommodity(yieldInfo.commodity));
  }

  private isOreCommodity(commodity: string): commodity is OreCommodity {
    return (ORE_COMMODITIES as readonly string[]).includes(commodity);
  }

  private getAnnualCapacity(yields: readonly { annualCapacityTons: number }[]): number {
    return yields.reduce((sum, yieldInfo) => sum + yieldInfo.annualCapacityTons, 0);
  }

  private selectSite(depositCell: number): { cell: number; waterPower: number; fuelAccess: number } {
    const cells = getWorldContext().pack.cells;
    const candidateIds = [...new Set([depositCell, ...(cells.c?.[depositCell] ?? [])])].sort((a, b) => a - b);
    let best: { cell: number; waterPower: number; fuelAccess: number; score: number } | null = null;

    for (const cell of candidateIds) {
      const waterPower = cells.r[cell] ? 1 : cells.haven?.[cell] ? 0.75 : 0.4;
      const nearbyCells = [cell, ...(cells.c?.[cell] ?? [])];
      const isForest = (candidate: number) =>
        Boolean(getWorldContext().biomesData.tags?.[cells.biomeCode[candidate]]?.includes("forest"));
      const fuelAccess = isForest(cell) ? 1 : nearbyCells.some(isForest) ? 0.75 : 0.4;
      const score = waterPower * 0.65 + fuelAccess * 0.35;
      if (!best || score > best.score) best = { cell, waterPower, fuelAccess, score };
    }

    return best ?? { cell: depositCell, waterPower: 0.4, fuelAccess: 0.4 };
  }

  private findNearestBurgId(cellId: number, marketId: number): number {
    const { burgs, cells } = getWorldContext().pack;
    const point = cells.p[cellId];
    let nearestId = 0;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const burg of burgs) {
      if (!burg.i || burg.removed || burg.market !== marketId) continue;
      if (!point) return burg.i;
      const dx = burg.x - point[0];
      const dy = burg.y - point[1];
      const distance = dx * dx + dy * dy;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestId = burg.i;
      }
    }
    return nearestId;
  }
}

export const SmelterOperations = new SmelterOperationsModule();
