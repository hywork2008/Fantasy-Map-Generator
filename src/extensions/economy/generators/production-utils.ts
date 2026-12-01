import { sum } from "d3";
import type { CropCalendar, PlantingCohort } from "../../../data/cropCalendars";
import { DEFAULT_CULTURE_TYPE, type Zone } from "../../hostTypes";
import { rn } from "../../hostUtils";
import {
  getCultivableArea,
  getCultivatedArea,
  getFoodPotential,
  getGoodCellColumn,
  getGoods,
  getIrrigatedArea,
  getIrrigationDeliveredWater,
  getMarketCellColumn,
  getMarkets,
  getSimulationMonth,
  getWorldContext
} from "../economyContext";
import { getCropOutputMix } from "./agriculturalLandUse";
import { getMarketPriceLevel } from "./currencySufficiency";
import { getMilkOutput } from "./dairy";
import {
  dispatchDomesticatedFauna,
  getGrazedMonthlyOfftakeHeads,
  getRuralEcosystemDetail,
  isManagedHerdGood
} from "./faunaPopulation";
import { getForestStockMultiplier } from "./forestStock";
import { type Good, Goods, isGoodEnabled } from "./goods-generator";
import { getHusbandryCareFactor, isGrazedLivestockGood } from "./husbandry";
import { animalsPerMarketHead } from "./liveAnimalScale";
import { livestockFeedMonth } from "./livestockFeedState";
import type { Market } from "./marketTypes";
import { isMineSuppliedGoodName } from "./mineralResources";
import { getFishingWorkerFactor, getHuntingGameOutput, previewHuntingGameOutput } from "./ruralOccupationAllocation";
import { getSeasonalCropPlan, readAgriculturalClimate } from "./seasonalCropClimate";
import { getPerennialHarvestOutputs } from "./viticulture";
import { getWoolOutput } from "./woolProduction";

export const BONUS_RURAL_PRODUCTION = 0.25;
export const MAX_BONUS_PRODUCTION = 5;
/**
 * Rolls (hides of 25 kg) of leather per lot of game: a lot is some 230 kg of carcasses, about four deer, whose
 * hides are 3 kg each (goods-physical-units.md §28).
 */
export const LEATHER_ROLLS_PER_GAME_LOT = 0.5;
/**
 * Lots (100 kg) of beeswax per barrel of honey: a 168 kg barrel gives 1 kg of wax for every 20 kg of honey
 * (goods-physical-units.md §26).
 */
export const BEESWAX_LOTS_PER_HONEY_LOT = 168 / 20 / 100;

let zoneCellSets: Map<number, Set<number>> | null = null;
let zoneCellSetsSource: Zone[] | null = null;

export function getZoneCellSets(): Map<number, Set<number>> {
  const zones = getWorldContext().pack.zones || [];
  if (zoneCellSets && zoneCellSetsSource === zones) return zoneCellSets;

  const sets = new Map<number, Set<number>>();
  for (const zone of zones) sets.set(zone.i, new Set(zone.cells));
  zoneCellSets = sets;
  zoneCellSetsSource = zones;
  return sets;
}

export function getModifiers(good: Good, cellId: number): number {
  const mult = good.multipliers;
  if (!mult) return 1;

  const biomeId = getWorldContext().pack.cells.biomeCode[cellId];
  const cultureId = getWorldContext().pack.cells.culture[cellId];
  const stateId = getWorldContext().pack.cells.state[cellId];
  const religionId = getWorldContext().pack.cells.religion[cellId];

  const burgId = getWorldContext().pack.cells.burg[cellId];
  const cultureType =
    (burgId ? getWorldContext().pack.burgs[burgId]?.type : getWorldContext().pack.cultures[cultureId]?.type) ??
    DEFAULT_CULTURE_TYPE;

  let modifier =
    (mult.cultureType?.[cultureType] ?? 1) *
    (mult.culture?.[cultureId] ?? 1) *
    (mult.state?.[stateId] ?? 1) *
    (mult.religion?.[religionId] ?? 1) *
    (mult.biome?.[biomeId] ?? 1);

  if (mult.zone) {
    const sets = getZoneCellSets();
    for (const zoneIdStr in mult.zone) {
      const value = mult.zone[+zoneIdStr];
      if (value === undefined || value === 1) continue;
      if (sets.get(+zoneIdStr)?.has(cellId)) modifier *= value;
    }
  }

  return modifier;
}

