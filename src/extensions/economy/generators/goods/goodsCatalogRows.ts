import { byEconomyRegion } from "@/simulation/regionalNeeds";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { DEFAULT_ECONOMY_REGION_PROFILE, type EconomyRegionProfile } from "@/types/economyRegion";
import { getDairyTargets, getGrapeTargets, getOrchardTargets, KILOGRAMS_PER_ORCHARD_FRUIT_LOT } from "../foodLots";
import { measuredCargoSlotsPerUnit } from "../goodCargoMeasure";
import type { Good, GoodData } from "../goodsGeneratorTypes";
import { REGION_GOODS } from "../regionGoods";
import { getDefaultGoodCargoProfile } from "../tradeCargo";
import { catalogTradeHeading } from "../tradeHeadings";
import { GOODS_DATA } from "./goodsCatalog";
import { getDefaultGoodTradeProfile } from "./goodsTradeProfiles";

/** Fresh food a region's households eat, by the needs it is worked out from, a population point a month. */
const FRESH_FOOD_DEMAND: Readonly<Record<string, (region: EconomyRegionProfile) => number>> = {
  Milk: region => getDairyTargets(region).freshMilkLitersPerPersonYear / 12,
  Grapes: region => getGrapeTargets(region).freshKilogramsPerPersonYear / 12,
  Apples: region => getOrchardTargets(region).freshAppleKilogramsPerPersonYear / 12 / KILOGRAMS_PER_ORCHARD_FRUIT_LOT,
  Pears: region => getOrchardTargets(region).freshPearKilogramsPerPersonYear / 12 / KILOGRAMS_PER_ORCHARD_FRUIT_LOT
};

/**
 * The catalogue rows of an economy region (docs/plan/economy-region-profile.md §3.3): GOODS_DATA with the
 * region's own fields over it, then the goods only it has. For Europe, GOODS_DATA itself.
 */
export const getCatalogueRows = byEconomyRegion((region): readonly GoodData[] => {
  if (region === DEFAULT_ECONOMY_REGION_PROFILE) return GOODS_DATA;
  const { overrides, added } = REGION_GOODS[region];
  for (const name of Object.keys(overrides))
    if (!GOODS_DATA.some(good => good.name === name)) throw new Error(`${region} overrides an unknown good ${name}`);
  const shared = GOODS_DATA.map(good => {
    const demand = FRESH_FOOD_DEMAND[good.name];
    const freshFood = good.freshFood &&
      demand && { ...good.freshFood, householdDemandPerPopulationMonth: demand(region) };
    const recipes = good.recipes?.map(recipe =>
      Object.fromEntries(Object.entries(recipe).map(([name, units]) => [goodInRole(name, region), units]))
    );
    return { ...good, ...(recipes && { recipes }), ...(freshFood && { freshFood }), ...overrides[good.name] };
  });
  return [...shared, ...added];
});

/** The shipped goods of an economy region, with their ids. Shared: clone before changing one. */
export const getDefaultGoods = byEconomyRegion((region): readonly Good[] => {
  const rows = getCatalogueRows(region);
  return rows.map((good, index): Good => {
    let recipes: Good["recipes"];
    if ("recipes" in good && good.recipes) {
      recipes = good.recipes.map(recipe => {
        const entries = Object.entries(recipe).map(([key, value]) => {
          const i = rows.findIndex(g => g.name === key);
          if (i === -1) throw new Error(`Unknown ingredient ${key} in good ${good.name}`);
          return [i + 1, value];
        });
        return Object.fromEntries(entries);
      });
    }

    let byproducts: Good["byproducts"];
    if ("byproducts" in good && good.byproducts) {
      byproducts = good.byproducts.map(entry => {
        if (!entry) return undefined;
        const resolved = Object.entries(entry).map(([key, value]) => {
          const i = rows.findIndex(candidate => candidate.name === key);
          if (i === -1) throw new Error(`Unknown byproduct ${key} in good ${good.name}`);
          return [i + 1, value];
        });
        return Object.fromEntries(resolved);
      });
    }

    const trade = good.trade ?? getDefaultGoodTradeProfile(good);
    return {
      i: index + 1,
      ...good,
      trade,
      // A good switched to measured slots takes them even where the catalogue row names its own.
      cargo: good.cargo
        ? { ...good.cargo, cargoSlotsPerUnit: measuredCargoSlotsPerUnit(good) ?? good.cargo.cargoSlotsPerUnit }
        : getDefaultGoodCargoProfile({ ...good, trade }),
      ...(recipes && { recipes }),
      ...(byproducts && { byproducts }),
      tradeHeading: good.tradeHeading ?? catalogTradeHeading(good.name)
    };
  });
});
