import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { estimateFortPhysicalBill } from "@/buildings/materials/fortEstimate";
import { clearEconomyContext, initEconomyContext, setGoods } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { evaluateFort, getFortSourcing } from "./fortValuation";
import { GOODS_DATA } from "./goods-generator";

/** A row of three land cells 10 map units apart; the fort stands in the first. */
function setUp(heights: [number, number, number]): void {
  worldContext.populationRate = 1000;
  worldContext.urbanization = 1;
  worldContext.distanceScale = 1;
  worldContext.pack = {
    burgs: [],
    cells: {
      i: Uint32Array.from([0, 1, 2]),
      h: heights,
      c: [[1], [0, 2], [1]],
      p: [
        [0, 0],
        [10, 0],
        [20, 0]
      ],
      area: [100, 100, 100],
      biomeCode: [0, 0, 0]
    }
  } as unknown as PackedGraph;
  const names = ["Stone", "Lime", "Wood", "Timber", "Nails", "Iron Ingot"];
  setGoods(
    names.map((name, index) => ({ ...GOODS_DATA.find(good => good.name === name)!, i: index + 1 })) as Parameters<
      typeof setGoods
    >[0]
  );
}

describe("fort valuation (docs/plan/castle-valuation-from-materials.md §7.2, stage V3)", () => {
  beforeEach(() => initEconomyContext({ worldContext } as unknown as ExtensionAPI));
  afterEach(() => clearEconomyContext());

  it("wins its stone on high ground and carts it to low ground", () => {
    setUp([50, 50, 50]);
    expect(getFortSourcing(0)).toMatchObject({ stoneShare: 1, stoneKm: 0 });
    const high = evaluateFort({ cell: 0, population: 0.4 })!;
    expect(high.purchasedFmgUnits.stone ?? 0).toBe(0);
    expect(high.siteHaulageValueSp).toBeGreaterThan(0);

    setUp([25, 25, 25]);
    // A quarter of the ground yields stone: a pit to 400 km2, 10 km off on average.
    expect(getFortSourcing(0).stoneShare).toBeCloseTo(0.25, 6);
    expect(getFortSourcing(0).stoneKm).toBeCloseTo(10, 6);
    const low = evaluateFort({ cell: 0, population: 0.4 })!;
    expect(low.purchasedFmgUnits.stone).toBeCloseTo(0.75 * (low.totalFmgUnits.stone ?? 0), 6);
    expect(low.totalValueSp).toBeGreaterThan(high.totalValueSp);
  });

  it("grows with the fort's people and follows the period", () => {
    const stone = (people: number, period: Parameters<typeof estimateFortPhysicalBill>[1]) =>
      estimateFortPhysicalBill(people, period).stoneKg ?? 0;
    expect(stone(400, "highMedieval")).toBeCloseTo(17_500 * 2_200, 0);
    expect(stone(0, "highMedieval")).toBe(stone(10, "highMedieval"));
    expect(stone(400, "earlyMedieval")).toBeLessThan(stone(400, "ageOfExploration"));
    expect(stone(400, "ageOfExploration")).toBeLessThan(stone(400, "highMedieval"));
    expect(stone(400, "highMedieval")).toBeLessThan(stone(400, "lateMedieval"));
    expect(stone(400, "classicalAntiquity")).toBe(stone(400, "highMedieval"));
  });
});