/** Wood supply is proportional to the cell's single standing-timber stock. */
function getForestStockProductionMultiplier(good: Good, cellId: number): number {
  if (good.name !== "Wood") return 1;
  return getForestStockMultiplier(cellId);
}

function getCalendarForGood(good: Good, cellId: number, irrigated?: boolean): CropCalendar | null {
  const profile = good.crop?.calendar ?? good.perennialCrop?.calendar;
  if (!profile) return null;
  const climate = readAgriculturalClimate(getWorldContext(), cellId);
  const cohort: PlantingCohort | undefined = profile.allowsPlantingCohorts
    ? ((cellId % 3) as PlantingCohort)
    : undefined;
  return getSeasonalCropPlan(profile, climate, irrigated ?? (getIrrigatedArea()[cellId] ?? 0) > 0, cohort).calendar;
}

/** Use the same normal climate and allocated irrigation as the annual farm calculation. */
export function getCurrentCropMix(
  world: Readonly<import("../../hostCore").WorldContext>,
  cellId: number,
  crops: readonly Good[]
) {
  return getCropOutputMix(world, cellId, crops, {
    climateByCell: id => readAgriculturalClimate(world, id),
    irrigationAtCell: id => {
      const area = getIrrigatedArea()[id] ?? 0;
      return {
        irrigated: area > 0,
        supplement: area > 0 ? (getIrrigationDeliveredWater()[id] ?? 0) / area : 0,
        fraction: Math.min(1, area / Math.max(getCultivableArea()[id] ?? 0, 1e-6))
      };
    }
  });
}

/** Month weight for a crop or perennial harvest. Non-crops return null. */
export function getCropHarvestWeight(good: Good, cellId: number, month: number, irrigated?: boolean): number | null {
  if (good.crop && irrigated === undefined) {
    const entries = getCurrentCropMix(
      getWorldContext(),
      cellId,
      getGoods().filter(g => g.crop && isGoodEnabled(g))
    ).filter(e => e.good.i === good.i);
    const total = entries.reduce((sum, e) => sum + e.share, 0);
    if (total > 0)
      return (
        entries.reduce(
          (sum, e) =>
            sum +
            e.share *
              (getCalendarForGood(good, cellId, e.irrigated)?.harvestWeights[
                Math.max(0, Math.min(11, Math.floor(month - 1)))
              ] ?? 0),
          0
        ) / total
      );
  }
  const calendar = getCalendarForGood(good, cellId, irrigated);
  if (!calendar) return null;
  return calendar.harvestWeights[Math.max(0, Math.min(11, Math.floor(month - 1)))] ?? 0;
}

/** Month weight for a crop or perennial labour requirement. Non-crops return null. */
export function getCropLabourWeight(good: Good, cellId: number, month: number): number | null {
  const calendar = getCalendarForGood(good, cellId);
  if (!calendar) return null;
  return calendar.labourWeights[Math.max(0, Math.min(11, Math.floor(month - 1)))] ?? 0;
}

/** Month weights of a cell's harvest over its current crop mix. Null where nothing is grown. */
export function getCellHarvestWeights(cellId: number): number[] | null {
  const crops = getGoods().filter(good => good.crop && isGoodEnabled(good));
  const weights = new Array<number>(12).fill(0);
  for (const entry of getCurrentCropMix(getWorldContext(), cellId, crops)) {
    const calendar = getCalendarForGood(entry.good, cellId, entry.irrigated);
    if (!calendar) continue;
    for (let month = 0; month < 12; month++) weights[month] += entry.share * calendar.harvestWeights[month];
  }
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return total > 0 ? weights.map(weight => weight / total) : null;
}

/**
 * Compatibility multiplier for production paths that express a good's amount as one normal
 * month. Crop calendars are annual weights, hence the ×12 preserves annual output. Livestock,
 * fish, and processed food deliberately remain outside crop harvest seasonality.
 */
export function getSeasonalFoodProductionMultiplier(good: Good, cellId: number, month: number): number {
  const weight = getCropHarvestWeight(good, cellId, month);
  return weight === null ? 1 : weight * 12;
}

function getSeasonalProductionMultiplier(good: Good, cellId: number): number {
  const seasonal = getSeasonalFoodProductionMultiplier(good, cellId, getSimulationMonth());

  return seasonal;
}

export type RuralProductionContribution = { goodId: number; amount: number };

export function getRuralCellPopulation(cellId: number): number {
  const cells = getWorldContext().pack.cells;
  if (cells.h[cellId] >= 20) return cells.pop[cellId];
  return sum(cells.c[cellId].map(neighborId => cells.pop[neighborId])) || 0;
}

