import {
  getGoods,
  getMarketById,
  getMarketCellColumn,
  getMarkets,
  getMineOperations,
  getMineralDeposits,
  getWorldContext,
  setMineOperations
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { MINING_TOWN_GROUP } from "@/generators/burgDemographics";
import { Routes } from "@/generators/routes-generator";
import { isTechnologyAtLeast } from "@/generators/technologyProgress";
import { getMarketSettings } from "@/simulation/marketSettings";
import { isMineHaulageFreightEnabled } from "@/simulation/mineHaulageSettings";
import { DEFAULT_PEOPLE_PER_POPULATION_POINT } from "./craftScale";
import { getMarketPriceLevel } from "./currencySufficiency";
import { getExtractionObserver, type MineMonthObservation } from "./extractionObserver";
import { getMarketValue, settleExtractionPayment } from "./extractionPayments";
import { isGoodEnabled } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import { GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM } from "./goodTechnologyUnlocks";
import { getGoodUnitsPerTon } from "./goodUnits";
import { Markets } from "./markets-generator";
import type { TradeRouteSegment } from "./marketTypes";
import {
  getMinedGoodName,
  type MineOperation,
  type MineralCommodity,
  type MineralDeposit,
  type MineralYield,
  ORE_COMMODITIES
} from "./mineralResources";
import type { MineralSurveyEvidence } from "./mineralResourcesTypes";
import { getMineOwner, getMineStateId, getRightOwnerAccount } from "./rightsOwnership";
import { SmelterOreDemand } from "./smelterOreDemand";
import { getMineSteamDrainageBonus } from "./steamInstallations";
import { getReferenceSubsistenceWage } from "./subsistenceWage";
import { getRouteFreightModeFactor, getTransportCost } from "./tradeOpportunityEstimator";
import { getRouteDistanceKm } from "./tradeRouteDuration";
import { TradeRoutePlanner } from "./tradeRoutePlanner";

const INITIAL_OPERATION_ACCESSIBILITY = 0.5;
const PROSPECTING_ACCESSIBILITY = 0.35;
/** How much toolsInvestmentStock=1 (IndustrialTechInvestment) raises extractionFactor. */
const MINE_TECH_BONUS_MAX = 0.3;
/** Base headcount a mine needs even at minimal richness (prospecting, hauling, site upkeep). */
const REQUIRED_WORKERS_BASE = 4;
/** Additional headcount per richness point (1..5) to run the deposit at full extractionFactor. */
const REQUIRED_WORKERS_PER_RICHNESS = 6;
const MAX_STATE_SURVEY_HOPS = 20;
/**
 * Signs of ore a settled countryside saw without a survey: red oxidised outcrops and bog ore of iron, and the
 * green oxidised cap of copper. The Forest of Dean and the Weald had been worked since Roman times by 1300
 * (docs/plan/iron-supply.md §3); copper follows the same rule (docs/plan/mineral-earth-composition.md §4.2).
 */
const KNOWN_SURFACE_EVIDENCE: ReadonlySet<MineralSurveyEvidence> = new Set([
  "ironOxideOutcrop",
  "copperOxideOutcrop",
  "bogIron",
  "workedIronSand"
]);

export interface StateProspectingInput {
  readonly stateId: number;
  readonly geography: number;
  readonly engineering: number;
  /** Positive when this State's survey expertise exceeds nearby competitors. */
  readonly surveyAdvantage: number;
  readonly random: () => number;
}

export interface StateProspectingResult {
  readonly discovered: boolean;
  readonly cellId?: number;
  readonly commodity?: MineralCommodity;
  readonly method?: SurveyMethod;
}

export type SurveyMethod =
  | "riverPanning"
  | "wetlandSurvey"
  | "surfaceObservation"
  | "magneticSurvey"
  | "geologicalSurvey";

const GROUNDWATER_DRAINAGE_PENALTY_BY_DEPTH: Record<MineralDeposit["depth"], number> = {
  surface: 0.08,
  shallow: 0.35,
  deep: 0.75
};

/**
 * Headcount needed to run a deposit's extraction at full capacity. Reused by
 * `produceMonth()` (as `workerFactor`'s denominator) and by the annual Burg-anchored
 * employment reconciliation in `basicEmployment.ts` (docs/plan/urban-employment-demand.md §3.2).
 */
/** The mine owner's royalty account under `mineRoyaltyOwner: "mineOwner"`, else undefined (the state-form rule). */
function mineRoyaltyAccount(operation: MineOperation) {
  if (getMarketSettings().mineRoyaltyOwner !== "mineOwner") return undefined;
  const owner = getMineOwner(operation);
  return owner ? getRightOwnerAccount(owner, getMineStateId(operation)) : undefined;
}

export function getMineRequiredWorkers(deposit: Pick<MineralDeposit, "richness">): number {
  return REQUIRED_WORKERS_BASE + deposit.richness * REQUIRED_WORKERS_PER_RICHNESS;
}

/**
 * What one extraction worker's year of output is worth, in labourers' wages. A digger's year
 * bought about one labourer's year and a third: the Weald's ~9,000 iron workers made ~9,000 t of
 * iron a year in the 1590s; Kutná Hora's ~3,000 miners 2–4 t of silver a year, Kremnica about
 * 1.5 kg of silver a worker in 1442 (docs/plan/farm-labour-calibration.md §14).
 */
export const EXTRACTION_OUTPUT_PER_WORKER_IN_WAGE_YEARS = 1.3;
/**
 * Precious metals counted in kg at their coin value (money-supply-mint.md §11) are worth far more
 * than a digger's wage, so their crews follow the metal won per worker instead: Kremnica about
 * 1.5 kg of silver a worker in 1442, Kutná Hora's ~3,000 miners 2–4 t a year. Gold is an estimate
 * (a fifth of silver's weight per worker).
 */
const PRECIOUS_METAL_KG_PER_WORKER_YEAR: Readonly<Partial<Record<MineralCommodity, number>>> = {
  silver: 1.2,
  gold: 0.25
};
/** The smallest crew that works a site at all. */
export const MINE_MIN_CREW_PEOPLE = 4;

/**
 * Real-people crew of a mine: as many people as its output at full staffing pays for, at
 * `EXTRACTION_OUTPUT_PER_WORKER_IN_WAGE_YEARS` (docs/plan/farm-labour-calibration.md §14). A rich
 * iron seam keeps a few hundred; a small gold working a handful. Used for the town's employment
 * (basicEmployment.ts) and the wage bill (extractionPayments.ts); the site's own output still
 * counts its `getMineRequiredWorkers()` slots.
 */
export function getMineEmploymentPeople(
  deposit: Pick<MineralDeposit, "richness" | "depth" | "groundwaterPressure" | "accessibility" | "yields">,
  operation?: Pick<MineOperation, "technology" | "toolsInvestmentStock" | "drainage"> &
    Partial<Pick<MineOperation, "burgId">>
): number {
  const fullStaffFactor = operation
    ? getMineExtractionFactor({ ...operation, workers: getMineRequiredWorkers(deposit) }, deposit)
    : 1;
  const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
  let annualValue = 0;
  let preciousMetalPeople = 0;
  const yields =
    operation?.burgId === undefined
      ? deposit.yields
      : getWorkedYields(deposit.yields, getWorksStateId(operation.burgId));
  for (const yieldInfo of yields) {
    const good = goodsByName.get(getMinedGoodName(yieldInfo.commodity));
    if (!good || !isGoodEnabled(good)) continue;
    const unitsPerTon = getGoodUnitsPerTon(good);
    const kgPerWorker = PRECIOUS_METAL_KG_PER_WORKER_YEAR[yieldInfo.commodity];
    if (unitsPerTon !== 1 && kgPerWorker) {
      preciousMetalPeople += (yieldInfo.annualCapacityTons * fullStaffFactor * 1000) / kgPerWorker;
      continue;
    }
    annualValue += yieldInfo.annualCapacityTons * fullStaffFactor * good.value * unitsPerTon;
  }
  return Math.max(MINE_MIN_CREW_PEOPLE, getExtractionCrewPeople(annualValue) + preciousMetalPeople);
}

/**
 * People a year's output of `annualValue` employs at `EXTRACTION_OUTPUT_PER_WORKER_IN_WAGE_YEARS`.
 * Measured in reference wage years, so the crew stays physical when the wage setting changes.
 */
export function getExtractionCrewPeople(annualValue: number): number {
  const wageYearPerPerson = (getReferenceSubsistenceWage(undefined) * 12) / DEFAULT_PEOPLE_PER_POPULATION_POINT;
  return Math.max(0, annualValue) / (EXTRACTION_OUTPUT_PER_WORKER_IN_WAGE_YEARS * wageYearPerPerson);
}

/** A mine that still sells some of its output never lays off below its pumping and upkeep crew. */
export const MINE_MIN_HIRING_SHARE = 0.25;
/**
 * Price ÷ base value at or below which an extracted or smelted good counts as unsold: the market
 * sits at its price floor because its stock is several times its demand
 * (docs/plan/farm-labour-calibration.md §19).
 */
export const EXTRACTION_UNSOLD_PRICE_RATIO = 0.3;

/** Modern alloy metals whose downstream consumers (stainless/alloy steel, semiconductors) are era-locked. */
export const MODERN_ALLOY_COMMODITIES: ReadonlySet<string> = new Set(["nickel", "silicon", "chromium", "molybdenum"]);

/**
 * Commodities whose downstream consumers are era-locked (petroleum refining, modern alloy steels).
 * Keep at most a 1-unit discovery sample in market stock when market demand is 0 so early-era
 * worlds do not stockpile them without breaking resource-access checks (e.g. petroleumAccess).
 * (Cinnabar is excluded: vermilion pigment and Almaden mercury gilding existed in 1300 CE.)
 */
export const MODERN_DEMAND_GATED_COMMODITIES = new Set<MineralCommodity>([
  "crude oil",
  "natural gas",
  "nickel",
  "silicon",
  "chromium",
  "molybdenum"
]);

/**
 * Technology a State adopts (`GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM`) before its works part an alloy metal
 * (`SEPARATED_ALLOY_COMMODITIES`) from the iron of its ore: nickel was first isolated in 1751 and smelted from
 * laterites from the 1870s, chromium isolated in 1797 and made as ferrochrome from the 1890s, the age of the alloy
 * steels that use them (Stainless Steel needs the same technology). Before it a laterite or a chromite is worked as
 * iron ore (docs/plan/iron-supply.md §26.22, §26.23).
 */
export const ALLOY_SEPARATION_TECHNOLOGY = "modernSteelmaking";

/** Alloy metals a State's works leave unparted from the iron until it adopts `ALLOY_SEPARATION_TECHNOLOGY`. */
export const SEPARATED_ALLOY_COMMODITIES: ReadonlySet<string> = new Set(["nickel", "chromium"]);

/** The State of the town a mine or furnace works for, or 0. */
export function getWorksStateId(burgId: number): number {
  return getWorldContext().pack.burgs?.[burgId]?.state ?? 0;
}

/**
 * The yields a State's mines dig and its furnaces smelt apart: all of them, less nickel and chromium until the State
 * adopts `ALLOY_SEPARATION_TECHNOLOGY`.
 */
export function getWorkedYields<T extends Pick<MineralYield, "commodity">>(
  yields: readonly T[],
  stateId: number
): readonly T[] {
  if (!yields.some(yieldInfo => SEPARATED_ALLOY_COMMODITIES.has(yieldInfo.commodity))) return yields;
  if (isTechnologyAtLeast(ALLOY_SEPARATION_TECHNOLOGY, stateId, GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM)) return yields;
  return yields.filter(yieldInfo => !SEPARATED_ALLOY_COMMODITIES.has(yieldInfo.commodity));
}

/** Market price ÷ (base value × priceLevel) of a good, or 1 when the market has not priced it yet. */
export function getMarketPriceRatio(marketId: number, good: Pick<Good, "i" | "value">): number {
  const market = Markets.get(marketId);
  const price = market?.goods?.[good.i]?.price;
  const priceLevel = market ? getMarketPriceLevel(market) : 1;
  const base = good.value * priceLevel;
  return typeof price === "number" && price > 0 && base > 0 ? price / base : 1;
}

/** The way a mine's output travels to be sold: its length, and its road, river and sea legs (none: all by land). */
export interface MineHaul {
  km: number;
  segments?: readonly TradeRouteSegment[];
}

const NO_HAUL: MineHaul = { km: 0 };

/**
 * The way a mine carts its output, or none when the setting `fmg-mine-haulage-freight` is off
 * (docs/plan/iron-supply.md §21). A mine of a mining town sends it to one of the nearest other towns of its market
 * (`getMiningTownHaulOptions`), the cheapest way: along the roads and river lanes, or by pack train straight over
 * the land (docs/plan/mineral-earth-composition.md §4.5, Decisions 10A and 11A; the market's centre, Decision 8A,
 * lay 400-1,900 km away on a world map and stopped every base-metal mine). Any other mine
 * carts it in a straight line from the deposit to its town: the way from a pit to the nearest road or river
 * is not known, so the whole haul counts as land.
 */
export function getMineHaul(
  operation: Pick<MineOperation, "burgId" | "marketId">,
  deposit: Pick<MineralDeposit, "cell">
): MineHaul {
  if (!isMineHaulageFreightEnabled()) return NO_HAUL;
  const world = getWorldContext();
  const scale = Math.max(0, world.distanceScale || 1);
  const burg = world.pack.burgs?.[operation.burgId];
  if (!burg?.i || burg.removed) return NO_HAUL;
  if (burg.group === MINING_TOWN_GROUP) {
    let best = NO_HAUL;
    let bestFreightKm = Number.POSITIVE_INFINITY;
    for (const option of getMiningTownHaulOptions(burg, operation.marketId))
      for (const haul of option.route ? [option.route, option.packTrain] : [option.packTrain]) {
        const freightKm = getHaulFreightKm(haul);
        if (freightKm < bestFreightKm) {
          bestFreightKm = freightKm;
          best = haul;
        }
      }
    return best;
  }
  const point = world.pack.cells?.p?.[deposit.cell];
  if (!point) return NO_HAUL;
  return { km: Math.hypot(burg.x - point[0], burg.y - point[1]) * scale };
}

/** Towns a mining town weighs as the buyer of its ore: the nearest of its market, by straight line. */
const MINING_TOWN_HAUL_CANDIDATES = 3;

/** One town a mining town may send its ore to: along the route network (none: no route), and by pack train. */
export interface MiningTownHaulOption {
  town: Burg;
  route: MineHaul | null;
  packTrain: MineHaul;
}

/** A haul's kilometres weighted by the freight rate of its ways (a river leg costs less than a road). */
export function getHaulFreightKm(haul: MineHaul): number {
  return haul.km * getRouteFreightModeFactor(haul.segments ?? []);
}

/**
 * The towns a mining town may send its ore to (Decision 11A): the `MINING_TOWN_HAUL_CANDIDATES` nearest live
 * towns of `marketId` that are not mining towns, else the market's centre. For each, the way along the roads and
 * river lanes (`findRoutePath`) and the pack train's straight way over the land.
 */
export function getMiningTownHaulOptions(from: Burg, marketId: number): MiningTownHaulOption[] {
  const world = getWorldContext();
  const { burgs } = world.pack;
  const scale = Math.max(0, world.distanceScale || 1);
  const distanceTo = (burg: Burg) => {
    const dx = burg.x - from.x;
    const dy = burg.y - from.y;
    return dx * dx + dy * dy;
  };
  let towns = (burgs ?? [])
    .filter(
      burg =>
        burg?.i && !burg.removed && burg.i !== from.i && burg.market === marketId && burg.group !== MINING_TOWN_GROUP
    )
    .sort((a, b) => distanceTo(a) - distanceTo(b) || (a.i ?? 0) - (b.i ?? 0))
    .slice(0, MINING_TOWN_HAUL_CANDIDATES);
  if (!towns.length) {
    const center = burgs?.[getMarketById(marketId)?.centerBurgId ?? 0];
    towns = center?.i && !center.removed && center.i !== from.i ? [center] : [];
  }
  return towns.map(town => {
    const path = TradeRoutePlanner.findRoutePath(from.cell, town.cell);
    const segments: TradeRouteSegment[] | undefined = path?.segments.length
      ? path.segments.map(segment => ({
          type: segment.type,
          points: segment.points.map(point =>
            typeof point[2] === "number" ? [point[0], point[1], point[2]] : [point[0], point[1]]
          )
        }))
      : undefined;
    return {
      town,
      route: segments ? { km: getRouteDistanceKm(segments, scale), segments } : null,
      packTrain: { km: Math.sqrt(distanceTo(town)) * scale }
    };
  });
}

/** Carting of one unit of a mine's output along `haul`, at the trade's freight of each leg (`getTransportCost`). */
export function getMineHaulagePerUnit(good: Good, haul: MineHaul): number {
  return haul.km > 0 ? getTransportCost(haul.km, good, haul.segments) : 0;
}

/**
 * Price ÷ (base value × priceLevel) a mine gets for its output at the pithead: the market's ratio
 * less the carting to its town over the same base (docs/plan/iron-supply.md §21).
 */
export function getMineHeadPriceRatio(marketId: number, good: Good, haul: MineHaul): number {
  const ratio = getMarketPriceRatio(marketId, good);
  if (!(haul.km > 0)) return ratio;
  const market = Markets.get(marketId);
  const base = good.value * (market ? getMarketPriceLevel(market) : 1);
  return base > 0 ? ratio - getMineHaulagePerUnit(good, haul) / base : ratio;
}

/** A good a mine, smelter or quarry hires its crew for: its weight in the crew and its price ÷ base value now. */
export interface HiringPrice {
  goodId: number;
  weight: number;
  ratio: number;
  /** Hired by its price even where the works hire by stock months (a furnace's silver and gold). */
  byPrice?: boolean;
}

/**
 * Adds this month's price ÷ base value of each good to `operation.priceRatioMonths`, keeping the last
 * `extractionHiringPriceMonths` (docs/plan/iron-supply.md §26.11). Called once a production month.
 */
export function recordHiringPrices(operation: { priceRatioMonths?: Record<number, number[]> }, prices: HiringPrice[]) {
  if (!prices.length) return;
  const months = getMarketSettings().extractionHiringPriceMonths;
  const history: Record<number, number[]> = {};
  for (const { goodId, ratio } of prices) {
    history[goodId] = [...(operation.priceRatioMonths?.[goodId] ?? []), ratio].slice(-months);
  }
  operation.priceRatioMonths = history;
}

/**
 * The price ÷ base value a crew is hired at: the mean of the last `extractionHiringPriceMonths` months the
 * operation recorded, or `current` when it has none. A single month's price swings too far to set a year's crew
 * by: an Iron Ingot market went from 0.42 to 1.18 of its value within a few months (docs/plan/iron-supply.md §26.9).
 */
export function getHiringPriceRatio(
  history: Record<number, number[]> | undefined,
  goodId: number,
  current: number
): number {
  const months = history?.[goodId]?.slice(-getMarketSettings().extractionHiringPriceMonths);
  if (!months?.length) return current;
  return months.reduce((sum, ratio) => sum + ratio, 0) / months.length;
}

/**
 * Share of its crew an operation keeps hired at `prices` (each at `getHiringPriceRatio()`): price ÷ base value,
 * weighted by the goods' weights, between `MINE_MIN_HIRING_SHARE` and 1. A good that does not sell at all
 * (`EXTRACTION_UNSOLD_PRICE_RATIO`) adds nothing; when none sells, the operation stands idle (0) or, with
 * `keepSkeletonCrew`, keeps the floor crew.
 */
export function getHiringShareAtPrices(
  operation: { priceRatioMonths?: Record<number, number[]> },
  prices: HiringPrice[],
  keepSkeletonCrew = false
): number {
  let base = 0;
  let atPrice = 0;
  for (const price of prices) {
    const ratio = getHiringPriceRatio(operation.priceRatioMonths, price.goodId, price.ratio);
    base += price.weight;
    atPrice += ratio <= EXTRACTION_UNSOLD_PRICE_RATIO ? 0 : price.weight * Math.min(1, ratio);
  }
  if (!(base > 0)) return 1;
  return atPrice > 0 || keepSkeletonCrew ? Math.max(MINE_MIN_HIRING_SHARE, atPrice / base) : 0;
}

/** Months of [market stock, pricing demand] by Good id an operation recorded (docs/plan/iron-supply.md §26.13). */
export type StockDemandMonths = Record<number, Array<[number, number]>>;

/** A good's monthly demand at a market that the stock is measured against: its pricing demand by default. */
export type StockDemandOf = (marketId: number, goodId: number) => number;

const getPricingDemand: StockDemandOf = (marketId, goodId) =>
  Math.max(0, Markets.get(marketId)?.rawGoodDemand?.[goodId] ?? 0);

/**
 * An Ore's monthly demand at a market: what its furnaces would smelt in a month at their crews
 * (`SmelterOreDemand.getMonthlyUse()`), or its pricing demand where no furnace takes it. The pricing demand holds
 * only the Ore the furnaces still lack beyond the stock, and the Ore the trade took: counted in, the Ore carried off
 * to markets that piled it unsmelted kept the mines at full crews (docs/plan/iron-supply.md §26.15).
 */
export const getOreStockDemand: StockDemandOf = (marketId, goodId) =>
  SmelterOreDemand.getMonthlyUse(marketId, goodId) || getPricingDemand(marketId, goodId);

/**
 * Adds this month's market stock and monthly demand (`demandOf`, the pricing demand `market.rawGoodDemand` by
 * default) of each good to `operation.stockDemandMonths`, keeping the last `extractionHiringPriceMonths`
 * (docs/plan/iron-supply.md §26.13).
 */
export function recordStockDemand(
  operation: { marketId: number; stockDemandMonths?: StockDemandMonths },
  goodIds: number[],
  demandOf: StockDemandOf = getPricingDemand
): void {
  if (!goodIds.length) return;
  const months = getMarketSettings().extractionHiringPriceMonths;
  const market = Markets.get(operation.marketId);
  const history: StockDemandMonths = {};
  for (const goodId of goodIds) {
    const entry: [number, number] = [
      Math.max(0, market?.goods?.[goodId]?.stock ?? 0),
      demandOf(operation.marketId, goodId)
    ];
    history[goodId] = [...(operation.stockDemandMonths?.[goodId] ?? []), entry].slice(-months);
  }
  operation.stockDemandMonths = history;
}

/**
 * Months of demand an operation's market holds in a good: the mean stock over the mean demand of the months it
 * recorded (`recordStockDemand()`), or of now (`demandOf`) when it has none. 0 for no stock. Stock without demand
 * is infinite months when recorded; with no month recorded it is 0, as nothing is known yet (the furnaces' Ore
 * demand is not saved, and the crew review on loading a map would otherwise lay off every mine).
 */
export function getStockMonths(
  operation: { marketId: number; stockDemandMonths?: StockDemandMonths },
  goodId: number,
  demandOf: StockDemandOf = getPricingDemand
): number {
  const recorded = operation.stockDemandMonths?.[goodId]?.slice(-getMarketSettings().extractionHiringPriceMonths);
  const months: Array<[number, number]> = recorded?.length
    ? recorded
    : [[Markets.get(operation.marketId)?.goods?.[goodId]?.stock ?? 0, demandOf(operation.marketId, goodId)]];
  const stock = months.reduce((sum, [value]) => sum + value, 0);
  const demand = months.reduce((sum, [, value]) => sum + value, 0);
  if (!(stock > 0)) return 0;
  if (demand > 0) return stock / demand;
  return recorded?.length ? Number.POSITIVE_INFINITY : 0;
}

/**
 * Share of its crew an operation keeps when its market holds `stockMonths` of demand in its good: all of it up to
 * `fullMonths`, `MINE_MIN_HIRING_SHARE` from `floorMonths`, a straight line between (docs/plan/iron-supply.md §26.13).
 */
export function getStockMonthsHiringShare(stockMonths: number, fullMonths: number, floorMonths: number): number {
  const floor = Math.max(fullMonths + 0.5, floorMonths);
  if (stockMonths <= fullMonths) return 1;
  if (stockMonths >= floor) return MINE_MIN_HIRING_SHARE;
  return 1 - ((1 - MINE_MIN_HIRING_SHARE) * (stockMonths - fullMonths)) / (floor - fullMonths);
}

/** The goods a mine hires its crew for, weighted by output value, at their pithead prices this month. */
export function getMineHiringPrices(
  operation: Pick<MineOperation, "marketId" | "burgId">,
  deposit: Pick<MineralDeposit, "yields" | "cell">
): HiringPrice[] {
  const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
  const haul = getMineHaul(operation, deposit);
  const prices: HiringPrice[] = [];
  for (const yieldInfo of getWorkedYields(deposit.yields, getWorksStateId(operation.burgId))) {
    const good = goodsByName.get(getMinedGoodName(yieldInfo.commodity));
    if (!good || !isGoodEnabled(good) || !(good.value > 0)) continue;
    prices.push({
      goodId: good.i,
      weight: yieldInfo.annualCapacityTons * good.value * getGoodUnitsPerTon(good),
      ratio: getMineHeadPriceRatio(operation.marketId, good, haul)
    });
  }
  return prices;
}

/** The ore goods (`ORE_COMMODITIES`, smelted into ingots) among the goods a mine hires its crew for. */
export function getMineOreGoodIds(deposit: Pick<MineralDeposit, "yields">): number[] {
  const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
  return deposit.yields
    .filter(yieldInfo => (ORE_COMMODITIES as readonly string[]).includes(yieldInfo.commodity))
    .map(yieldInfo => goodsByName.get(getMinedGoodName(yieldInfo.commodity))?.i)
    .filter((goodId): goodId is number => goodId !== undefined);
}

/**
 * Share of its crew a mine keeps hired at its market's prices: price ÷ base value, weighted by
 * output value, between `MINE_MIN_HIRING_SHARE` and 1. Mines worked to the market — when ore would
 * not sell at its worth, the shareholders stopped paying their calls (Zubuße) and the workings
 * stood idle (docs/plan/farm-labour-calibration.md §14). An output that does not sell at all
 * (`EXTRACTION_UNSOLD_PRICE_RATIO`) adds nothing, and a mine none of whose output sells stands
 * idle: coal piled at the pithead was not dug further (§19). Prices are taken at the pithead, net of
 * the carting to the town (`getMineHeadPriceRatio`), and averaged over the months the mine recorded
 * (`getHiringPriceRatio()`).
 *
 * With `mineHiringBasis` `stockMonths` (docs/plan/iron-supply.md §26.15) the ores it digs (`getMineOreGoodIds()`)
 * count instead by the months of demand their market holds (`getStockMonths()` against `getOreStockDemand()`,
 * `getStockMonthsHiringShare()` at
 * `mineHiringStockMonths` and `mineHiringFloorStockMonths`): like ingots (§26.12), ore's price follows the units
 * sold, not the stock. An ore that does not sell at its pithead still adds nothing.
 *
 * With `smelterCap` (§26.19) the ores count by price, but for no more than `smelterShare`, the share of its crew the
 * smelter on the mine's deposit hires (`getSmelterHiringShare()`): a furnace cut for its piling ingots smelted less
 * ore, and the mine dug on and sent it off to markets that piled it unsmelted (§26.16). Without a smelter, by price.
 */
export function getMineHiringShare(
  operation: Pick<MineOperation, "marketId" | "burgId" | "priceRatioMonths" | "stockDemandMonths">,
  deposit: Pick<MineralDeposit, "yields" | "cell">,
  smelterShare?: number
): number {
  const prices = getMineHiringPrices(operation, deposit);
  const settings = getMarketSettings();
  const capped = settings.mineHiringBasis === "smelterCap" && smelterShare !== undefined;
  if (settings.mineHiringBasis === "price" || (settings.mineHiringBasis === "smelterCap" && !capped))
    return getHiringShareAtPrices(operation, prices);
  const ores = new Set(getMineOreGoodIds(deposit));
  let base = 0;
  let kept = 0;
  for (const price of prices) {
    const ratio = getHiringPriceRatio(operation.priceRatioMonths, price.goodId, price.ratio);
    base += price.weight;
    if (ratio <= EXTRACTION_UNSOLD_PRICE_RATIO) continue;
    const share = !ores.has(price.goodId)
      ? Math.min(1, ratio)
      : capped
        ? Math.min(1, ratio, smelterShare ?? 1)
        : getStockMonthsHiringShare(
            getStockMonths(operation, price.goodId, getOreStockDemand),
            settings.mineHiringStockMonths,
            settings.mineHiringFloorStockMonths
          );
    kept += price.weight * share;
  }
  if (!(base > 0)) return 1;
  return kept > 0 ? Math.max(MINE_MIN_HIRING_SHARE, kept / base) : 0;
}

/**
 * Required drainage relative to the former depth-only baseline. A persistent
 * groundwater pressure therefore matters most in deep workings, while an old save
 * without the field continues to use exactly the former drainage factor.
 */
export function getMineDrainageRequirement(deposit: Pick<MineralDeposit, "depth" | "groundwaterPressure">): number {
  const pressure = Math.max(0, Math.min(1, deposit.groundwaterPressure ?? 0));
  return 1 + pressure * GROUNDWATER_DRAINAGE_PENALTY_BY_DEPTH[deposit.depth];
}

/** Effective drainage contribution to mine output after groundwater ingress. */
export function getMineDrainageFactor(
  operation: Pick<MineOperation, "drainage">,
  deposit: Pick<MineralDeposit, "depth" | "groundwaterPressure">
): number {
  return Math.max(0, Math.min(1, operation.drainage / getMineDrainageRequirement(deposit)));
}

/**
 * Share of geological capacity a staffed mine actually extracts this month. The site's
 * `fuelAccess` is not a factor: digging iron ore from outcrops and shallow pits burnt next to no
 * fuel, and the furnace's fuel is counted at the smelter, in its processing factor and the charcoal
 * it burns (docs/plan/iron-supply.md §16.5 option I1). With `fmg-mine-haulage-freight` on, the site's
 * accessibility is not a factor either: the mine pays the carting instead (§21, option I2).
 */
export function getMineExtractionFactor(
  operation: Pick<MineOperation, "workers" | "technology" | "toolsInvestmentStock" | "drainage">,
  deposit: Pick<MineralDeposit, "richness" | "depth" | "groundwaterPressure" | "accessibility">
): number {
  const workerFactor = Math.min(1, operation.workers / getMineRequiredWorkers(deposit));
  const investmentBonus = 1 + MINE_TECH_BONUS_MAX * (operation.toolsInvestmentStock ?? 0);
  return Math.max(
    0,
    Math.min(
      1,
      workerFactor *
        operation.technology *
        investmentBonus *
        getMineDrainageFactor(operation, deposit) *
        (isMineHaulageFreightEnabled() ? 1 : deposit.accessibility)
    )
  );
}

/** Creates accessible mines and settles their monthly output into market stock. */
/**
 * Whether a market can crew the mines (and their smelters) its territory would take from another market
 * (docs/plan/arms-stockpile.md §9.13 H30). The employment module registers it (basicEmployment.ts), which reckons the
 * market's adults and the works' crews as the crew review does; with none registered the works follow their territory.
 */
export type WorksCrewCheck = (marketId: number, moving: readonly MineOperation[]) => boolean;
let worksCrewCheck: WorksCrewCheck | null = null;

export function setWorksCrewCheck(check: WorksCrewCheck | null): void {
  worksCrewCheck = check;
}

export class MineOperationsModule {
  generate(): void {
    const marketById = new Set(getMarkets().map(market => market.i));
    const marketColumn = getMarketCellColumn();
    const { cells } = getWorldContext().pack;
    const frontierMode = getWorldContext().options.initialSettlementPattern === "frontier";
    const operations: MineOperation[] = [];

    for (const deposit of getMineralDeposits()) {
      // A market coverage polygon can extend well beyond the State that owns
      // its centre. In Frontier mode that must not turn every remote, unclaimed
      // deposit into an already-known mine during initial economy generation.
      if (frontierMode && cells.state?.[deposit.cell] === 0) continue;
      const marketId = marketColumn[deposit.cell] ?? 0;
      if (
        deposit.exhausted ||
        deposit.accessibility < INITIAL_OPERATION_ACCESSIBILITY ||
        !marketId ||
        !marketById.has(marketId)
      ) {
        continue;
      }
      const burgId = this.findNearestBurgId(deposit.cell, marketId);
      if (!burgId) continue;

      deposit.discovered = true;
      operations.push(this.createOperation(operations.length + 1, deposit, burgId, marketId));
    }

    setMineOperations(operations);
    this.openKnownSurfaceDeposits();
  }

  /**
   * Opens the deposits inside a State that show iron or copper at the surface (`KNOWN_SURFACE_EVIDENCE`): long
   * known in a settled land, whatever the roads (docs/plan/iron-supply.md §4 option B). A deposit off the
   * network gets a supply trail first. Unclaimed land is left to the States' surveys and to Frontier
   * expeditions. Run at generation and once on worlds saved before it (loadedWorldMigrations.ts).
   */
  openKnownSurfaceDeposits(): number {
    const { cells } = getWorldContext().pack;
    const marketById = new Set(getMarkets().map(market => market.i));
    const marketColumn = getMarketCellColumn();
    const operations = getMineOperations();
    const operationDepositIds = new Set(operations.map(operation => operation.depositId));
    let opened = 0;
    for (const deposit of getMineralDeposits()) {
      if (deposit.exhausted || operationDepositIds.has(deposit.i) || !((cells.state?.[deposit.cell] ?? 0) > 0))
        continue;
      if (!(deposit.surveyEvidence ?? []).some(evidence => KNOWN_SURFACE_EVIDENCE.has(evidence))) continue;
      const marketId = marketColumn[deposit.cell] ?? 0;
      if (!marketId || !marketById.has(marketId)) continue;
      const burgId = this.findNearestBurgId(deposit.cell, marketId);
      if (!burgId) continue;
      this.ensureNetworkAccess(deposit);
      deposit.accessibility = this.getAccessibility(deposit.cell);
      deposit.discovered = true;
      operations.push(this.createOperation(operations.length + 1, deposit, burgId, marketId));
      operationDepositIds.add(deposit.i);
      opened++;
    }
    if (opened) setMineOperations(operations);
    return opened;
  }

  clear(): void {
    setMineOperations([]);
  }

  /**
   * Opens deposits that became reachable through roads, rivers, or ports after
   * initial generation. Deep deposits receive a modest technology and drainage
   * uplift instead of being treated as surface mines.
   *
   * A deposit's own cell rarely sits directly on a road/trail some unrelated
   * State-network pass happened to draw through it, so before re-scoring
   * accessibility this also commissions a supply trail to any undiscovered,
   * still-unconnected deposit (docs/plan/mineral-resource-circulation-fixes.md
   * Fix 2 gap) — see `ensureNetworkAccess()`.
   */
  prospect(): { discovered: number; upgraded: number; connected: number } {
    const marketById = new Set(getMarkets().map(market => market.i));
    const marketColumn = getMarketCellColumn();
    const operations = getMineOperations();
    const operationByDeposit = new Map(operations.map(operation => [operation.depositId, operation]));
    let discovered = 0;
    let upgraded = 0;
    let connected = 0;

    for (const deposit of getMineralDeposits()) {
      if (deposit.exhausted) continue;
      const operation = operationByDeposit.get(deposit.i);

      if (!operation && !deposit.discovered && this.ensureNetworkAccess(deposit)) connected += 1;

      deposit.accessibility = this.getAccessibility(deposit.cell);
      if (operation) {
        if (deposit.depth !== "deep") continue;
        const updatedDrainage = this.getDrainage(deposit.depth, true);
        if (operation.drainage < updatedDrainage || operation.technology < 1.1) {
          operation.drainage = Math.max(operation.drainage, updatedDrainage);
          operation.technology = Math.max(operation.technology, 1.1);
          operation.fuelAccess = Math.max(operation.fuelAccess, deposit.accessibility >= 0.6 ? 0.8 : 0.7);
          upgraded += 1;
        }
        continue;
      }
      if (deposit.discovered || deposit.accessibility < PROSPECTING_ACCESSIBILITY) continue;

      const marketId = marketColumn[deposit.cell] ?? 0;
      if (!marketId || !marketById.has(marketId)) continue;
      const burgId = this.findNearestBurgId(deposit.cell, marketId);
      if (!burgId) continue;

      deposit.discovered = true;
      operations.push(this.createOperation(operations.length + 1, deposit, burgId, marketId, true));
      discovered += 1;
    }

    setMineOperations(operations);
    return { discovered, upgraded, connected };
  }

  /**
   * One State's annual survey of its own land and the unclaimed land beyond it
   * (docs/plan/iron-supply.md §4 option A). Unlike the legacy bulk `prospect()` command,
   * this is deliberately limited to land the survey party can plausibly reach
   * from that State. River-borne gold and iron are favoured when the State
   * already controls part of the same river; shallow iron can also be found
   * from oxidised outcrops, wetland signs, or (with strong Engineering) a
   * magnetic anomaly. It reveals at most one site and never creates a mine
   * or assigns political ownership.
   */
  prospectForState(input: StateProspectingInput): StateProspectingResult {
    const { cells } = getWorldContext().pack;
    if (!cells.c || !cells.state) return { discovered: false };
    const reachable = this.getReachableSurveyCells(input.stateId);
    if (!reachable.size) return { discovered: false };

    const ownRiverIds = new Set<number>();
    for (const cellId of cells.i) {
      if (cells.state[cellId] !== input.stateId) continue;
      const riverId = cells.r?.[cellId] ?? 0;
      if (riverId) ownRiverIds.add(riverId);
    }

    const candidates = getMineralDeposits()
      .filter(
        deposit =>
          !deposit.exhausted &&
          !deposit.discovered &&
          (cells.state[deposit.cell] === 0 || cells.state[deposit.cell] === input.stateId) &&
          reachable.has(deposit.cell)
      )
      .map(deposit =>
        this.scoreStateSurveyCandidate(
          deposit,
          reachable.get(deposit.cell) ?? MAX_STATE_SURVEY_HOPS,
          ownRiverIds,
          input
        )
      )
      .filter((candidate): candidate is SurveyCandidate => candidate !== null)
      .sort((a, b) => b.score - a.score || a.deposit.i - b.deposit.i);
    const candidate = candidates[0];
    if (!candidate || input.random() > candidate.discoveryChance) return { discovered: false };

    candidate.deposit.discovered = true;
    return {
      discovered: true,
      cellId: candidate.deposit.cell,
      commodity: candidate.deposit.primaryCommodity,
      method: candidate.method
    };
  }

  /**
   * Frontier towns redraw market catchments after they are founded. An already-opened
   * mine must follow that coverage — otherwise it keeps drawing labour from the old
   * capital hinterland and delivering Ore to a market that no longer owns the site.
   */
  reanchorOperations(): number {
    const marketById = new Set(getMarkets().map(market => market.i));
    const marketColumn = getMarketCellColumn();
    const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
    const operations = getMineOperations();
    // The market each mine's territory gives it now. A market drawn over works whose adults cannot crew them
    // keeps them idle: in 2103 a new market of 1.6 points of adults took 2.9 points of iron works, which stood
    // without a crew for eleven months until it dissolved (docs/plan/arms-stockpile.md §9.13 H30). Works moving
    // to such a market stay with the market that crewed them, while it exists.
    const targets = new Map<MineOperation, number>();
    const moving = new Map<number, MineOperation[]>();
    for (const operation of operations) {
      if (!operation.active || operation.debugPin?.anchor) continue;
      const deposit = depositsById.get(operation.depositId);
      if (!deposit || deposit.exhausted) continue;
      const marketId = marketColumn[deposit.cell] ?? 0;
      if (!marketId || !marketById.has(marketId)) continue;
      targets.set(operation, marketId);
      if (marketId !== operation.marketId && marketById.has(operation.marketId)) {
        const list = moving.get(marketId) ?? [];
        list.push(operation);
        moving.set(marketId, list);
      }
    }
    if (worksCrewCheck)
      for (const [marketId, list] of moving)
        if (!worksCrewCheck(marketId, list)) for (const operation of list) targets.set(operation, operation.marketId);

    let reanchored = 0;
    for (const [operation, marketId] of targets) {
      const deposit = depositsById.get(operation.depositId)!;
      const burgId =
        marketId === operation.marketId && getWorldContext().pack.burgs[operation.burgId]?.market === marketId
          ? operation.burgId
          : this.findNearestBurgId(deposit.cell, marketId);
      if (!burgId) continue;
      if (operation.marketId === marketId && operation.burgId === burgId) continue;
      operation.marketId = marketId;
      operation.burgId = burgId;
      // Same as a newly opened mine: staff immediately, then let the next January
      // reconcile pull the crew down toward the new market's actual adults.
      if (operation.workers <= 0 && !operation.debugPin?.workers) operation.workers = getMineRequiredWorkers(deposit);
      reanchored += 1;
    }
    return reanchored;
  }

  /**
   * Opens only already-discovered deposits that have become part of a market area. A deposit inside a
   * State gets a supply trail first, as `prospect()` gave one (docs/plan/iron-supply.md §4 option A).
   */
  openDiscoveredAccessibleOperations(): number {
    this.reanchorOperations();
    const { cells } = getWorldContext().pack;
    const marketById = new Set(getMarkets().map(market => market.i));
    const marketColumn = getMarketCellColumn();
    const operations = getMineOperations();
    const operationDepositIds = new Set(operations.map(operation => operation.depositId));
    let opened = 0;
    for (const deposit of getMineralDeposits()) {
      if (!deposit.discovered || deposit.exhausted || operationDepositIds.has(deposit.i)) continue;
      const marketId = marketColumn[deposit.cell] ?? 0;
      if (!marketId || !marketById.has(marketId)) continue;
      if ((cells.state?.[deposit.cell] ?? 0) > 0) this.ensureNetworkAccess(deposit);
      deposit.accessibility = this.getAccessibility(deposit.cell);
      if (deposit.accessibility < PROSPECTING_ACCESSIBILITY) continue;
      const burgId = this.findNearestBurgId(deposit.cell, marketId);
      if (!burgId) continue;
      operations.push(this.createOperation(operations.length + 1, deposit, burgId, marketId, true));
      operationDepositIds.add(deposit.i);
      opened++;
    }
    if (opened) setMineOperations(operations);
    return opened;
  }

  private getReachableSurveyCells(stateId: number): Map<number, number> {
    const { cells } = getWorldContext().pack;
    const queue: Array<{ cellId: number; hops: number }> = [];
    const reachable = new Map<number, number>();
    for (const cellId of cells.i) {
      if (cells.state[cellId] !== stateId || cells.h[cellId] < 20) continue;
      reachable.set(cellId, 0);
      queue.push({ cellId, hops: 0 });
    }
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      if (current.hops >= MAX_STATE_SURVEY_HOPS) continue;
      for (const neighborId of cells.c[current.cellId] ?? []) {
        if (reachable.has(neighborId) || cells.h[neighborId] < 20) continue;
        const owner = cells.state[neighborId];
        if (owner && owner !== stateId) continue;
        reachable.set(neighborId, current.hops + 1);
        queue.push({ cellId: neighborId, hops: current.hops + 1 });
      }
    }
    return reachable;
  }

  private scoreStateSurveyCandidate(
    deposit: MineralDeposit,
    hops: number,
    ownRiverIds: ReadonlySet<number>,
    input: StateProspectingInput
  ): SurveyCandidate | null {
    const { cells } = getWorldContext().pack;
    const isRiverPannable =
      (deposit.type === "placer" && deposit.commodities.includes("gold")) || deposit.type === "ironSand";
    const sameRiver = Boolean(cells.r?.[deposit.cell] && ownRiverIds.has(cells.r[deposit.cell]));
    const geography = clampSkill(input.geography);
    const engineering = clampSkill(input.engineering);
    const advantage = Math.max(-100, Math.min(100, input.surveyAdvantage));

    if (isRiverPannable && sameRiver) {
      return {
        deposit,
        method: "riverPanning",
        score:
          (deposit.type === "ironSand" ? 150 : 160) + geography * 1.2 + engineering * 0.25 + advantage * 0.2 - hops * 4,
        discoveryChance: Math.min(
          0.88,
          0.18 + geography * 0.005 + engineering * 0.0015 + Math.max(0, advantage) * 0.001
        )
      };
    }

    const evidence = new Set(deposit.surveyEvidence ?? []);
    if (evidence.has("magneticAnomaly") && engineering >= 70) {
      return {
        deposit,
        method: "magneticSurvey",
        score: 155 + engineering * 1.05 + geography * 0.2 + advantage * 0.18 - hops * 4,
        discoveryChance: Math.min(0.82, 0.1 + engineering * 0.006 + Math.max(0, advantage) * 0.0015)
      };
    }
    if (evidence.has("ironOxideOutcrop") || evidence.has("copperOxideOutcrop")) {
      return {
        deposit,
        method: "surfaceObservation",
        score: 132 + engineering * 0.9 + geography * 0.3 + advantage * 0.16 - hops * 4,
        discoveryChance: Math.min(0.76, 0.09 + engineering * 0.005 + geography * 0.001 + Math.max(0, advantage) * 0.001)
      };
    }
    if (evidence.has("bogIron")) {
      return {
        deposit,
        method: "wetlandSurvey",
        score: 128 + geography * 0.85 + engineering * 0.45 + advantage * 0.16 - hops * 4,
        discoveryChance: Math.min(
          0.74,
          0.08 + geography * 0.0045 + engineering * 0.002 + Math.max(0, advantage) * 0.001
        )
      };
    }

    return {
      deposit,
      method: "geologicalSurvey",
      score: 70 + engineering * 1.1 + geography * 0.35 + advantage * 0.15 + deposit.richness * 5 - hops * 4,
      discoveryChance: Math.min(0.7, 0.05 + engineering * 0.004 + geography * 0.0015 + Math.max(0, advantage) * 0.001)
    };
  }

  /**
   * Commissions a "trails" route from an inaccessible deposit's cell to the
   * nearest already-connected cell or Burg, staying inside the deposit's own
   * State (falls back to the unrestricted connector for unclaimed cells). A
   * no-op when the cell is already on the route network, or when `pack` lacks
   * adjacency data (minimal test fixtures). Returns true when a trail was added.
   */
  private ensureNetworkAccess(deposit: MineralDeposit): boolean {
    const { cells } = getWorldContext().pack;
    if (!cells.c) return false;

    const alreadyConnected = Boolean(cells.routes?.[deposit.cell] && Object.keys(cells.routes[deposit.cell]).length);
    if (alreadyConnected) return false;

    const stateId = cells.state?.[deposit.cell] ?? 0;
    const route = stateId ? Routes.connectFrontier(deposit.cell, stateId) : Routes.connect(deposit.cell);
    return Boolean(route);
  }

  /** Settles one Economy production month and decrements recoverable reserves. */
  produceMonth(): void {
    const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
    const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));

    for (const deposit of depositsById.values()) this.replenishRenewableYields(deposit);
    for (const operation of getMineOperations()) {
      const deposit = depositsById.get(operation.depositId);
      if (!operation.active || !deposit || deposit.exhausted) continue;
      recordHiringPrices(operation, getMineHiringPrices(operation, deposit));
      recordStockDemand(operation, getMineOreGoodIds(deposit), getOreStockDemand);
    }

    const observe = getExtractionObserver()?.mine;
    for (const operation of getMineOperations()) {
      const deposit = depositsById.get(operation.depositId);
      if (!deposit || deposit.exhausted || !operation.active) {
        observe?.({
          mineId: operation.i,
          depositId: operation.depositId,
          marketId: operation.marketId,
          burgId: operation.burgId,
          stoppedBy: !deposit ? "noDeposit" : deposit.exhausted ? "exhausted" : "inactive",
          yields: []
        });
        operation.active = false;
        continue;
      }

      const steamDrainage = Math.min(1, operation.drainage + getMineSteamDrainageBonus(operation.i));
      const extractionFactor = getMineExtractionFactor({ ...operation, drainage: steamDrainage }, deposit);
      const annualOutput: Partial<Record<MineralCommodity, number>> = {};
      let outputValue = 0;
      const yields: MineMonthObservation["yields"] | undefined = observe ? [] : undefined;
      const haul = getMineHaul(operation, deposit);
      let haulage = 0;

      for (const yieldInfo of getWorkedYields(deposit.yields, getWorksStateId(operation.burgId))) {
        const good = goodsByName.get(getMinedGoodName(yieldInfo.commodity));
        if (!good || !isGoodEnabled(good) || yieldInfo.reserveTons <= 0) {
          yields?.push({
            commodity: yieldInfo.commodity,
            goodId: good?.i,
            gate: !good || !isGoodEnabled(good) ? "noGood" : "noReserve"
          });
          continue;
        }
        const priceRatio = getMineHeadPriceRatio(operation.marketId, good, haul);
        if (!operation.debugPin?.ignoreMarketPrice && priceRatio <= EXTRACTION_UNSOLD_PRICE_RATIO) {
          yields?.push({ commodity: yieldInfo.commodity, goodId: good.i, gate: "unsoldPrice", priceRatio });
          continue;
        }
        const market = Markets.get(operation.marketId);
        const existingStock = market?.goods?.[good.i]?.stock ?? 0;
        const marketDemand = market?.rawGoodDemand?.[good.i] ?? 0;
        if (MODERN_DEMAND_GATED_COMMODITIES.has(yieldInfo.commodity) && !(marketDemand > 0) && existingStock >= 1) {
          yields?.push({ commodity: yieldInfo.commodity, goodId: good.i, gate: "modernNoDemand", priceRatio });
          continue;
        }

        const potentialAnnual = yieldInfo.annualCapacityTons * extractionFactor;
        // Reserves stay in tonnes; the market counts precious metals in kg (goodUnits.ts).
        const unitsPerTon = getGoodUnitsPerTon(good);
        let requestedUnits = Math.min(yieldInfo.reserveTons, potentialAnnual / 12) * unitsPerTon;
        if (MODERN_DEMAND_GATED_COMMODITIES.has(yieldInfo.commodity) && !(marketDemand > 0)) {
          requestedUnits = Math.min(requestedUnits, Math.max(0, 1 - existingStock));
        }
        const supplied = Markets.addMineSupply(operation.marketId, good.i, requestedUnits);
        yields?.push({
          commodity: yieldInfo.commodity,
          goodId: good.i,
          gate: supplied > 0 ? "ok" : "nothingSupplied",
          priceRatio,
          requestedUnits,
          suppliedUnits: supplied
        });
        if (supplied <= 0) continue;
        outputValue += getMarketValue(operation.marketId, good.i, supplied, good.value);
        haulage += supplied * getMineHaulagePerUnit(good, haul);
        const suppliedTons = supplied / unitsPerTon;
        yieldInfo.reserveTons = rn(Math.max(0, yieldInfo.reserveTons - suppliedTons), 4);
        annualOutput[yieldInfo.commodity] = rn(Math.min(yieldInfo.reserveTons + suppliedTons, potentialAnnual), 4);
      }

      operation.annualOutputTons = annualOutput;
      if (observe && yields) {
        const requiredWorkers = getMineRequiredWorkers(deposit);
        observe({
          mineId: operation.i,
          depositId: operation.depositId,
          marketId: operation.marketId,
          burgId: operation.burgId,
          workers: operation.workers,
          requiredWorkers,
          factors: {
            workers: Math.min(1, operation.workers / requiredWorkers),
            technology: operation.technology,
            investment: 1 + MINE_TECH_BONUS_MAX * (operation.toolsInvestmentStock ?? 0),
            drainage: getMineDrainageFactor({ drainage: steamDrainage }, deposit),
            fuelAccess: operation.fuelAccess,
            accessibility: isMineHaulageFreightEnabled() ? 1 : deposit.accessibility
          },
          extractionFactor,
          haulageKm: haul.km,
          yields
        });
      }
      settleExtractionPayment({
        marketId: operation.marketId,
        burgId: operation.burgId,
        people:
          getMineEmploymentPeople(deposit, operation) *
          Math.min(1, operation.workers / getMineRequiredWorkers(deposit)),
        outputValue,
        haulage,
        royaltyAccount: mineRoyaltyAccount(operation)
      });
      deposit.exhausted = deposit.yields.every(
        yieldInfo => yieldInfo.reserveTons <= 0 && !(yieldInfo.annualRechargeTons && yieldInfo.annualRechargeTons > 0)
      );
      if (deposit.exhausted) operation.active = false;
    }
  }

  /**
   * Debug command `debug.mines.open` (docs/plan/simulation-debug-commands.md §5.4): opens a mine on
   * any deposit, whatever its accessibility or discovery. An omitted market is the one covering
   * the deposit's cell, an omitted town the market's nearest; a given one is kept (`anchor`).
   */
  openForDebug(deposit: MineralDeposit, choice: { burgId?: number; marketId?: number }): MineOperation {
    const burgs = getWorldContext().pack.burgs;
    let marketId = choice.marketId;
    if (marketId === undefined && choice.burgId !== undefined) marketId = burgs[choice.burgId]?.market ?? 0;
    marketId ??= getMarketCellColumn()[deposit.cell] ?? 0;
    if (!marketId || !getMarkets().some(market => market.i === marketId))
      throw new Error(`No market for the mine on deposit ${deposit.i}; give marketId`);
    const burgId = choice.burgId ?? this.findNearestBurgId(deposit.cell, marketId);
    if (!burgId) throw new Error(`Market ${marketId} has no town for the mine; give burgId`);
    const operations = getMineOperations();
    const id = operations.reduce((max, operation) => Math.max(max, operation.i), 0) + 1;
    const operation = this.createOperation(id, deposit, burgId, marketId);
    if (choice.burgId !== undefined || choice.marketId !== undefined) operation.debugPin = { anchor: true };
    operations.push(operation);
    setMineOperations(operations);
    return operation;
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

  private createOperation(
    id: number,
    deposit: MineralDeposit,
    burgId: number,
    marketId: number,
    developed = false
  ): MineOperation {
    return {
      i: id,
      depositId: deposit.i,
      burgId,
      marketId,
      // Newly opened mines staff up immediately; annual reconciliation (basicEmployment.ts)
      // pulls this back down toward the Burg's actually-available adults over subsequent years.
      workers: getMineRequiredWorkers(deposit),
      technology: developed ? 1.1 : 1,
      drainage: this.getDrainage(deposit.depth, developed),
      fuelAccess: developed ? (deposit.accessibility >= 0.6 ? 0.8 : 0.7) : 0.65,
      toolsInvestmentStock: 0,
      annualOutputTons: {},
      active: true
    };
  }

  private getDrainage(depth: "surface" | "shallow" | "deep", developed: boolean): number {
    if (depth === "surface") return 1;
    if (depth === "shallow") return developed ? 0.9 : 0.75;
    return developed ? 0.7 : 0.5;
  }

  /** Restores renewable wetland iron gradually while respecting its standing-reserve ceiling. */
  private replenishRenewableYields(deposit: MineralDeposit): void {
    for (const yieldInfo of deposit.yields) {
      if (!yieldInfo.annualRechargeTons || yieldInfo.annualRechargeTons <= 0) continue;
      const ceiling = yieldInfo.reserveCeilingTons ?? Number.POSITIVE_INFINITY;
      yieldInfo.reserveTons = Math.min(ceiling, rn(yieldInfo.reserveTons + yieldInfo.annualRechargeTons / 12, 4));
    }
  }

  private getAccessibility(cell: number): number {
    const cells = getWorldContext().pack.cells;
    const hasRiver = Boolean(cells.r[cell]);
    const hasRoute = Boolean(cells.routes?.[cell] && Object.keys(cells.routes[cell]).length);
    const hasHaven = Boolean(cells.haven?.[cell]);
    return Math.min(1, 0.35 + (hasRiver ? 0.15 : 0) + (hasRoute ? 0.25 : 0) + (hasHaven ? 0.15 : 0));
  }
}

interface SurveyCandidate {
  readonly deposit: MineralDeposit;
  readonly method: SurveyMethod;
  readonly score: number;
  readonly discoveryChance: number;
}

function clampSkill(skill: number): number {
  return Number.isFinite(skill) ? Math.max(0, Math.min(100, skill)) : 0;
}

export const MineOperations = new MineOperationsModule();
