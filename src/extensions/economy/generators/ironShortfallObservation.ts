/**
 * The loss the iron shortfall makes, by market (docs/plan/iron-distribution.md §5 J-1 option D3): the yardstick that
 * replaces the empty days of Iron Ingot, which counted as a failure the empty shelves of markets whose people make do
 * without the iron. Read-only; nothing here writes to the world.
 *
 * Each loss is counted in its own unit and priced for the total:
 *  - farms (option F-farm): the field work-days a short farm tool stock adds (getFarmToolLabourMultiplier), priced at
 *    the subsistence wage, and the harvest those days leave unworked where the village lacks the hands
 *    (cropLaborCoverage), priced at the staple's price.
 * The towns' tools, the ships' and the houses' nails add their losses here when options F-town, F-ship and F-house
 * give them one.
 *
 * Yearly rates at the current fields and stock. The harvest lost is read on the year: the extra days are taken off the
 * year's unworked days, though the shortage falls in the peak months (getCropLaborCoverageByCell), so it is an estimate.
 * The harvest is the normal year's (cultivated ha × yield × coverage), without the weather.
 */

import { getCropLaborCoverage, getCultivatedArea, getFarmLaborRequired, getYieldPerArea } from "../context/agriculture";
import { getMarketCellColumn } from "../context/cellTables";
import { getGoods, getMarkets, getWorldContext } from "../economyContext";
import { getFarmToolLabourMultiplier, WORKABLE_DAYS_PER_ADULT } from "./agriculturalLandUse";
import { resolveAgTechStockByCell } from "./developmentPotential";
import { getStapleFoodGood } from "./foodProduction";
import { WAIN_KG } from "./goodMeasureCatalog";
import { getIngotGoodName, getOreAndIngotWorksByMarket } from "./mineralResources";
import { getSubsistenceWage } from "./subsistenceWage";

/** The name the ore and ingot works carry for Iron Ingot (getOreAndIngotWorksByMarket). */
const IRON_INGOT_WORKS_NAME = getIngotGoodName("iron");

/** The iron goods whose stock the yardstick of empty days reads. */
export const IRON_YARDSTICK_GOODS = ["Iron Ingot", "Tools", "Nails", "Cauldrons", "Arms", "Horseshoes", "Harnesses"];

export interface IronFarmLoss {
  /** Cultivated hectares. */
  hectares: number;
  /** Field work-days a year the fields need with the farm tool stock they feel. */
  fieldDays: number;
  /** Of those, the days the short stock adds. */
  extraFieldDays: number;
  /** Tonnes of the normal year's harvest. */
  harvestTonnes: number;
  /** Tonnes the extra days leave unharvested. */
  harvestLossTonnes: number;
  /** The extra days at the subsistence wage. */
  extraFieldDaysValue: number;
  /** The harvest lost at the staple's price. */
  harvestLossValue: number;
}

export interface IronShortfallMarket {
  marketId: number;
  /** Whether the market has a furnace pouring Iron Ingot. */
  ironWorks: boolean;
  /** Stock of each iron good (IRON_YARDSTICK_GOODS), by name. */
  stock: Record<string, number>;
  farm: IronFarmLoss;
  /** All losses priced. */
  lossValue: number;
}

export interface IronShortfallObservation {
  markets: IronShortfallMarket[];
  total: { farm: IronFarmLoss; lossValue: number };
}

function emptyFarmLoss(): IronFarmLoss {
  return {
    hectares: 0,
    fieldDays: 0,
    extraFieldDays: 0,
    harvestTonnes: 0,
    harvestLossTonnes: 0,
    extraFieldDaysValue: 0,
    harvestLossValue: 0
  };
}

function addFarmLoss(into: IronFarmLoss, from: IronFarmLoss): void {
  for (const key of Object.keys(into) as (keyof IronFarmLoss)[]) into[key] += from[key];
}

/**
 * The share of the year's crop work done without the extra days of a short stock: the unworked days go first to the
 * extra days, the rest stays unworked over the fewer days needed.
 */
export function coverageWithoutShortfall(coverage: number, fieldDays: number, multiplier: number): number {
  if (!(fieldDays > 0) || !(multiplier > 1)) return coverage;
  const extra = fieldDays * (1 - 1 / multiplier);
  const unworked = Math.max(0, (1 - coverage) * fieldDays - extra);
  return Math.min(1, 1 - unworked / (fieldDays / multiplier));
}

export function observeIronShortfall(): IronShortfallObservation {
  const world = getWorldContext();
  const populationRate = Math.max(1, world.populationRate ?? 1000);
  const area = getCultivatedArea();
  const yieldPerArea = getYieldPerArea();
  const labour = getFarmLaborRequired();
  const coverage = getCropLaborCoverage();
  const marketByCell = getMarketCellColumn();
  const stockByCell = resolveAgTechStockByCell(area.length);
  const farms = new Map<number, IronFarmLoss>();
  for (let cell = 0; cell < area.length; cell++) {
    const hectares = area[cell] || 0;
    const marketId = marketByCell[cell];
    if (!(hectares > 0) || !marketId) continue;
    const multiplier = getFarmToolLabourMultiplier(stockByCell[cell] ?? 1);
    const fieldDays = Math.max(0, labour[cell] || 0) * populationRate * WORKABLE_DAYS_PER_ADULT;
    const covered = coverage.length === area.length ? Math.min(1, Math.max(0, coverage[cell] ?? 1)) : 1;
    const potentialTonnes = (hectares * Math.max(0, yieldPerArea[cell] || 0)) / 1000;
    const farm = farms.get(marketId) ?? emptyFarmLoss();
    farm.hectares += hectares;
    farm.fieldDays += fieldDays;
    farm.extraFieldDays += fieldDays * (1 - 1 / multiplier);
    farm.harvestTonnes += potentialTonnes * covered;
    farm.harvestLossTonnes += potentialTonnes * (coverageWithoutShortfall(covered, fieldDays, multiplier) - covered);
    farms.set(marketId, farm);
  }

  const staple = getStapleFoodGood();
  const works = getOreAndIngotWorksByMarket();
  const total = { farm: emptyFarmLoss(), lossValue: 0 };
  const markets: IronShortfallMarket[] = [];
  const goodIds = new Map(getGoods().map(good => [good.name, good.i]));
  for (const market of getMarkets()) {
    if (!market) continue;
    const farm = farms.get(market.i) ?? emptyFarmLoss();
    // The wage is a labour point's month (1,000 person-months); a person-month holds a twelfth of the year's days.
    const dayWage = getSubsistenceWage(market) / 1000 / (WORKABLE_DAYS_PER_ADULT / 12);
    const staplePrice = (staple && market.goods[staple.i]?.price) || staple?.value || 0;
    farm.extraFieldDaysValue = farm.extraFieldDays * dayWage;
    farm.harvestLossValue = ((farm.harvestLossTonnes * 1000) / WAIN_KG) * staplePrice;
    const lossValue = farm.extraFieldDaysValue + farm.harvestLossValue;
    const stock: Record<string, number> = {};
    for (const name of IRON_YARDSTICK_GOODS) {
      const id = goodIds.get(name);
      if (id !== undefined) stock[name] = Math.max(0, market.goods[id]?.stock ?? 0);
    }
    markets.push({
      marketId: market.i,
      ironWorks: works.get(market.i)?.has(IRON_INGOT_WORKS_NAME) ?? false,
      stock,
      farm,
      lossValue
    });
    addFarmLoss(total.farm, farm);
    total.lossValue += lossValue;
  }
  return { markets, total };
}