/** Live rates are recomputed and withdrawn per settlement, never cached as production. */
export function getRuralLiveAnimalContributions(
  cellId: number,
  biomeProduction: Record<number, { goodId: number; production: number }[]>,
  preview = false
): RuralProductionContribution[] {
  const population = getRuralCellPopulation(cellId);
  if (!(population > 0)) return [];
  const cells = getWorldContext().pack.cells;
  const desired = new Map<number, number>();
  for (const { goodId, production } of biomeProduction[cells.biomeCode[cellId]] ?? [])
    desired.set(goodId, (desired.get(goodId) ?? 0) + population * production);
  const bonusId = getGoodCellColumn()[cellId];
  if (bonusId)
    desired.set(
      bonusId,
      (desired.get(bonusId) ?? 0) + Math.min(population * BONUS_RURAL_PRODUCTION, MAX_BONUS_PRODUCTION)
    );
  // Managed grazed herds sell their natural increase and surplus, wherever the herd is kept.
  const herdBased = getRuralEcosystemDetail() === "detailed";
  if (herdBased)
    for (const good of getGoods())
      if (isManagedHerdGood(good.name) && isGoodEnabled(good))
        desired.set(good.i, getGrazedMonthlyOfftakeHeads(cellId, good) / animalsPerMarketHead(good.name));
  const result: RuralProductionContribution[] = [];
  for (const [goodId, base] of desired) {
    const good = Goods.get(goodId);
    if (!good?.tags.includes("liveAnimal") || !isGoodEnabled(good)) continue;
    const grazed = isManagedHerdGood(good.name);
    const workers = isGrazedLivestockGood(good.name) && !herdBased ? getHusbandryCareFactor(cellId) : 1;
    const seasonal = good.tags.includes("food")
      ? getSeasonalFoodProductionMultiplier(good, cellId, livestockFeedMonth())
      : 1;
    const units = dispatchDomesticatedFauna(
      cellId,
      good,
      grazed && herdBased ? base : base * workers * getModifiers(good, cellId) * seasonal,
      preview
    );
    if (units > 0) result.push({ goodId, amount: units });
  }
  return result;
}

/** Forest/wetland gathered goods whose harvest effort scales down when local market prices are depressed. */
const GATHERED_FORAGE_GOODS = new Set(["Resin", "Medicinal herbs", "Reeds"]);

let cachedMarketsSource: readonly Market[] | null = null;
let cachedMarketsById = new Map<number, Market>();

function findMarketById(marketId: number): Market | undefined {
  const markets = getMarkets();
  if (markets !== cachedMarketsSource) {
    cachedMarketsSource = markets;
    cachedMarketsById = new Map();
    for (const market of markets) if (market) cachedMarketsById.set(market.i, market);
  }
  return cachedMarketsById.get(marketId);
}

/**
 * Source-side gathering effort (0.05..1) for wild-gathered forest/wetland goods: when the local
 * market trades below base value (priceRatio < 1), villagers reduce gathering effort linearly down
 * to the 5% minimum near the 0.25 price floor (`PRICE_FLOOR_FACTOR`) rather than hauling unsaleable
 * harvests to market. Read-only, so it applies consistently to both live runs and previews.
 */
export function getGatheredForageEffort(cellId: number, good: Good): number {
  if (!GATHERED_FORAGE_GOODS.has(good.name) || !(good.value > 0)) return 1;
  const marketId = getMarketCellColumn()?.[cellId];
  if (!marketId) return 1;
  const market = findMarketById(marketId);
  if (!market || market.rawGoodDemand === undefined) return 1;
  const price = market.goods?.[good.i]?.price;
  if (!(typeof price === "number" && price > 0)) return 1;
  const base = good.value * getMarketPriceLevel(market);
  if (!(base > 0)) return 1;
  const ratio = price / base;
  if (ratio >= 1) return 1;
  return Math.max(0.05, Math.min(1, (ratio - 0.25) / 0.75));
}

/**
 * Returns rural quantities for this cell. The cached market index excludes live
 * animals; live dispatches include seasonal factors and must run each settlement.
 *
 * `options.preview` (default false, i.e. real/mutating): Game and livestock amounts are
 * capped by Phase 2's fauna stock model (faunaPopulation.ts §4), which by default *draws down*
 * (culls) that stock as a side effect. The real production pipeline (markets-generator.ts) wants
 * that. Every other caller — map redraw (draw-goods.ts/economyWebglLayers.ts), CellInfo/tooltip
 * hover (tooltipHandler.ts), the Goods editor's cell preview — only wants to know what *would* be
 * produced and must stay read-only per the Renderer-purity rule (AGENTS.md §1); pass
 * `{ preview: true }` there. Omitting it previously culled live animals on every mouse-over/redraw
 * (found 2026-08-07).
 */
