import { getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import {
  followsTechnologyPath,
  getPeriodStartStage,
  getTechnologyProgressEntries
} from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast, type TechnologyStage } from "@/generators/technologyTypes";
import { getDairyTargets, getGrapeTargets } from "../foodLots";
import { DEMAND_PRIORITY, type DemandCategory, type Good } from "../goodsGeneratorTypes";
import { isGoodDisabledInRegion } from "../regionGoods";

/** Raw, un-refrigerated foods introduced before the `freshFood` catalogue tag existed. */
export const FRESH_FOOD_GOOD_NAMES = new Set(["Fish", "Game", "Milk", "Shellfish", "Grapes"]);
const LEGACY_FRESH_FOOD_PROFILES: Readonly<Record<string, NonNullable<Good["freshFood"]>>> = {
  Fish: { householdDemandPerPopulationMonth: 0.25, preservationLaborPerUnit: 0.08 },
  Game: { householdDemandPerPopulationMonth: 0.2, preservationLaborPerUnit: 0.1 },
  Milk: {
    householdDemandPerPopulationMonth: getDairyTargets("europe1300").freshMilkLitersPerPersonYear / 12,
    householdDemandReferencePeoplePerPoint: 1000,
    maxFreshHouseholdShare: 0.05,
    preservationLaborPerUnit: 0.08
  },
  Shellfish: { householdDemandPerPopulationMonth: 0.15, preservationLaborPerUnit: 0.1 },
  Grapes: {
    householdDemandPerPopulationMonth: getGrapeTargets("europe1300").freshKilogramsPerPersonYear / 12,
    preservationLaborPerUnit: 0.06
  }
};
const LEGACY_PRESERVED_FOOD_NAMES = new Set(["Cheese", "Raisins", "Preserved food", "Stockfish"]);

/** Compatibility fallback for active legacy maps that have not been reloaded for tag migration. */
export function isFreshFoodGood(good: Pick<Good, "name" | "tags">): boolean {
  return good.tags.includes("freshFood") || FRESH_FOOD_GOOD_NAMES.has(good.name);
}

/** New catalogues declare this inline; the name fallback keeps existing saved maps compatible. */
export function getFreshFoodProfile(good: Pick<Good, "name" | "freshFood">): Good["freshFood"] | null {
  const profile = good.freshFood ?? LEGACY_FRESH_FOOD_PROFILES[good.name] ?? null;
  // Old standard Milk catalogues omitted their fixed 1,000-person reference basis.
  // Keep explicitly authored custom map-point rates unchanged.
  if (
    good.name === "Milk" &&
    profile &&
    profile.householdDemandReferencePeoplePerPoint === undefined &&
    profile.householdDemandPerPopulationMonth === getDairyTargets("europe1300").freshMilkLitersPerPersonYear / 12
  ) {
    return { ...profile, householdDemandReferencePeoplePerPoint: 1000 };
  }
  return profile;
}

/** Source-side demand in market units, respecting an explicitly declared population basis. */
export function getCellFreshFoodHouseholdDemand(
  good: Pick<Good, "name" | "freshFood">,
  populationPoints: number,
  populationRate: number
): number {
  const profile = getFreshFoodProfile(good);
  if (!profile) return 0;
  const demand = Math.max(0, populationPoints) * profile.householdDemandPerPopulationMonth;
  const reference = profile.householdDemandReferencePeoplePerPoint;
  if (reference === undefined) return demand;
  if (!(reference > 0) || !Number.isFinite(reference)) throw new Error("Invalid household demand population reference");
  return demand * (Math.max(1, populationRate || 1) / reference);
}

/** Shelf-stable outputs that may leave the source cell after its local reserve is filled. */
export function isPreservedFoodGood(good: Pick<Good, "name" | "tags">): boolean {
  return good.tags.includes("preservedFood") || LEGACY_PRESERVED_FOOD_NAMES.has(good.name);
}

export const DEMAND_TARGET_FACTORS: Record<DemandCategory, number> = {
  food: 0.2,
  utilities: 0.15,
  // One complete common wardrobe is replaced every four years. Production cycles are monthly,
  // so one normalized population lot requires 1 / (4 * 12) garment lots per cycle.
  clothing: 1 / 48,
  construction: 0.1,
  military: 0.08,
  hunting: 0.05,
  luxury: 0.07
};
export const DEMAND_CATEGORY_ICONS: Record<DemandCategory, string> = {
  food: "🍖",
  utilities: "🛠️",
  clothing: "🧥",
  construction: "🧱",
  military: "🛡️",
  hunting: "🎯",
  luxury: "💎"
};

export function getDemandTargets(population: number): number[] {
  return DEMAND_PRIORITY.map(category => population * DEMAND_TARGET_FACTORS[category]);
}

export const GUNPOWDER_ERA_GOODS = new Set(["sulfur", "gunpowder", "artillery", "bullets", "muskets", "matchlock"]);
/** The gunpowder-era goods nobody makes or wants until guns are used; sulfur was dug and shipped long before. */
const isGunGood = (good: Pick<Good, "name">) => isGunpowderEraGood(good) && good.name !== "Sulfur";

/** The Goods the gunpowder-era setting (`gunpowderEraEnabled`) switches on and off. */
const gunpowderEraByName = new Map<string, boolean>();
export function isGunpowderEraGood(good: Pick<Good, "name">): boolean {
  // Called per good on every isGoodEnabled check; remember each name instead of lower-casing it each time.
  let result = gunpowderEraByName.get(good.name);
  if (result === undefined) {
    result = GUNPOWDER_ERA_GOODS.has(good.name.toLowerCase());
    gunpowderEraByName.set(good.name, result);
  }
  return result;
}

