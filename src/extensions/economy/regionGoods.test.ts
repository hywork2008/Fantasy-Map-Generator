import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { worldContext } from "@/context/worldContext";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { getGoods, initEconomyContext, setGoods } from "./economyContext";
import { GOODS_DATA, Goods, isGoodEnabled } from "./generators/goods-generator";
import { runLoadedWorldMigration } from "./loadedWorldMigrations";

/** Goods Japan would change, whatever its real catalogue says (docs/plan/economy-region-profile.md §4 G2). */
vi.mock("./generators/regionGoods", async () => {
  const { byEconomyRegion } = await import("@/simulation/regionalNeeds");
  const REGION_GOODS = {
    europe1300: { overrides: {}, added: [], disabled: [] },
    japanSengoku: {
      overrides: { Rice: { value: 2 }, Stone: { value: 1 }, Beer: { recipes: [{ Rice: 1 }] } },
      added: [
        {
          name: "Test Tatami",
          tags: ["utility"],
          value: 1,
          chance: 5,
          unit: "mat",
          tradeHeading: "clothing",
          recipes: [{ Rice: 0.1 }]
        }
      ],
      disabled: ["Cheese"]
    }
  };
  const disabled = byEconomyRegion(region => new Set<string>(REGION_GOODS[region].disabled));
  return { REGION_GOODS, isGoodDisabledInRegion: (name: string) => disabled().has(name) };
});

/** The made-up catalogue above has none of Japan's own goods for the shared ones' parts. */
vi.mock("@/simulation/regionGoodRoles", () => ({
  goodInRole: (name: string) => name,
  sharedGoodOf: (name: string) => name
}));

function newCatalogue(economyRegionProfile?: EconomyRegionProfile) {
  worldContext.options = { economyRegionProfile } as typeof worldContext.options;
  Goods.restoreDefaults();
  return getGoods();
}
const good = (name: string) => getGoods().find(candidate => candidate.name === name)!;

describe("goods by economy region", () => {
  beforeEach(() => initEconomyContext({ worldContext } as unknown as ExtensionAPI));
  afterEach(() => {
    setGoods([]);
    worldContext.options = {} as typeof worldContext.options;
  });

  it("gives a Japanese map its own prices, recipes and goods, and a European one none of them", () => {
    const european = structuredClone(newCatalogue("europe1300"));
    expect(european).toHaveLength(GOODS_DATA.length);

    newCatalogue("japanSengoku");
    expect(good("Rice").value).toBe(2);
    expect(good("Beer").recipes).toEqual([{ [good("Rice").i]: 1 }]);
    expect(good("Test Tatami")).toMatchObject({ i: GOODS_DATA.length + 1, recipes: [{ [good("Rice").i]: 0.1 }] });
    const ids = (goods: typeof european) => goods.slice(0, GOODS_DATA.length).map(({ i, name }) => [i, name]);
    expect(ids(getGoods())).toEqual(ids(european));
    expect(isGoodEnabled(good("Cheese"))).toBe(false);
    expect(Goods.getDefaultGood("Test Tatami")).toBeDefined();

    // A map saved without the option is a European one.
    expect(newCatalogue(undefined)).toEqual(european);
    expect(isGoodEnabled(good("Cheese"))).toBe(true);
    expect(Goods.getDefaultGood("Test Tatami")).toBeUndefined();
  });

  it("moves old European prices on European maps only", () => {
    newCatalogue("japanSengoku");
    // Stone's own price here is the European one of before the bulk goods were repriced.
    worldContext.options.loadRepairs = { "economy.goodsCatalog": 6 };
    expect(runLoadedWorldMigration("goodsCatalog")).toBe(false);
    expect(good("Stone").value).toBe(1);

    newCatalogue("europe1300");
    good("Stone").value = 1;
    worldContext.options.loadRepairs = { "economy.goodsCatalog": 6 };
    expect(runLoadedWorldMigration("goodsCatalog")).toBe(true);
    expect(good("Stone").value).toBe(0.08);
  });
});
