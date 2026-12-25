import Alea from "alea";
import { color, shuffler } from "d3";
import { resolveBiomeOutputRate } from "@/data/biomeEconomy";
import { getCoastalHabitatKey, getNearshoreHabitatKey } from "@/data/coastalHabitatCatalog";
import {
  getGoodCellColumn,
  getGoods,
  getWorldContext,
  setGoodCellColumn,
  setGoods
} from "@/extensions/economy/economyContext";
import type { PackedGraph } from "@/extensions/hostTypes";
import { TIME } from "@/extensions/hostUtils";
import type { BiomeTag } from "@/types/biome";
import type { Good } from "../goodsGeneratorTypes";
import { getDefaultGoods } from "./goodsCatalogRows";
import { applyHistoricalPeriodPricing, isGoodEnabled } from "./goodsRules";

export class GoodsModule {
  private get worldContext() {
    return getWorldContext();
  }

  private cells!: PackedGraph["cells"];
  private cellId: number = 0;
  private goodById: Good[] = [];

  // Place a bonus good on every eligible cell based on the current catalogue
  generate(options: { randomSeed?: number } = {}) {
    TIME && console.time("generateGoods");
    Math.random = Alea(options.randomSeed ?? this.worldContext.seed);
    const shuffle = shuffler(() => Math.random());

    if (!getGoods().length) this.restoreDefaults();

    this.cells = this.worldContext.pack.cells;
    const goodColumn = new Uint16Array(this.cells.i.length);
    setGoodCellColumn(goodColumn);

    const resourceMaxCells = Math.ceil((200 * this.cells.i.length) / 5000);
    const resources: Record<number, number> = {};

    const methods = `{${Object.keys(this.getMethods()).join(", ")}}`;
    const shuffledCells = shuffle(Array.from(this.cells.i));
    const goods = getGoods().filter(isGoodEnabled);

    for (const cellId of shuffledCells) {
      if (!(cellId % 10)) shuffle(goods);
      if (this.cells.biomeCode[cellId] === 11 && this.worldContext.biomesData.habitability[11] === 0) continue; // skip glaciers
      this.cellId = cellId;

      for (const good of goods) {
        if (!good.distribution || !good.chance) continue;
        if (resources[good.i] >= resourceMaxCells) continue;
        if (Math.random() * 100 > good.chance) continue;

        const spread = new Function(methods, `return ${good.distribution}`);
        if (!spread(this.getMethods())) continue;

        goodColumn[cellId] = good.i;
        resources[good.i] = (resources[good.i] || 0) + 1;
        break;
      }
    }

    TIME && console.timeEnd("generateGoods");
    this.sync();
  }

  regeneratePlacement(goodId: number) {
    this.sync();
    const good = this.get(goodId);
    if (!good) return;

    TIME && console.time("regenerateGoodPlacement");
    this.cells = this.worldContext.pack.cells;
    let goodColumn = getGoodCellColumn();
    if (!goodColumn.length || goodColumn.length !== this.cells.i.length) {
      goodColumn = new Uint16Array(this.cells.i.length);
      setGoodCellColumn(goodColumn);
    }

    for (const cellId of this.cells.i) {
      if (goodColumn[cellId] === goodId) goodColumn[cellId] = 0;
    }

    if (!isGoodEnabled(good)) {
      TIME && console.timeEnd("regenerateGoodPlacement");
      return;
    }

    if (!good.distribution || !good.chance) {
      TIME && console.timeEnd("regenerateGoodPlacement");
      return;
    }

    const resourceMaxCells = Math.ceil((200 * this.cells.i.length) / 5000);
    const resources: Record<number, number> = {};
    const methods = `{${Object.keys(this.getMethods()).join(", ")}}`;
    const shuffledCells = shuffler(() => Math.random())(Array.from(this.cells.i));
    const spread = new Function(methods, `return ${good.distribution}`);

    for (const cellId of shuffledCells) {
      if (this.cells.biomeCode[cellId] === 11 && this.worldContext.biomesData.habitability[11] === 0) continue; // skip glaciers
      this.cellId = cellId;

      if (goodColumn[cellId]) continue;
      if (resources[good.i] >= resourceMaxCells) continue;
      if (Math.random() * 100 > good.chance) continue;

      if (!spread(this.getMethods())) continue;

      goodColumn[cellId] = good.i;
      resources[good.i] = (resources[good.i] || 0) + 1;
    }

    TIME && console.timeEnd("regenerateGoodPlacement");
  }

