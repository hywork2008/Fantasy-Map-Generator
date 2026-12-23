import { describe, expect, it } from "vitest";
import { getCatalogueRows } from "./goods-generator";
import { REGION_GOODS } from "./regionGoods";

const { disabled } = REGION_GOODS.japanSengoku;
const unused = new Set(disabled);
const rows = getCatalogueRows("japanSengoku");

describe("goods Japan did not use", () => {
  it("names goods of the catalogue, each once", () => {
    const names = new Set(rows.map(good => good.name));
    expect(disabled.filter(name => !names.has(name))).toEqual([]);
    expect(unused.size).toBe(disabled.length);
  });

  it("leaves every good it still makes a recipe without them", () => {
    const stranded = rows
      .filter(good => !unused.has(good.name) && good.recipes?.length)
      .filter(good => good.recipes!.every(recipe => Object.keys(recipe).some(name => unused.has(name))))
      .map(good => good.name);
    expect(stranded).toEqual([]);
  });

  it("salts and pickles no beef", () => {
    const preserved = rows.find(good => good.name === "Preserved food")!;
    expect(preserved.recipes!.some(recipe => "Cattle" in recipe)).toBe(false);
    expect(preserved.byproducts).toHaveLength(preserved.recipes!.length);
  });
});