/**
 * `isGoodEnabled()` is one of the hottest functions in the economy extension (called per
 * good per market across production/market/diagnostics loops). Scanning every technology
 * progress entry on each call is O(states x technologies) and dominates once tech-gated goods
 * are in play. `tech.progress` is only ever reassigned to a new array reference in
 * `settleTechnologyAnnual()` (self-gated to once per simulated year), so a Set rebuilt only
 * when that reference changes — mirroring `_marketByIdCache` in economyContext.ts — keeps
 * lookups O(1) without risking staleness.
 */
let _worldKnownTechnologyCache: {
  source: ReturnType<typeof getTechnologyProgressEntries>;
  byMinimum: Map<TechnologyStage, Set<string>>;
} | null = null;

function worldKnowsTechnology(technologyId: string, minimum: TechnologyStage = "demonstrated"): boolean {
  const entries = getTechnologyProgressEntries();
  if (!_worldKnownTechnologyCache || _worldKnownTechnologyCache.source !== entries) {
    _worldKnownTechnologyCache = { source: entries, byMinimum: new Map() };
  }
  let known = _worldKnownTechnologyCache.byMinimum.get(minimum);
  if (!known) {
    known = new Set<string>();
    for (const entry of entries) {
      if (isTechnologyStageAtLeast(entry.stage, minimum)) known.add(entry.technologyId);
    }
    _worldKnownTechnologyCache.byMinimum.set(minimum, known);
  }
  return known.has(technologyId);
}

/** Goods whose supply is a mine or a furnace rather than a cell distribution or a recipe. */
export function isMineOrFurnaceGood(good: Pick<Good, "tags">): boolean {
  return good.tags.some(tag => tag === "ore" || tag === "ingot" || tag === "mineral");
}

/** Returns whether a good is available under the current world's economy region, era and technology settings. */
export function isGoodEnabled(good: Pick<Good, "name" | "requiredTechnology">): boolean {
  if (isGunpowderEraGood(good) && getWorldContext().options.gunpowderEraEnabled === false) {
    return false;
  }
  if (isGoodDisabledInRegion(good.name)) return false;
  // Where the region has its own course of technology, the period does not tell whether guns have come.
  if (isGunGood(good) && followsTechnologyPath() && !worldKnowsTechnology("massFirearms")) return false;
  if (good.requiredTechnology && !worldKnowsTechnology(good.requiredTechnology, "demonstrated")) return false;
  return true;
}

/**
 * One-time value multiplier applied to the gunpowder-chain Goods (GUNPOWDER_ERA_GOODS) when the
 * default catalogue is (re)built for a new map — see Goods.restoreDefaults(). GOODS_DATA's own
 * values are calibrated for "ageOfExploration" (the default historicalPeriod — see its doc
 * comment in optionsState.ts): standardized casting and an established saltpeter/sulfur trade
 * had brought unit costs down from their earlier, hand-forged/artisanal era. gunpowderEraEnabled
 * and historicalPeriod are independent settings (AGENTS.md), so a map can legitimately field
 * firearms in an earlier period; when it does, this treats them as a scarcer, less mature
 * technology commanding a price premium instead of silently reusing Age-of-Exploration prices.
 */
type HistoricalPeriod = NonNullable<ReturnType<typeof getWorldContext>["options"]["historicalPeriod"]>;

export const GUNPOWDER_ERA_PRICE_MULTIPLIER: Readonly<Record<HistoricalPeriod, number>> = {
  // Antiquity: a gunpowder world this early is an even rarer curiosity than in earlyMedieval.
  classicalAntiquity: 2.6,
  lateAntiquity: 2.4,
  earlyMedieval: 2.2,
  highMedieval: 1.8,
  lateMedieval: 1.3,
  ageOfExploration: 1,
  // Era 3-8: strictly later than ageOfExploration (technologyProgress/periodStartStages.ts's
  // HISTORICAL_PERIOD_FRONTIER_ERA), so gunpowder is at least as mature/cheap as it is there.
  maritimeEra: 1,
  preIndustrialEra: 1,
  steamEra: 1,
  industrialChemistryEra: 1,
  petroleumEra: 1,
  rocketryEra: 1
};

/** On a map with its own course of technology: what guns cost over their later price while they are new (model values). */
const NEW_GUN_PRICE_MULTIPLIER: Readonly<Record<TechnologyStage, number>> = {
  locked: 2,
  known: 2,
  demonstrated: 1.5,
  adopted: 1,
  diffused: 1
};

/** Mutates `goods` in place, scaling GUNPOWDER_ERA_GOODS values by the current historicalPeriod. */
export function applyHistoricalPeriodPricing(goods: Good[]): void {
  const period = getWorldContext().options.historicalPeriod ?? "ageOfExploration";
  const ownPath = followsTechnologyPath();
  const multiplier = ownPath
    ? NEW_GUN_PRICE_MULTIPLIER[getPeriodStartStage("massFirearms")]
    : (GUNPOWDER_ERA_PRICE_MULTIPLIER[period] ?? 1);
  if (multiplier === 1) return;
  for (const good of goods) {
    if (!(ownPath ? isGunGood(good) : isGunpowderEraGood(good))) continue;
    good.value = rn(good.value * multiplier, 2);
  }
}