  /**
   * Gives a newly promoted settlement an urban bonus good suited to the cell's
   * biome. Existing deposits are retained: a mine or other mapped resource is
   * already a more specific local product than the biome fallback.
   */
  assignBiomeProduct(cellId: number): number | null {
    const cells = this.worldContext.pack.cells;
    let goodColumn = getGoodCellColumn();
    if (goodColumn.length !== cells.i.length) {
      goodColumn = new Uint16Array(cells.i.length);
      setGoodCellColumn(goodColumn);
    }
    if (cellId < 0 || cellId >= cells.i.length || goodColumn[cellId]) return null;

    const biomeId = cells.biomeCode[cellId];
    const biomesData = this.worldContext.biomesData;
    const matchingGoods = getGoods().filter(good => {
      if (!isGoodEnabled(good) || good.name === "Clay") return false;
      return resolveBiomeOutputRate(biomeId, good.biomeOutput, good.biomeOutputByTag, biomesData) > 0;
    });
    if (!matchingGoods.length) return null;

    // The map-cell id makes the choice stable across saves and reloads while
    // sharing compatible biome products between nearby new settlements.
    const selected = matchingGoods[(cellId + biomeId) % matchingGoods.length];
    goodColumn[cellId] = selected.i;
    return selected.i;
  }

  restoreDefaults() {
    const goods = structuredClone(getDefaultGoods()) as Good[];
    applyHistoricalPeriodPricing(goods);
    setGoods(goods);
    this.sync();
  }

  getMethods(cellId: number = this.cellId) {
    return {
      random: (number: number) => number >= 100 || (number > 0 && number / 100 > Math.random()),
      nth: (number: number) => !(cellId % number),
      minHabitability: (min: number) =>
        this.worldContext.biomesData.habitability[this.worldContext.pack.cells.biomeCode[cellId]] >= min,
      habitability: () => this.worldContext.biomesData.habitability[this.cells.biomeCode[cellId]] > Math.random() * 100,
      elevation: () => this.worldContext.pack.cells.h[cellId] / 100 > Math.random(),
      biome: (...biomes: number[]) => biomes.includes(this.worldContext.pack.cells.biomeCode[cellId]),
      biomeTag: (...tags: string[]) => {
        const code = this.worldContext.pack.cells.biomeCode[cellId];
        const cellTags = this.worldContext.biomesData.tags?.[code] ?? [];
        return tags.some(t => cellTags.includes(t as BiomeTag));
      },
      minHeight: (heigh: number) => this.worldContext.pack.cells.h[cellId] >= heigh,
      maxHeight: (heigh: number) => this.worldContext.pack.cells.h[cellId] <= heigh,
      minTemp: (temp: number) => this.worldContext.grid.cells.temp[this.worldContext.pack.cells.g[cellId]] >= temp,
      maxTemp: (temp: number) => this.worldContext.grid.cells.temp[this.worldContext.pack.cells.g[cellId]] <= temp,
      shore: (...rings: number[]) => rings.includes(this.worldContext.pack.cells.t[cellId]),
      type: (...types: string[]) => {
        const feature = this.worldContext.pack.features[this.worldContext.pack.cells.f[cellId]];
        return types.includes(feature.group || feature.type);
      },
      coastalHabitat: (...habitats: string[]) => {
        const code = this.worldContext.pack.cells.coastalHabitat?.[cellId] ?? 0;
        return habitats.includes(getCoastalHabitatKey(code));
      },
      nearshoreHabitat: (...habitats: string[]) => {
        const code = this.worldContext.pack.cells.nearshoreHabitat?.[cellId] ?? 0;
        return habitats.includes(getNearshoreHabitatKey(code));
      },
      river: () => this.worldContext.pack.cells.r[cellId]
    };
  }

