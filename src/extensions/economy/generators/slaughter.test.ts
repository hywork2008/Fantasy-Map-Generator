import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getOrCreateFaunaStockTable, setMarketCellColumn } from "@/extensions/economy/context/cellTables";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { getGrainRation } from "@/generators/grainRation";
import { creditHouseholdWealth, debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { getTownNeedLots } from "./foodConstants";
import { FARMGATE_PRICE_SHARE } from "./foodProduction";
import { WAIN_KG } from "./goodMeasureCatalog";
import type { Good } from "./goods-generator";
import { HERD_MEAT_OFFTAKE } from "./herdDiet";
import type { Market } from "./marketTypes";
import { getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import {
  clearPrepaidStapleBills,
  getUrbanMeatKgPerPersonYear,
  MEAT_HOUSEHOLD_CASH_SHARE,
  recordStapleBillPaid,
  settleSlaughter
} from "./slaughter";

function market(goods: Market["goods"]): Market {
  return { i: 1, centerBurgId: 1, color: "#000", goods };
}

const simulation = { currentYear: 1350 };

describe("settleSlaughter", () => {
  beforeEach(() => {
    simulation.currentYear = 1350;
    initEconomyContext({ worldContext, simulationContext: simulation } as unknown as ExtensionAPI);
  });

  afterEach(() => clearEconomyContext());

  it("renders tallow by carcass weight, takes a hide per cow and leaves the rest of the herd", () => {
    const goods = [
      { i: 1, name: "Pig", tags: ["food", "liveAnimal"], value: 2 },
      { i: 2, name: "Cattle", tags: ["food", "draft", "liveAnimal"], value: 5 },
      { i: 3, name: "Sheep", tags: ["food", "clothing", "liveAnimal"], value: 4 },
      { i: 4, name: "Chicken", tags: ["food", "liveAnimal"], value: 1 },
      { i: 5, name: "Horses", tags: ["supply", "military", "draft", "liveAnimal"], value: 8 },
      { i: 6, name: "Tallow", tags: ["fuel"], value: 2 },
      { i: 7, name: "Leather", tags: ["clothing"], value: 6, recipes: [{ 2: 1 }, { 5: 0.5 }] }
    ] as Good[];
    setGoods(goods);
    const stall = market({
      1: { stock: 2, price: 2 },
      2: { stock: 1, price: 5 },
      3: { stock: 1, price: 4 },
      4: { stock: 6, price: 1 },
      5: { stock: 3, price: 8 }
    });
    setMarkets([stall]);

    const result = settleSlaughter();
    // At c.1300 Tier 0 baseline (cattle 177 kg, sheep 20 kg, tallow share 0.029), a cow renders
    // 5.133 kg (0.05 barrel) and a sheep 0.58 kg (0.01 barrel) of a 108 kg barrel; pig fat stays
    // with the meat.
    expect(result).toEqual({
      heads: 4,
      tallow: 0.06,
      tallowKept: 0,
      leather: 1,
      leatherKept: 0,
      rennet: 0,
      meat: 0,
      meatSold: 0,
      meatBoughtByBurg: new Map(),
      leatherByMarket: new Map([[stall.i, 1]])
    });
    expect(stall.goods[1].stock).toBe(0);
    expect(stall.goods[2].stock).toBe(0);
    expect(stall.goods[3].stock).toBe(0);
    expect(stall.goods[4].stock).toBe(6);
    expect(stall.goods[5].stock).toBe(3);
    expect(stall.goods[6].stock).toBe(0.06);
    expect(stall.goods[7].stock).toBe(1);
  });
  it("keeps the farms' sheep salve and cart grease from their slaughter before the market's share", () => {
    setGoods([
      { i: 1, name: "Cattle", tags: ["food", "liveAnimal"], value: 1 },
      { i: 2, name: "Tallow", tags: ["fuel"], value: 2 }
    ] as Good[]);
    setMarketCellColumn(Uint16Array.from([1, 1]));
    const fauna = getOrCreateFaunaStockTable()!;
    fauna["0:Sheep"] = { young: 600, breeding: 1200, old: 0 } as never;
    fauna["1:Horses"] = { young: 10, breeding: 100, old: 8 } as never;
    const stall = market({ 1: { stock: 100, price: 1 } });
    setMarkets([stall]);

    const result = settleSlaughter();
    // 100 cows at c.1300 Tier 0 (0.029 of 177 kg): 513.3 kg, 4.75 barrels. A month of 1,800 sheep
    // at 0.03 kg and 108 grown horses at 1 kg is 13.5 kg, 0.125 barrel (rounded 0.13); unweaned
    // horses draw no cart.
    expect(result.tallowKept).toBe(0.13);
    expect(result.tallow).toBe(4.75);
    expect(stall.goods[2].stock).toBe(4.62);
    delete fauna["0:Sheep"];
    delete fauna["1:Horses"];
  });
  it("keeps ox-cart grease tallow and agricultural draft harness leather for grown oxen and horses", () => {
    setGoods([
      { i: 1, name: "Cattle", tags: ["food", "liveAnimal"], value: 1 },
      { i: 2, name: "Tallow", tags: ["fuel"], value: 2 },
      { i: 3, name: "Leather", tags: ["clothing"], value: 0.16 }
    ] as Good[]);
    setMarketCellColumn(Uint16Array.from([1, 1]));
    const fauna = getOrCreateFaunaStockTable()!;
    // 600 grown cattle: oxCartGrease = 600 * 0.15 / 12 / 108 = 0.0694 bbl tallow
    // 600 grown cattle + 600 grown horses = 1200 draft heads: farmHarnessLeather = 1200 * 0.02 / 12 = 2 hides
    fauna["0:Cattle"] = { young: 200, breeding: 500, old: 100 } as never;
    fauna["1:Horses"] = { young: 100, breeding: 500, old: 100 } as never;
    const stall = market({ 1: { stock: 100, price: 1 } });
    setMarkets([stall]);

    const result = settleSlaughter();
    // Horse cart grease: 600 * 1 / 12 / 108 = 0.4630; ox cart grease: 0.0694 -> total 0.5324 -> 0.53
    expect(result.tallowKept).toBe(0.53);
    expect(result.leather).toBe(100);
    expect(result.leatherKept).toBe(2);
    expect(stall.goods[3].stock).toBe(98);
    // Farm-retained hides still need tanning, so leatherByMarket counts all 100 slaughtered hides.
    expect(result.leatherByMarket.get(stall.i)).toBe(100);
    delete fauna["0:Cattle"];
    delete fauna["1:Horses"];
  });
  it("recovers rennet only from explicitly eligible calves, without consuming extra cattle or rounding it away", () => {
    const cattle = { i: 1, name: "Cattle", tags: ["food", "liveAnimal"], value: 5 } as Good;
    const leather = { i: 2, name: "Leather", tags: ["clothing"], value: 6 } as Good;
    const rennet = { i: 3, name: "Rennet", tags: ["preservative"], value: 40 } as Good;
    setGoods([cattle, leather, rennet]);
    const stall = market({ 1: { stock: 2, price: 5 } });
    setMarkets([stall]);
    const result = settleSlaughter(new Map([[stall.i, 1]]));
    expect(result).toEqual({
      heads: 2,
      leather: 2,
      leatherKept: 0,
      tallow: 0,
      tallowKept: 0,
      rennet: 1 / 240,
      meat: 0,
      meatSold: 0,
      meatBoughtByBurg: new Map(),
      leatherByMarket: new Map([[stall.i, 2]])
    });
    expect(stall.goods[1].stock).toBe(0);
    expect(stall.goods[3].stock).toBe(1 / 240);
    expect(settleSlaughter(new Map([[stall.i, 1]])).rennet).toBe(0);
    expect(stall.goods[3].stock).toBe(1 / 240);

    stall.goods[1].stock = 1;
    expect(settleSlaughter().rennet).toBe(0);
    expect(stall.goods[3].stock).toBe(1 / 240);
    stall.goods[1].stock = 1;
    expect(settleSlaughter(new Map([[stall.i, 240]])).rennet).toBe(1 / 240);
    expect(stall.goods[3].stock).toBe(2 / 240);
  });

  it("pays the farm families the farmgate share of the hides' price out of the market's cash (docs/plan/byproduct-farmgate.md)", () => {
    setGoods([
      { i: 2, name: "Cattle", tags: ["food", "liveAnimal"], value: 5 },
      { i: 7, name: "Leather", tags: ["clothing"], value: 6 }
    ] as Good[]);
    const stall = market({ 2: { stock: 2, price: 5 }, 7: { stock: 0, price: 3 } });
    stall.foodLedger = { ruralHouseholdWealth: 0 } as Market["foodLedger"];
    stall.marketTreasury = { balance: 100 };
    setMarkets([stall]);
    settleSlaughter();
    expect(stall.goods[7].stock).toBe(2);
    expect(getRuralHouseholdWealth(stall)).toBeCloseTo(2 * 3 * FARMGATE_PRICE_SHARE, 6);
    expect(stall.marketTreasury.balance).toBeCloseTo(100 - 2 * 3 * FARMGATE_PRICE_SHARE, 6);
  });

  describe("fresh Meat (docs/plan/livestock-meat-sales.md)", () => {
    const people = 1000;
    function setUp(purse: number): Market {
      setGoods([
        { i: 1, name: "Cattle", tags: ["food", "liveAnimal"], value: 5 },
        { i: 2, name: "Tallow", tags: ["fuel"], value: 2, recipes: [{ 1: 0.3 }] },
        { i: 3, name: "Meat", tags: ["food", "freshFood"], value: 2.5 },
        { i: 4, name: "Grain", tags: ["food", "stapleFood"], value: 1 }
      ] as Good[]);
      worldContext.populationRate = 1;
      worldContext.urbanization = 1;
      worldContext.pack = {
        burgs: [{ i: 0 } as Burg, { i: 1, market: 1, population: people } as unknown as Burg],
        cells: { i: [], h: [], pop: [] }
      } as unknown as PackedGraph;
      const stall = market({ 1: { stock: 10, price: 5 }, 4: { stock: 0, price: 1 } });
      stall.foodLedger = { ruralHouseholdWealth: 0 } as Market["foodLedger"];
      setMarkets([stall]);
      debitHouseholdWealth(1, getHouseholdWealth(1));
      creditHouseholdWealth(1, purse);
      return stall;
    }
    const meatWains = (10 * HERD_MEAT_OFFTAKE.Cattle.edibleKg) / WAIN_KG;

    it("sells the carcasses to a town that can pay and pays the farm families their share", () => {
      const stall = setUp(1000);
      // An empty shelf priced up by the old stock rule must not raise the bill.
      stall.goods[3] = { stock: 0, price: 7.5 };
      const result = settleSlaughter();
      expect(result.meat).toBeCloseTo(meatWains, 6);
      // The town wants more than ten cattle give, so it takes all of it.
      expect((people * getUrbanMeatKgPerPersonYear()) / 12 / WAIN_KG).toBeGreaterThan(meatWains);
      expect(result.meatSold).toBeCloseTo(meatWains, 2);
      const bill = meatWains * 2.5;
      expect(getHouseholdWealth(1)).toBeCloseTo(1000 - bill, 1);
      expect(getRuralHouseholdWealth(stall)).toBeCloseTo(bill * FARMGATE_PRICE_SHARE, 1);
      expect(stall.marketTreasury?.balance).toBeCloseTo(bill * (1 - FARMGATE_PRICE_SHARE), 1);
      expect(stall.goods[3]).toEqual({ stock: 0, price: 2.5 });
    });

    it("lets a poor town buy only from what is left after its staple bill, and the rest is eaten at home", () => {
      const stall = setUp(50);
      const budget = (50 - (people * getTownNeedLots(getGrainRation())) / 12) * MEAT_HOUSEHOLD_CASH_SHARE;
      const result = settleSlaughter();
      expect(result.meatSold).toBeCloseTo(budget / 2.5, 2);
      expect(result.meatSold).toBeLessThan(result.meat);
      expect(getRuralHouseholdWealth(stall)).toBeCloseTo(budget * FARMGATE_PRICE_SHARE, 1);
      // Nothing waits in stock for craft or trade, and the unsold meat earns nothing.
      expect(stall.goods[3].stock).toBe(0);
      expect(getHouseholdWealth(1)).toBeCloseTo(50 - budget, 1);
    });

    it("does not hold the staple bill back again when the food calendar has already paid it", () => {
      const stall = setUp(50);
      // Supply enough c.1300 carcasses so the purse, not supply, binds the purchase.
      stall.goods[1].stock = 20;
      recordStapleBillPaid();
      const result = settleSlaughter();
      expect(result.meatSold).toBeCloseTo((50 * MEAT_HOUSEHOLD_CASH_SHARE) / 2.5, 2);
      expect(getRuralHouseholdWealth(stall)).toBeGreaterThan(0);
      // The prepaid month is spent: the next settlement holds the bill back again.
      stall.goods[1].stock = 20;
      const again = settleSlaughter();
      expect(again.meatSold).toBeLessThan(result.meatSold);
      clearPrepaidStapleBills();
    });

    it("keeps the year's meat produced and sold, and closes the sold share when the year turns", () => {
      const stall = setUp(1000);
      settleSlaughter();
      const kg = 10 * HERD_MEAT_OFFTAKE.Cattle.edibleKg;
      expect(stall.meatSales).toMatchObject({ year: 1350, lastSoldShare: undefined });
      expect(stall.meatSales?.producedKg).toBeCloseTo(kg, 1);
      expect(stall.meatSales?.soldKg).toBeCloseTo(kg, 0);
      simulation.currentYear = 1351;
      stall.goods[1].stock = 10;
      settleSlaughter();
      expect(stall.meatSales?.year).toBe(1351);
      expect(stall.meatSales?.lastSoldShare).toBeCloseTo(1, 3);
    });
  });
});
