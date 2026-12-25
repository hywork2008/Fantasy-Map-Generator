import { getGoods, getMarkets } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { DEFAULT_ECONOMY_REGION_PROFILE } from "@/types/economyRegion";
import type { Good } from "../../goodsGeneratorTypes";
import {
  DRINK_CONTAINER_CHOICES,
  getContainerReplacementPerLot,
  type ReturnableDrink
} from "../../returnableContainers";
import { setStock } from "../../stockMoves";
import { WINE_POMACE_LOTS_PER_CASK } from "../goodsCatalogConstants";
import { getCatalogueRows } from "../goodsCatalogRows";
import { Goods } from "../goodsRegistry";

export const LIVE_ANIMAL_GOOD_NAMES = new Set([
  "Cattle",
  "Horses",
  "Elephants",
  "Camels",
  "Sheep",
  "Goats",
  "Pig",
  "Chicken",
  "Cats"
]);

/** Wine's pressing leaves its Pomace whichever container it goes out in: one entry a recipe. */
export function alignWinePomace(goods: Good[], wine: Good): void {
  const pomace = goods.find(good => good.name === "Pomace");
  if (!pomace || !wine.byproducts) return;
  wine.byproducts = (wine.recipes ?? []).map(() => ({ [pomace.i]: WINE_POMACE_LOTS_PER_CASK }));
}

/**
 * A drink's recipes on a saved catalogue's own ids, each in every container the catalogue has:
 * casks, pots and bottles, each at the trip's loss (returnableContainers.ts). Barrels come first.
 */
export function withSavedDrinkContainers(
  goods: Good[],
  drink: ReturnableDrink,
  bases: Record<number, number>[]
): Record<number, number>[] {
  const containers = DRINK_CONTAINER_CHOICES[drink].flatMap(name => {
    const good = goods.find(candidate => candidate.name === name);
    return good ? [{ name, i: good.i }] : [];
  });
  return bases.flatMap(base =>
    containers.map(container => ({ ...base, [container.i]: getContainerReplacementPerLot(drink, container.name) }))
  );
}

/** Counts a good's market stock in lots `factor` times the size (a fifth of the casks for a tun). */
export function scaleMarketStock(good: Good, factor: number): void {
  for (const market of getMarkets()) {
    const row = market.goods[good.i];
    if (row) setStock(row, good.i, rn(row.stock * factor, 4), "load.unitMigration");
  }
}

/** Changes a saved good's unit from `from` to `to` and counts the market stock in units `perUnit` times larger. */
export function migrateLargerUnit(goodName: string, from: string, to: string, perUnit: number): boolean {
  const good = getGoods().find(candidate => candidate.name === goodName);
  if (!good || good.unit !== from) return false;
  good.unit = to;
  for (const market of getMarkets()) {
    const row = market.goods[good.i];
    if (row) setStock(row, good.i, rn(row.stock / perUnit, 4), "load.unitMigration");
  }
  return true;
}

/**
 * Moves goods still at an old shipped value to its new one. The values are the European catalogue's, so a map
 * of another economy region is left alone: a price of its own may equal the old value by chance.
 */
export function applyValueChanges(changes: Readonly<Record<string, readonly [number, number]>>): boolean {
  if (getEconomyRegionProfile() !== DEFAULT_ECONOMY_REGION_PROFILE) return false;
  let changed = false;
  for (const good of getGoods()) {
    const change = changes[good.name];
    if (!change || good.value !== change[0]) continue;
    good.value = change[1];
    changed = true;
  }
  return changed;
}

/**
 * Appends the shipped goods `names` a saved catalogue lacks. Existing ids, stocks and prices stay.
 * Recipes are resolved against this save's ingredient ids, not the shipped catalogue's positions.
 */
export function appendShippedGoods(names: readonly string[]): boolean {
  const goods = getGoods();
  let nextId = goods.reduce((maxId, good) => Math.max(maxId, good.i), 0) + 1;
  const added: Good[] = [];
  for (const name of names) {
    if (goods.some(good => good.name === name)) continue;
    const shipped = Goods.getDefaultGood(name);
    if (!shipped) throw new Error(`${name} must be present in the shipped goods catalogue`);
    shipped.i = nextId++;
    goods.push(shipped);
    added.push(shipped);
  }
  if (added.length === 0) return false;
  const idByName = new Map(goods.map(good => [good.name, good.i]));
  for (const good of added) {
    const template = getCatalogueRows().find(entry => entry.name === good.name);
    good.recipes = (template?.recipes ?? []).map(recipe => {
      const resolved = Object.entries(recipe).map(([ingredient, amount]) => {
        const id = idByName.get(ingredient);
        if (id === undefined) throw new Error(`Unknown ingredient ${ingredient} while migrating ${good.name}`);
        return [id, amount];
      });
      return Object.fromEntries(resolved);
    });
  }
  return true;
}