export function getRuralProductionContributions(
  cellId: number,
  biomeProduction: Record<number, { goodId: number; production: number }[]>,
  options: { preview?: boolean; excludeLiveAnimals?: boolean } = {}
): RuralProductionContribution[] {
  const { preview = false } = options;
  const worldContext = getWorldContext();
  const cells = worldContext.pack.cells;
  const population = getRuralCellPopulation(cellId);
  if (population <= 0) return [];

  const contributions: RuralProductionContribution[] = options.excludeLiveAnimals
    ? []
    : getRuralLiveAnimalContributions(cellId, biomeProduction, preview);
  for (const { goodId, production } of biomeProduction[cells.biomeCode[cellId]] || []) {
    const good = Goods.get(goodId);
    // Salt is a state-operated utility: saltworks.ts supplies it to city markets from
    // dedicated national sites. Excluding legacy biome entries also keeps older saves from
    // reintroducing scattered climate-agnostic Salt production.
    if (
      !good ||
      !isGoodEnabled(good) ||
      isMineSuppliedGoodName(good.name) ||
      good.name === "Salt" ||
      good.name === "Fodder" ||
      good.tags.includes("liveAnimal")
    )
      continue;

    // Rural Occupation Allocator (docs/plan/biome-goods-producer-ecosystem.md §3) gates these by
    // actual assigned workers instead of raw population — Phase 1 of that redesign.
    if (good.name === "Game") {
      const amount = preview ? previewHuntingGameOutput(cellId) : getHuntingGameOutput(cellId);
      if (amount > 0) {
        const hunted = amount * getModifiers(good, cellId);
        contributions.push({ goodId, amount: hunted });
        const leather = getGoods().find(candidate => candidate.name === "Leather");
        if (leather && isGoodEnabled(leather)) {
          contributions.push({ goodId: leather.i, amount: hunted * LEATHER_ROLLS_PER_GAME_LOT });
        }
      }
      continue;
    }

    const effort = getGatheredForageEffort(cellId, good);
    const amount = population * production * effort;
    const harvested = amount * getModifiers(good, cellId);
    contributions.push({ goodId, amount: harvested });
    // Beeswax is the comb left when the honey is harvested (goods-physical-units.md §26).
    if (good.name === "Honey") {
      const wax = getGoods().find(candidate => candidate.name === "Beeswax");
      if (wax && isGoodEnabled(wax))
        contributions.push({ goodId: wax.i, amount: harvested * BEESWAX_LOTS_PER_HONEY_LOT });
    }
  }

  // Vines and orchards are climate-, land-, and labour-gated. They intentionally carry no
  // biomeOutputByTag, so an olive grove cannot appear merely because a cell is scrubland.
  for (const output of getPerennialHarvestOutputs(cellId)) {
    const good = Goods.get(output.goodId);
    if (!good || !isGoodEnabled(good) || isMineSuppliedGoodName(good.name) || output.amount <= 0) continue;
    contributions.push({ goodId: output.goodId, amount: output.amount * getModifiers(good, cellId) });
  }

  // Milk (docs/plan/fauna-biome-realism.md §3 Phase K): local dairy-headcount-driven harvest,
  // mirroring Grapes above — see dairy.ts's module doc-comment. Cheese itself is a regular
  // burg-craft recipe good again (`{ Milk: 3, Salt/Vinegar }`, goods-generator.ts), restored so
  // Salt/Vinegar logistics and craft employment flow through the standard pipeline; Milk staying a
  // freshFood-tagged, cell-local harvest is what keeps Cheese-making tied to where the animals are.
  const milkGood = getGoods().find(good => good.name === "Milk");
  if (milkGood && isGoodEnabled(milkGood) && !isMineSuppliedGoodName(milkGood.name)) {
    const amount = getMilkOutput(cellId);
    if (amount > 0) contributions.push({ goodId: milkGood.i, amount: amount * getModifiers(milkGood, cellId) });
  }

  // Wool (docs/plan/fauna-biome-realism.md's Wool/Sheep investigation, 2026-08-08): local
  // Sheep-headcount-driven shearing yield, mirroring Milk above — see woolProduction.ts's module
  // doc-comment. Cloth stays a regular burg-craft recipe good (`recipes: [{ Wool: 1 }, ...]`,
  // goods-generator.ts), unchanged.
  const woolGood = getGoods().find(good => good.name === "Wool");
  if (woolGood && isGoodEnabled(woolGood) && !isMineSuppliedGoodName(woolGood.name)) {
    const amount = getWoolOutput(cellId);
    if (amount > 0) contributions.push({ goodId: woolGood.i, amount: amount * getModifiers(woolGood, cellId) });
  }

  const bonusGoodId = getGoodCellColumn()[cellId];
  if (bonusGoodId) {
    const good = Goods.get(bonusGoodId);
    if (
      good &&
      !good.perennialCrop &&
      !good.tags.includes("liveAnimal") &&
      isGoodEnabled(good) &&
      !isMineSuppliedGoodName(good.name) &&
      good.name !== "Salt" &&
      good.name !== "Fodder"
    ) {
      let bonus = Math.min(population * BONUS_RURAL_PRODUCTION, MAX_BONUS_PRODUCTION);
      if (good.name === "Fish") bonus *= getFishingWorkerFactor(cellId);
      contributions.push({ goodId: bonusGoodId, amount: bonus * getModifiers(good, cellId) });
    }
  }

  return contributions;
}

