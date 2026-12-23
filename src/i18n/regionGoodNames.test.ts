import { afterEach, describe, expect, it } from "vitest";
import { getCatalogueRows } from "@/extensions/economy/generators/goods-generator";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import i18n from ".";
import en from "./locales/en.json";
import ja from "./locales/ja.json";
import { setGoodNameRegion } from "./regionGoodNames";

const beer = (region: EconomyRegionProfile) => {
  setGoodNameRegion(() => region);
  return i18n.t("economy.goods.names.Beer", { lng: "ja" });
};

describe("good names of an economy region", () => {
  afterEach(() => setGoodNameRegion(() => "europe1300"));

  it("calls the brewers' drink sake on a Japanese map only, whatever map was open before", () => {
    expect([beer("japanSengoku"), beer("europe1300"), beer("japanSengoku")]).toEqual(["酒", "ビール", "酒"]);
  });

  it("names every good only Japan has, in both languages, and no unknown one", () => {
    const rows = new Set(getCatalogueRows("japanSengoku").map(good => good.name));
    const shared = new Set(getCatalogueRows("europe1300").map(good => good.name));
    for (const { economy } of [en, ja]) {
      const names = Object.keys(economy.goods.regionNames.japanSengoku);
      expect(names.filter(name => !rows.has(name))).toEqual([]);
      expect(names).toEqual(expect.arrayContaining([...rows].filter(name => !shared.has(name))));
    }
  });
});