  /**
   * Cells where a good's distribution lets it lie, whatever its odds: the chance rolls of the bonus-good scatter count
   * as met, so the answer is the ground's and the same each time.
   */
  getDepositCells(good: Pick<Good, "distribution">): number[] {
    if (!good.distribution) return [];
    this.cells = this.worldContext.pack.cells;
    const sure = () => true;
    const names = Object.keys(this.getMethods()).join(", ");
    const spread = new Function(`{${names}}`, `return ${good.distribution}`);
    return Array.from(this.cells.i).filter(cellId =>
      Boolean(spread({ ...this.getMethods(cellId), random: sure, habitability: sure, elevation: sure }))
    );
  }

  getBiomesProduction(): Record<number, { goodId: number; production: number }[]> {
    const biomesData = this.worldContext.biomesData;
    const codes = biomesData.i?.length
      ? biomesData.i
      : Array.from({ length: biomesData.name?.length ?? 0 }, (_, i) => i);
    return getGoods().reduce(
      (acc, good) => {
        if (!isGoodEnabled(good)) return acc;
        if (!good.biomeOutput && !good.biomeOutputByTag) return acc;
        for (const biomeId of codes) {
          const production = resolveBiomeOutputRate(biomeId, good.biomeOutput, good.biomeOutputByTag, biomesData);
          if (production) {
            if (!acc[biomeId]) acc[biomeId] = [];
            acc[biomeId].push({ goodId: good.i, production });
          }
        }
        return acc;
      },
      {} as Record<number, { goodId: number; production: number }[]>
    );
  }

  getStroke(colorHex: string): string {
    const c = color(colorHex);
    return c ? c.darker(2).formatHex() : colorHex;
  }

  get(i: number): Good | undefined {
    const indexed = this.goodById[i];
    if (indexed) return indexed;
    const good = getGoods().find(candidate => candidate.i === i);
    if (good) this.goodById[i] = good;
    return good;
  }

  /** True only while a catalogue entry still exactly matches its shipped definition. */
  isUnmodifiedDefault(good: Readonly<Good>): boolean {
    const defaultGood = getDefaultGoods()[good.i - 1];
    return defaultGood?.name === good.name && catalogueIdentity(defaultGood) === catalogueIdentity(good);
  }

  sync() {
    this.goodById = [];
    for (const good of getGoods()) this.goodById[good.i] = good;
  }

  /** Returns a detached shipped default, for additive migrations of existing catalogues. */
  getDefaultGood(name: string): Good | undefined {
    const good = getDefaultGoods().find(candidate => candidate.name === name);
    return good ? structuredClone(good) : undefined;
  }
}

function catalogueIdentity(good: Readonly<Good>): string {
  const { tradeHeading: _tradeHeading, ...identity } = good;
  return JSON.stringify(identity);
}

export const Goods = new GoodsModule();

/**
 * Converts one recipe alternative's `byproducts[recipeIndex]` record into a flat `{goodId, units}`
 * list, scaled by `perUnitMultiplier`.
 *
 * Deliberately pure — it does not check whether a byproduct Good exists or is enabled under the
 * current era settings. Every call site already resolves/deposits the byproduct Good itself right
 * after calling this (production-generator.ts's `buildRecipesArray` via `Goods.get` +
 * `isGoodEnabled`; markets-generator.ts's `addRuralOutput` via its own `isGoodEnabled` guard), so
 * baking a second enablement check in here would add a hidden dependency on the live `Goods`
 * registry without changing the outcome. Extracted so both execution paths for `Good.recipes`
 * share this one list-building step instead of hand-rolling it independently — that duplication is
 * how the cell-local commercial path's Pomace byproduct went missing for a while after Wine's
 * byproduct was added (docs/plan/wine-pomace-distillation.md §1.5). `perUnitMultiplier` lets a
 * caller either pre-scale by an already-known output quantity (the commercial path, which resolves
 * units immediately) or leave the raw per-unit rate for a caller that scales later (the worker
 * loop, which multiplies by `actualYield` at execution time).
 */
export function expandRecipeByproducts(
  byproducts: Good["byproducts"],
  recipeIndex: number,
  perUnitMultiplier = 1
): { goodId: number; units: number }[] {
  return Object.entries(byproducts?.[recipeIndex] ?? {}).map(([goodId, amount]) => ({
    goodId: +goodId,
    units: amount * perUnitMultiplier
  }));
}
