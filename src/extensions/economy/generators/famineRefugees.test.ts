import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setRuralPoorBodyReserve } from "@/extensions/economy/context/agriculture";
import { getFamineRefugees, setFamineRefugees } from "@/extensions/economy/context/population";
import { clearEconomyContext, initEconomyContext, setMarketCellColumn } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { DAYS_PER_YEAR, getBurgDailyNeed } from "./burgFoodNeed";
import { clearBurgHinterlands } from "./burgHinterlands";
import { creditHouseholdWealth, debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { dismissFamineRefugees, openFamineRefugees } from "./famineRefugees";
import type { Market } from "./marketTypes";

const market = { i: 1 } as Market;
const cellPeople = () => Array.from(worldContext.pack.cells.pop as ArrayLike<number>).reduce((sum, p) => sum + p, 0);
const refugeePeople = () =>
  getFamineRefugees().reduce((sum, g) => sum + g.children + g.maleAdults + g.femaleAdults + g.elders, 0);

/** One month in which the granary holds `stock`; returns the grain taken and what the town paid. */
const month = (dearth: boolean, stock = 1_000_000) => {
  let drawn = 0;
  const refugees = openFamineRefugees();
  const paid = refugees.settle(market, 2, dearth, units => {
    const given = Math.min(units, stock);
    drawn += given;
    return given;
  });
  refugees.close();
  return { drawn, paid };
};

/** docs/plan/famine-mortality-japan.md §7 */
describe("famine refugees", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    clearBurgHinterlands();
    worldContext.populationRate = 1000;
    worldContext.options = { year: 1550 } as typeof worldContext.options;
    // Town 1 stands in cell 0; the people of cell 1 starve, those of cell 0 eat.
    worldContext.pack = {
      cells: {
        i: [0, 1],
        h: [30, 30],
        c: [[1], [0]],
        state: [1, 1],
        children: [4, 4],
        maleAdults: [3, 3],
        femaleAdults: [3, 3],
        elders: [0, 0],
        pop: [10, 10]
      },
      burgs: [{ i: 0 }, { i: 1, cell: 0, state: 1, market: 1 } as Burg],
      states: [{ i: 0 }, { i: 1 }]
    } as unknown as PackedGraph;
    setMarketCellColumn(Uint16Array.of(1, 1));
    setRuralPoorBodyReserve(Float32Array.of(1, -2.5));
    setFamineRefugees([]);
    setMarketSettings({ landPoorFamilyShare: 0.5, hungerFlightRate: 0.6, refugeeDeathRate: 1.2 });
  });

  afterEach(() => {
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS });
    setFamineRefugees([]);
    clearEconomyContext();
  });

  it("sends out whole families of the starving poor, and only in a dearth", () => {
    month(false);
    expect(refugeePeople()).toBe(0);
    month(true);
    // Half the cell is poor, and a twelfth of 0.6 of them leave.
    expect(refugeePeople()).toBeCloseTo(10 * 0.5 * 0.05, 6);
    expect(getFamineRefugees()).toMatchObject([{ originCell: 1, burgId: 1, children: expect.closeTo(0.1, 6) }]);
    expect(cellPeople() + refugeePeople()).toBeCloseTo(20, 6);
  });

  it("feeds them out of the town's purse, buries the dead and sends the living home", () => {
    creditHouseholdWealth(1, 1_000_000, "test");
    month(true);
    const [before, purse] = [refugeePeople(), getHouseholdWealth(1)];
    setMarketSettings({ hungerFlightRate: 0 });
    const { drawn, paid } = month(true);
    expect(drawn).toBeGreaterThan(0);
    expect(paid).toBeCloseTo(drawn * 2, 1);
    expect(purse - getHouseholdWealth(1)).toBeCloseTo(paid, 2);
    expect(refugeePeople()).toBeCloseTo(before * 0.9, 6);
    month(false);
    expect(refugeePeople()).toBe(0);
    expect(cellPeople()).toBeCloseTo(20 - before * 0.1, 5);
  });

  it("sends them home once the poor of their village eat again, dear as the grain still is", () => {
    month(true);
    setRuralPoorBodyReserve(Float32Array.of(1, 0));
    month(true);
    expect(refugeePeople()).toBe(0);
    expect(cellPeople()).toBeCloseTo(20, 5);
  });

  it("notes on the town how crowded it is with them, until they go", () => {
    const town = worldContext.pack.burgs[1]!;
    town.population = 5;
    month(true);
    expect(town.refugeeCrowding).toBeCloseTo(0.25 / 5, 4);
    month(false);
    expect(town.refugeeCrowding).toBeUndefined();
  });

  it("gives nothing out of what the town needs for its own next month", () => {
    worldContext.pack.burgs[1]!.population = 10;
    month(true);
    const price = 2;
    const ownFood = getBurgDailyNeed(worldContext.pack.burgs[1]!, 1000, 1) * (DAYS_PER_YEAR / 12) * price;
    debitHouseholdWealth(1, getHouseholdWealth(1), "test");
    creditHouseholdWealth(1, ownFood, "test");
    expect(month(true).paid).toBeLessThan(0.02);
    creditHouseholdWealth(1, 1, "test");
    expect(month(true).paid).toBeCloseTo(1, 1);
  });

  it("sends them home when their town or the economy is gone", () => {
    month(true);
    worldContext.pack.burgs[1]!.removed = true;
    month(true);
    expect(refugeePeople()).toBe(0);
    worldContext.pack.burgs[1]!.removed = false;
    clearBurgHinterlands();
    month(true);
    expect(refugeePeople()).toBeGreaterThan(0);
    dismissFamineRefugees();
    expect(refugeePeople()).toBe(0);
    expect(cellPeople()).toBeCloseTo(20, 5);
  });
});
