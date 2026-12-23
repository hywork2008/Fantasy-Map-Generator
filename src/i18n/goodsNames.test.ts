import { describe, expect, it } from "vitest";
import { getCatalogueRows } from "@/extensions/economy/generators/goods-generator";
import { ECONOMY_REGION_PROFILES } from "@/types/economyRegion";
import en from "./locales/en.json";
import ja from "./locales/ja.json";

describe("default economy good names", () => {
  const defaultGoodNames = [
    ...new Set(ECONOMY_REGION_PROFILES.flatMap(region => getCatalogueRows(region).map(good => good.name)))
  ].sort();

  it("has English and Japanese translations for every good of every economy region", () => {
    expect(Object.keys(en.economy.goods.names).sort()).toEqual(defaultGoodNames);
    expect(Object.keys(ja.economy.goods.names).sort()).toEqual(defaultGoodNames);
  });
});