export function getCellProduction(
  cellId: number,
  biomeProduction: Record<number, { goodId: number; production: number }[]>,
  options: { preview?: boolean } = {}
): Record<number, number> {
  const produced: Record<number, number> = {};

  const add = (goodId: number, amount: number) => {
    produced[goodId] = rn((produced[goodId] || 0) + amount, 2);
  };

  for (const contribution of getRuralProductionContributions(cellId, biomeProduction, options)) {
    const good = Goods.get(contribution.goodId);
    if (!good) continue;
    // Grain is owned by Food Ledger land-use calculations. Its biome output is
    // retained only as a catalog compatibility value and must not make an intact
    // forest look like an active grain field on the Goods layer.
    if (good.tags.includes("stapleFood")) continue;
    const multiplier = getForestStockProductionMultiplier(good, cellId) * getSeasonalProductionMultiplier(good, cellId);
    add(contribution.goodId, contribution.amount * multiplier);
  }

  const cropGoods = getGoods().filter(good => good.crop && isGoodEnabled(good));
  const cropMix = getCurrentCropMix(getWorldContext(), cellId, cropGoods);
  const stapleOutput = getCellStapleFoodProduction(cellId);
  if (cropMix.length && stapleOutput > 0) {
    // The Food Ledger still settles this same total through its aggregate Grain commodity.
    // These separate entries are the crop-level local diet shown by the Goods layer/tooltips.
    for (const entry of cropMix) produced[entry.good.i] = (produced[entry.good.i] || 0) + stapleOutput * entry.share;
  } else {
    const stapleFoodGood = getGoods().find(good => good.tags.includes("stapleFood"));
    if (stapleFoodGood && stapleOutput > 0) {
      // Legacy catalogues without crop profiles retain the aggregate Grain display.
      produced[stapleFoodGood.i] = (produced[stapleFoodGood.i] || 0) + stapleOutput;
    }
  }

  return produced;
}

/**
 * Returns a cell's actual annual staple output using the same active-field
 * coverage calculation as FoodProduction's market Food Ledger. `cultivatedArea`
 * means a field is already planted and maintained; labour columns describe the
 * labour it requires for migration/employment, rather than cancelling the
 * field's production when city residents are counted in its food demand.
 * A missing agriculture slice intentionally produces zero: the renderer must
 * not fall back to the old biome-only Grain preview.
 */
export function getCellStapleFoodProduction(cellId: number): number {
  const world = getWorldContext();
  const cells = world.pack.cells;
  const cultivableArea = getCultivableArea();
  const cultivatedArea = getCultivatedArea();
  const foodPotential = getFoodPotential();
  const cellCount = cells?.i?.length ?? 0;
  if (
    cellId < 0 ||
    cellId >= cellCount ||
    cultivableArea.length !== cellCount ||
    cultivatedArea.length !== cellCount ||
    foodPotential.length !== cellCount
  )
    return 0;

  const cultivable = Math.max(0, cultivableArea[cellId] ?? 0);
  const cultivated = Math.max(0, cultivatedArea[cellId] ?? 0);
  const landCoverage = cultivable > 0 ? Math.min(1, cultivated / cultivable) : 0;
  return Math.max(0, foodPotential[cellId] * landCoverage);
}
