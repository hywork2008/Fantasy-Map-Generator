import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  getGoods,
  getMarkets,
  initEconomyContext,
  setBurgMarketLedgers,
  setFarmLaborRequired,
  setGoods,
  setHouseholdTextileWorkers,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { setEconomyCalibrationState } from "@/extensions/economy/store/economyCalibrationState";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { getLaborPointsPerLotAtDefaultRate } from "./craftDemandCalibration";
import { Goods } from "./goods-generator";
import { type GoodFlowRecord, setGoodFlowObserver } from "./goodsBalanceLedger";
import { calculateGoodDemand, calculateMarketTradeDemand } from "./markets/marketDemand";
import { Markets } from "./markets-generator";
import type { FoodLedger } from "./marketTypes";
import { buildRemainingCalibratedLots } from "./production/burgProductionState";
import { estimateRuralTextileProduction, settleRuralTextileProduction } from "./ruralTextileProduction";
import {
  getMarketBlanketDemandProfile,
  getMarketTextileDemandProfile,
  getTextileMarketOrders,
  settleTextileHouseholdDemand
} from "./textileDemand";
import { getLinenWardrobeShare, getRuralTextileRequiredWorkers } from "./textileHouseholdPolicy";
import { CLOTH_LOTS_PER_GARMENT, DYE_BAGS_PER_WOOL_CLOTH, WOOL_LOTS_PER_CLOTH } from "./textileRecipeContracts";
import { plainWoolTextileGoods, PLAIN_WOOL_TEXTILE_RECIPES as TEXTILE_RECIPES } from "./textileTestGoods";

const byName = (name: string) => getGoods().find(good => good.name === name)!;

describe("rural household wool processing", () => {
  let flows: GoodFlowRecord[];
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.populationRate = 1000;
    worldContext.urbanization = 1;
    worldContext.grid = { cells: { temp: Int8Array.from([10]) } } as typeof worldContext.grid;
    worldContext.pack = {
      burgs: [],
      states: [],
      cells: {
        i: [0],
        h: Uint8Array.from([30]),
        pop: Float32Array.from([100]),
        g: Uint16Array.from([0]),
        maleAdults: Float32Array.from([20]),
        femaleAdults: Float32Array.from([20])
      }
    } as unknown as PackedGraph;
    setGoods(plainWoolTextileGoods(["Wool", "Wool Cloth", "Wool Garments", "Wool Blankets"]));
    Goods.sync();
    setMarketCellColumn(Uint16Array.from([1]));
    setBurgMarketLedgers([]);
    setHouseholdTextileWorkers(Float32Array.from([5000]));
    setFarmLaborRequired(Float32Array.from([30]));
    setMarkets([
      {
        i: 1,
        centerBurgId: 0,
        color: "",
        goods: Object.fromEntries(
          getGoods().map(good => [good.i, { stock: good.name === "Wool" ? 1000 : 0, price: good.value }])
        ),
        foodLedger: { ruralHouseholdWealth: 100_000 } as FoodLedger,
        marketTreasury: { balance: 10 }
      }
    ]);
    flows = [];
    setGoodFlowObserver(flow => flows.push(flow));
    // The market routes below are tested without the families' garden flax; its own case turns it on.
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, gardenFibreSquareMetresPerPerson: 0 });
  });
  afterEach(() => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    setGoodFlowObserver(null);
    clearEconomyContext();
  });

  const addPlantRoutes = () => {
    setGoods(
      plainWoolTextileGoods([
        "Wool",
        "Wool Cloth",
        "Wool Garments",
        "Wool Blankets",
        "Flax",
        "Linen",
        "Linen Garments",
        "Hemp",
        "Cotton",
        "Cloth",
        "Garments"
      ])
    );
    Goods.sync();
    const market = getMarkets()[0];
    market.goods = Object.fromEntries(getGoods().map(good => [good.i, { stock: 0, price: good.value }]));
    return market;
  };

  it.each([
    ["Flax", "Linen", "Linen Garments"],
    ["Hemp", "Cloth", "Garments"],
    ["Cotton", "Cloth", "Garments"]
  ])(
    "self-supplies from paid %s with both processing stages and the shared wardrobe target",
    (fiber, cloth, product) => {
      const market = addPlantRoutes();
      market.goods[byName(fiber).i].stock = 5000;
      const before = market.foodLedger!.ruralHouseholdWealth!;
      settleTextileHouseholdDemand();
      const home = market.ruralTextileProduction!;
      expect(home.garments).toBeGreaterThan(0);
      expect(home.garments).toBeLessThanOrEqual(getMarketTextileDemandProfile(1).monthlyDemand);
      expect(home.blankets).toBe(0);
      const fiberPerProduct =
        TEXTILE_RECIPES[cloth].find(recipe => recipe[fiber])![fiber] * TEXTILE_RECIPES[product][0][cloth];
      const used = 5000 - market.goods[byName(fiber).i].stock;
      expect(used).toBeCloseTo(home.garments * fiberPerProduct, 8);
      expect(used * byName(fiber).value).toBeCloseTo(home.garmentSpending, 8);
      expect(market.foodLedger!.ruralHouseholdWealth).toBeCloseTo(before - home.garmentSpending, 8);
      expect(market.marketTreasury!.balance).toBeCloseTo(10 + home.garmentSpending, 8);
      expect(home.laborUsed).toBeLessThanOrEqual(home.laborCapacity);
      for (const name of [cloth, product]) {
        expect(market.goods[byName(name).i].stock).toBe(0);
        const balance = flows
          .filter(flow => flow.goodId === byName(name).i)
          .reduce((sum, flow) => sum + (flow.direction === "source" ? flow.units : -flow.units), 0);
        expect(balance).toBeCloseTo(0, 8);
      }
      expect(flows.some(flow => flow.goodId === byName(product).i && flow.category === "householdTextiles")).toBe(true);
    }
  );

  describe("with a town at the market", () => {
    const addTown = () => {
      worldContext.pack.burgs = [undefined, { i: 1, cell: 0, market: 1, population: 10 }] as never;
      setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 1_000_000 }]);
      const market = getMarkets()[0];
      market.foodLedger!.ruralHouseholdWealth = 1_000_000;
      const need = getMarketTextileDemandProfile(1).monthlyDemand;
      return { market, townNeed: (need * 10) / 110, ruralNeed: (need * 100) / 110 };
    };

    it("lets the families count on the shelf only for what the town does not buy of it", () => {
      const { market, townNeed, ruralNeed } = addTown();
      market.goods[byName("Wool Garments").i].stock = townNeed;
      settleTextileHouseholdDemand();
      expect(market.ruralTextileProduction!.garments).toBeCloseTo(ruralNeed, 3);
    });

    it("counts on the blankets, too, only for what the town does not buy of them", () => {
      const { market } = addTown();
      const need = getMarketBlanketDemandProfile(1).monthlyDemand;
      market.goods[byName("Wool Blankets").i].stock = (need * 10) / 110;
      settleTextileHouseholdDemand();
      expect(market.ruralTextileProduction!.blankets).toBeCloseTo((need * 100) / 110, 3);
    });

    it("sets the tailors to the families' orders as well as the townsfolk's wardrobes", () => {
      setEconomyCalibrationState({ applyCalibration: true });
      setHouseholdTextileWorkers(Float32Array.from([0])); // The families sew nothing at home.
      setFarmLaborRequired(Float32Array.from([1000]));
      const { market, townNeed } = addTown();
      const orders = getTextileMarketOrders(market).wardrobes;
      expect(orders).toBeGreaterThan(townNeed * 2);
      const { remainingCalibratedLots } = buildRemainingCalibratedLots(
        { getUrbanPopulationOfMarket: () => 10, householdContainerLots: new Map() } as never,
        { i: 1, market: 1 } as never,
        5,
        { productiveGoods: getGoods() } as never,
        1
      );
      expect(remainingCalibratedLots.get(byName("Wool Garments").i)).toBeCloseTo(orders / 2, 6);
      expect(remainingCalibratedLots.get(byName("Wool Blankets").i)).toBeCloseTo(
        getTextileMarketOrders(market).blankets / 2,
        6
      );
    });
  });

  it("makes linen clothes from the families' garden flax, unpaid and outside the market stock", () => {
    setMarketSettings({
      ...DEFAULT_MARKET_SETTINGS,
      gardenFibreSquareMetresPerPerson: 1,
      gardenFibreKgPerSquareMetre: 0.01
    });
    const market = addPlantRoutes();
    const before = market.foodLedger!.ruralHouseholdWealth!;
    settleTextileHouseholdDemand();
    const home = market.ruralTextileProduction!;
    // 100,000 people x 1 m2 x 0.01 kg a year, a month, in 25 kg bundles.
    const garden = (100_000 * 0.01) / 12 / 25;
    const flaxPerProduct = TEXTILE_RECIPES.Linen[0].Flax * TEXTILE_RECIPES["Linen Garments"][0].Linen;
    expect(home.garments).toBeCloseTo(
      Math.min(garden / flaxPerProduct, getMarketTextileDemandProfile(1).monthlyDemand),
      8
    );
    expect(home.garmentSpending).toBe(0);
    expect(market.foodLedger!.ruralHouseholdWealth).toBe(before);
    expect(market.goods[byName("Flax").i].stock).toBe(0);
    // What the month's work could not spin waits with the families.
    expect(market.gardenFlaxStock).toBeCloseTo(garden - home.garments * flaxPerProduct, 8);
    // The garden flax is no recipe draw on the market, so it does not price the market's flax.
    expect(flows.some(flow => flow.goodId === byName("Flax").i)).toBe(false);
    const route = home.homeDiagnostic!.routes.find(row => row.pass === "garden")!;
    expect(route.producedLots).toBeCloseTo(home.garments, 8);
    for (const name of ["Flax", "Linen", "Linen Garments"]) {
      const balance = flows
        .filter(flow => flow.goodId === byName(name).i && flow.category !== "householdTextiles")
        .reduce((sum, flow) => sum + (flow.direction === "source" ? flow.units : -flow.units), 0);
      expect(balance).toBeCloseTo(name === "Linen Garments" ? home.garments : 0, 8);
    }
  });

  it("makes the linen part from the garden flax first and buys wool only for the wool part", () => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    const market = addPlantRoutes();
    const woolPerGarment = TEXTILE_RECIPES["Wool Cloth"][0].Wool * TEXTILE_RECIPES["Wool Garments"][0]["Wool Cloth"];
    market.goods[byName("Wool").i] = { stock: 100, price: 1 };
    const home = settleRuralTextileProduction(market, 1, 0, 1000, 0);
    const linen = getLinenWardrobeShare();
    expect(home.garments).toBeCloseTo(1, 8);
    const route = home.homeDiagnostic!.routes[0];
    expect(route.pass).toBe("garden");
    expect(route.producedLots).toBeCloseTo(linen, 8);
    expect(100 - market.goods[byName("Wool").i].stock).toBeCloseTo((1 - linen) * woolPerGarment, 1);
    // Without wool the garden flax stands in for the wool part too, after bedding.
    const bare = addPlantRoutes();
    const fallback = settleRuralTextileProduction(bare, 1, 0, 1000, 0);
    expect(fallback.garments).toBeCloseTo(1, 8);
    expect(fallback.garmentSpending).toBe(0);
  });

  it("records the wool the wool part of the clothes and the blankets went without", () => {
    const market = addPlantRoutes();
    market.goods[byName("Wool").i] = { stock: 0, price: 1 };
    const home = settleRuralTextileProduction(market, 1, 1, 1000, 1000);
    expect(home.garments + home.blankets).toBe(0);
    const woolPerGarment = TEXTILE_RECIPES["Wool Cloth"][0].Wool * TEXTILE_RECIPES["Wool Garments"][0]["Wool Cloth"];
    const woolPerBlanket = TEXTILE_RECIPES["Wool Cloth"][0].Wool * TEXTILE_RECIPES["Wool Blankets"][0]["Wool Cloth"];
    expect(home.woolShortLots).toBeCloseTo((1 - getLinenWardrobeShare()) * woolPerGarment + woolPerBlanket, 8);
  });

  it("does not count as wool shortfall the blankets the families' bedding money buys from the market stock", () => {
    const market = addPlantRoutes();
    market.goods[byName("Wool").i] = { stock: 0, price: 1 };
    const woolPerBlanket = TEXTILE_RECIPES["Wool Cloth"][0].Wool * TEXTILE_RECIPES["Wool Blankets"][0]["Wool Cloth"];
    const reservation = { wardrobeNeed: 0, wardrobePrice: 1, blanketNeed: 1, blanketStock: 0.6, blanketPrice: 1 };
    const home = settleRuralTextileProduction(market, 0, 1, 0, 1000, reservation);
    expect(home.blankets).toBe(0);
    // 0.6 of the blanket comes from the stock they can pay for; only the other 0.4 lacked wool.
    expect(home.woolShortLots).toBeCloseTo(0.4 * woolPerBlanket, 8);
  });

  describe("dyed and undyed wool (docs/plan/dyes-lead-pewter-1300.md §2.2-§2.3)", () => {
    const dyedRoutes = () => {
      setGoods(
        [
          "Wool",
          "Woad",
          "Madder",
          "Wool Cloth",
          "Undyed Wool Cloth",
          "Wool Garments",
          "Undyed Wool Garments",
          "Wool Blankets"
        ].map(name => Goods.getDefaultGood(name)!)
      );
      Goods.sync();
      const market = getMarkets()[0];
      market.goods = Object.fromEntries(getGoods().map(good => [good.i, { stock: 0, price: good.value }]));
      market.goods[byName("Wool").i] = { stock: 1000, price: 1 };
      return market;
    };

    it("dyes the home cloth with bought woad for the dyed part, and weaves the undyed part plain", () => {
      const market = dyedRoutes();
      market.goods[byName("Woad").i] = { stock: 1000, price: 4 };
      const home = settleRuralTextileProduction(market, 1, 0, 100_000, 0);
      expect(home.garments).toBeCloseTo(1, 2);
      // The undyed part is the poorer households' share of the wool part; the dyed clothes take the rest.
      const undyed = DEFAULT_MARKET_SETTINGS.undyedWoolWardrobeShare * (1 - getLinenWardrobeShare());
      expect(home.undyedGarments).toBeCloseTo(undyed, 2);
      const woadPerGarment = DYE_BAGS_PER_WOOL_CLOTH * CLOTH_LOTS_PER_GARMENT;
      const dyed = home.garments - home.undyedGarments!;
      expect(1000 - market.goods[byName("Woad").i].stock).toBeCloseTo(dyed * woadPerGarment, 6);
      const woadDraws = flows.filter(flow => flow.goodId === byName("Woad").i && flow.category === "recipeInput");
      expect(woadDraws.reduce((sum, flow) => sum + flow.units, 0)).toBeCloseTo(dyed * woadPerGarment, 6);
      const woolPerGarment = WOOL_LOTS_PER_CLOTH * CLOTH_LOTS_PER_GARMENT;
      expect(home.garmentSpending).toBeCloseTo(home.garments * woolPerGarment + dyed * woadPerGarment * 4, 1);
    });

    it("weaves the whole wool part plain when the market has no dye", () => {
      const market = dyedRoutes();
      const home = settleRuralTextileProduction(market, 1, 0, 100_000, 0);
      // Whole hundredths of payment leave a sliver.
      expect(home.garments).toBeCloseTo(1, 2);
      expect(home.undyedGarments).toBeCloseTo(home.garments, 9);
    });

    it("weaves the blankets of undyed cloth, with no dye", () => {
      const market = dyedRoutes();
      market.goods[byName("Woad").i] = { stock: 1000, price: 4 };
      const home = settleRuralTextileProduction(market, 0, 1, 0, 100_000);
      expect(home.blankets).toBeCloseTo(1, 1);
      expect(market.goods[byName("Woad").i].stock).toBe(1000);
    });
  });

  it("spins the families' own clip first, unpaid and outside the market stock, and buys only the rest", () => {
    const market = addPlantRoutes();
    const woolPerBlanket = TEXTILE_RECIPES["Wool Cloth"][0].Wool * TEXTILE_RECIPES["Wool Blankets"][0]["Wool Cloth"];
    market.goods[byName("Wool").i] = { stock: 100, price: 1 };
    market.homeWoolStock = woolPerBlanket / 2;
    const before = market.foodLedger!.ruralHouseholdWealth!;
    const home = settleRuralTextileProduction(market, 0, 1, 0, 1000);
    // The bought half is paid in whole hundredths, so a sliver short of a whole blanket.
    expect(home.blankets).toBeCloseTo(1, 1);
    expect(market.homeWoolStock).toBe(0);
    // Half the blanket's wool was the families' own: only the other half came off the market and was paid.
    expect(100 - market.goods[byName("Wool").i].stock).toBeCloseTo(home.blanketSpending, 8);
    expect(home.blanketSpending).toBeCloseTo(woolPerBlanket / 2, 2);
    expect(market.foodLedger!.ruralHouseholdWealth).toBeCloseTo(before - home.blanketSpending, 8);
    const draws = flows.filter(flow => flow.goodId === byName("Wool").i && flow.category === "recipeInput");
    expect(draws.reduce((sum, flow) => sum + flow.units, 0)).toBeCloseTo(home.blanketSpending, 8);
    expect(home.woolNeedLots).toBeCloseTo(woolPerBlanket, 8);
  });

  it("orders the wool the families' own clip lacks, spinning the clip once across the local and imported plans", () => {
    const market = addPlantRoutes();
    const woolPerBlanket = TEXTILE_RECIPES["Wool Cloth"][0].Wool * TEXTILE_RECIPES["Wool Blankets"][0]["Wool Cloth"];
    market.goods[byName("Wool").i] = { stock: 0, price: 1 };
    market.homeWoolStock = woolPerBlanket / 2;
    const plan = estimateRuralTextileProduction(market, 0, 1, 0, 1000);
    // Half the blanket is the families' own clip; the other half must be ordered, not spun from the same clip again.
    expect(plan.blankets).toBeCloseTo(1, 1);
    expect(plan.inputOrders![byName("Wool").i]).toBeCloseTo(woolPerBlanket / 2, 2);
    expect(market.homeWoolStock).toBe(woolPerBlanket / 2);
  });

  it("uses cheaper fiber first then falls back within one need, budget and labor limit", () => {
    const market = addPlantRoutes();
    const cottonPerGarment = TEXTILE_RECIPES.Cloth[2].Cotton * TEXTILE_RECIPES.Garments[0].Cloth;
    market.goods[byName("Cotton").i] = { stock: cottonPerGarment / 4, price: 1 };
    market.goods[byName("Wool").i] = { stock: 100, price: 100 };
    const home = settleRuralTextileProduction(market, 1, 0, 1000, 0);
    expect(home.garments).toBeCloseTo(1, 3);
    expect(home.garments).toBeLessThanOrEqual(1);
    expect(home.garmentSpending).toBeLessThanOrEqual(1000);
    expect(home.laborUsed).toBeLessThanOrEqual(home.laborCapacity);
    expect(market.goods[byName("Cotton").i].stock).toBeLessThan(0.01);
    expect(market.goods[byName("Wool").i].stock).toBeLessThan(100);
    expect(market.foodLedger!.ruralHouseholdWealth).toBeCloseTo(100_000 - home.garmentSpending, 8);
  });

  it("reserves labor with no wool chain and weighs each fibre by its wardrobe part", () => {
    addPlantRoutes();
    const goods = getGoods();
    const linenOnly = goods.filter(good => ["Flax", "Linen", "Linen Garments"].includes(good.name));
    const woolOnly = goods.filter(good => ["Wool", "Wool Cloth", "Wool Garments"].includes(good.name));
    const linen = getRuralTextileRequiredWorkers(worldContext, 0, linenOnly);
    const wool = getRuralTextileRequiredWorkers(worldContext, 0, woolOnly);
    expect(linen).toBeGreaterThan(0);
    // Each part of the wardrobe takes its own fibre's work (docs/plan/wardrobe-fibre-mix.md §4).
    const share = getLinenWardrobeShare();
    expect(getRuralTextileRequiredWorkers(worldContext, 0, [...linenOnly, ...woolOnly])).toBeCloseTo(
      linen * share + wool * (1 - share),
      8
    );
  });

  it.each(["technology", "byproduct", "multiple inputs"])("leaves linen recipes with %s to workshops", gate => {
    const market = addPlantRoutes();
    market.goods[byName("Flax").i].stock = 5000;
    const linen = byName("Linen");
    if (gate === "technology") linen.recipeTechnologies = ["restricted"];
    if (gate === "byproduct") linen.byproducts = [{ 12345: 1 }];
    if (gate === "multiple inputs") linen.recipes![0][12345] = 1;
    expect(settleRuralTextileProduction(market, 1, 0, 1000, 0).garments).toBe(0);
    expect(market.goods[byName("Flax").i].stock).toBe(5000);
  });

  it.each([
    ["Wool Cloth", "Wool Garments"],
    ["Cloth", "Garments"],
    ["Linen", "Linen Garments"],
    ["Wool Cloth", "Wool Blankets"]
  ])("buys %s for %s and charges tailoring without repeating weaving", (cloth, product) => {
    const market = addPlantRoutes();
    const bedding = product === "Wool Blankets";
    market.goods[byName(cloth).i] = { stock: 100, price: 10 };
    const home = settleRuralTextileProduction(market, bedding ? 0 : 1, bedding ? 1 : 0, 1000, 1000);
    const produced = bedding ? home.blankets : home.garments;
    expect(produced).toBeGreaterThan(0);
    const clothPerProduct = TEXTILE_RECIPES[product][0][cloth];
    expect(100 - market.goods[byName(cloth).i].stock).toBeCloseTo(produced * clothPerProduct, 8);
    expect(home.laborUsed).toBeCloseTo(produced * getLaborPointsPerLotAtDefaultRate(product)! * 1000, 8);
    expect(home.purchasedClothSpending).toBeCloseTo(produced * clothPerProduct * 10, 8);
    expect(home.purchasedClothGarments).toBe(home.garments);
    expect(home.purchasedClothBlankets).toBe(home.blankets);
    expect(market.foodLedger!.ruralHouseholdWealth).toBeCloseTo(100_000 - home.purchasedClothSpending!, 8);
    expect(market.marketTreasury!.balance).toBeCloseTo(10 + home.purchasedClothSpending!, 8);
    expect(flows.filter(flow => flow.goodId === byName(cloth).i && flow.direction === "source")).toHaveLength(0);
    // Linen buys its wardrobe part first and the rest after bedding (wardrobe-fibre-mix.md §3.1).
    const drawn = flows.filter(flow => flow.goodId === byName(cloth).i && flow.direction === "sink");
    expect(drawn.reduce((sum, flow) => sum + flow.units, 0)).toBeCloseTo(produced * clothPerProduct, 8);
    expect(market.goods[byName(product).i].stock).toBe(0);
  });

  it("shares the target and labor between home weaving and bought cloth without recreating market cloth", () => {
    const market = addPlantRoutes();
    const wool = byName("Wool");
    const cloth = byName("Wool Cloth");
    const woolPerProduct = 6 * TEXTILE_RECIPES["Wool Garments"][0]["Wool Cloth"];
    market.goods[wool.i] = { stock: woolPerProduct / 4, price: 1 };
    market.goods[cloth.i] = { stock: 100, price: 100 };
    const home = settleRuralTextileProduction(market, 1, 0, 1000, 0);
    expect(home.garments).toBeCloseTo(1, 3);
    expect(home.garments).toBeLessThanOrEqual(1);
    expect(home.purchasedClothGarments).toBeGreaterThan(0);
    expect(home.purchasedClothGarments).toBeLessThan(home.garments);
    expect(home.garmentSpending).toBeLessThanOrEqual(1000);
    const woven = flows
      .filter(flow => flow.goodId === cloth.i && flow.direction === "source")
      .reduce((sum, flow) => sum + flow.units, 0);
    const consumed = flows
      .filter(flow => flow.goodId === cloth.i && flow.direction === "sink")
      .reduce((sum, flow) => sum + flow.units, 0);
    expect(woven + 100 - market.goods[cloth.i].stock).toBeCloseTo(consumed, 8);
    expect(home.laborUsed).toBeCloseTo(
      home.garments * getLaborPointsPerLotAtDefaultRate("Wool Garments")! * 1000 +
        woven * getLaborPointsPerLotAtDefaultRate("Wool Cloth")! * 1000,
      8
    );
  });

  it("plans tailoring with no raw fiber and limits bought-cloth output by the remaining work and cash", () => {
    const market = addPlantRoutes();
    const supported = getGoods().filter(good => ["Linen", "Linen Garments"].includes(good.name));
    expect(getRuralTextileRequiredWorkers(worldContext, 0, supported)).toBeGreaterThan(0);
    setHouseholdTextileWorkers(Float32Array.from([1]));
    setFarmLaborRequired(Float32Array.from([0]));
    market.goods[byName("Linen").i] = { stock: 100, price: 10 };
    const home = settleRuralTextileProduction(market, 1, 0, 0.01, 0);
    expect(home.garments).toBeGreaterThan(0);
    expect(home.garmentSpending).toBeLessThanOrEqual(0.01);
    expect(home.laborUsed).toBeLessThanOrEqual(1);
    expect(home.garments).toBeLessThanOrEqual(1 / 972);
  });

  it("quotes affordable missing inputs without consuming stock, cash, work or flows", () => {
    const market = addPlantRoutes();
    market.foodLedger!.ruralHouseholdWealth = 100;
    const before = structuredClone(market);
    const orders = getTextileMarketOrders(market);
    expect(Object.values(orders.inputs).reduce((sum, units) => sum + units, 0)).toBeGreaterThan(0);
    const inputBill = Object.entries(orders.inputs).reduce(
      (sum, [id, units]) => sum + units * market.goods[+id].price,
      0
    );
    const garmentPrice = Math.min(
      ...["Garments", "Wool Garments", "Linen Garments"].map(name => market.goods[byName(name).i].price)
    );
    expect(
      inputBill + orders.wardrobes * garmentPrice + orders.blankets * market.goods[byName("Wool Blankets").i].price
    ).toBeLessThanOrEqual(5 + 1e-8);
    expect(getTextileMarketOrders(market)).toEqual(orders);
    expect(market).toEqual(before);
    expect(flows).toHaveLength(0);
    settleTextileHouseholdDemand();
    expect(market.ruralTextileProduction!.garments).toBe(0);
  });

  it("does not quote inputs without rural cash or workers, or when finished supply meets the need", () => {
    const market = addPlantRoutes();
    market.goods[byName("Wool Garments").i].stock = 100;
    market.goods[byName("Wool Blankets").i].stock = 100;
    expect(getTextileMarketOrders(market).inputs).toEqual({});
    expect(getTextileMarketOrders(market).wardrobes).toBeGreaterThan(0);
    market.goods[byName("Wool Garments").i].stock = 0;
    market.goods[byName("Wool Blankets").i].stock = 0;
    setHouseholdTextileWorkers(new Float32Array());
    expect(getTextileMarketOrders(market).inputs).toEqual({});
    setHouseholdTextileWorkers(Float32Array.from([5000]));
    market.foodLedger!.ruralHouseholdWealth = 0;
    expect(getTextileMarketOrders(market)).toEqual({ wardrobes: 0, blankets: 0, inputs: {} });
  });

  it("adds the same paid input orders to price and trade demand while retaining custom demand", () => {
    const market = addPlantRoutes();
    Markets.sync();
    const orders = getTextileMarketOrders(market);
    const [id, units] = Object.entries(orders.inputs).find(([, units]) => units > 0)!;
    const good = getGoods().find(good => good.i === +id)!;
    good.priceElasticity = -1;
    expect(calculateGoodDemand(Markets, good, 10, 100, 0.2, 0.3, good.value * 2, 1)).toBeCloseTo(units + 2.5, 8);
    const ctx = {
      strategicDemandByMarket: new Map(),
      luxuryBudgets: null,
      textileOrdersByMarket: new Map([[1, orders]])
    };
    const expected = calculateGoodDemand(Markets, good, 10, 100, 0.2, 0.3, market.goods[good.i].price, 1);
    expect(calculateMarketTradeDemand(Markets, good, 1, 10, 100, 0.2, 0.3, ctx)).toBeCloseTo(expected, 8);
    // The wool the families went without is trade demand for wool only (docs/plan/sheep-target-setting.md §8).
    const wool = byName("Wool");
    market.goods[wool.i] ??= { stock: 0, price: wool.value };
    const woolDemand = calculateGoodDemand(Markets, wool, 10, 100, 0.2, 0.3, market.goods[wool.i].price, 1);
    market.ruralTextileProduction = { ...market.ruralTextileProduction!, woolShortLots: 2.5 };
    expect(calculateMarketTradeDemand(Markets, wool, 1, 10, 100, 0.2, 0.3, ctx)).toBeCloseTo(woolDemand + 2.5, 8);
    expect(calculateMarketTradeDemand(Markets, good, 1, 10, 100, 0.2, 0.3, ctx)).toBeCloseTo(expected, 8);
  });

  it.each([0, 0.5, 100])(
    "releases wardrobe savings to bedding and prefers the available %s blanket lots",
    blanketStock => {
      const market = getMarkets()[0];
      market.foodLedger!.ruralHouseholdWealth = 2000;
      market.goods[byName("Wool").i].price = 1;
      market.goods[byName("Wool Garments").i].price = 130;
      market.goods[byName("Wool Blankets").i] = { stock: blanketStock, price: 8 };
      const initial = structuredClone(market);
      const orders = getTextileMarketOrders(market);
      expect(market).toEqual(initial);
      const inputBill = Object.entries(orders.inputs).reduce(
        (sum, [id, units]) => sum + units * market.goods[+id].price,
        0
      );
      expect(inputBill + orders.wardrobes * 130 + orders.blankets * 8).toBeLessThanOrEqual(100 + 1e-8);
      settleTextileHouseholdDemand();
      const home = market.ruralTextileProduction!;
      expect(home.garments).toBeGreaterThan(0);
      expect(market.blanketLedger!.householdConsumption).toBeGreaterThan(0);
      expect(home.beddingDiagnostic!.beddingBudget).toBeGreaterThan(0);
      expect(home.beddingDiagnostic!.wardrobeHomeLots).toBe(home.garments);
      expect(home.beddingDiagnostic!.routes.reduce((sum, route) => sum + route.producedLots, 0)).toBeCloseTo(
        home.blankets,
        10
      );
      const spent = market.textileLedger!.householdSpending! + market.blanketLedger!.householdSpending!;
      expect(spent).toBeLessThanOrEqual(100);
      expect(market.foodLedger!.ruralHouseholdWealth).toBeCloseTo(2000 - spent, 2);
      expect(market.marketTreasury!.balance).toBeCloseTo(10 + spent, 2);
      expect(home.laborUsed).toBeLessThanOrEqual(home.laborCapacity);
      if (blanketStock === 100) {
        expect(home.blankets).toBe(0);
        expect(home.beddingDiagnostic!.beddingLaborReserved).toBe(0);
        expect(orders.blankets).toBeGreaterThan(0);
        expect(market.goods[byName("Wool Blankets").i].stock).toBeLessThan(100);
      } else {
        expect(home.blankets).toBeGreaterThan(0);
        expect(market.goods[byName("Wool Blankets").i].stock).toBeCloseTo(0, 2);
      }
    }
  );

  it("keeps the wardrobe cash reservation when little home work leaves clothing unaffordable", () => {
    // The old rule: cash is held for the whole unmet wardrobe need, even with no wardrobes on the shelf.
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, beddingCashReserve: "wardrobeNeed" });
    const market = getMarkets()[0];
    market.foodLedger!.ruralHouseholdWealth = 2000;
    market.goods[byName("Wool").i].price = 1;
    market.goods[byName("Wool Garments").i].price = 130;
    market.goods[byName("Wool Blankets").i] = { stock: 100, price: 8 };
    setHouseholdTextileWorkers(Float32Array.from([10]));
    expect(getTextileMarketOrders(market).blankets).toBe(0);
    settleTextileHouseholdDemand();
    expect(market.ruralTextileProduction!.garments).toBeGreaterThan(0);
    expect(market.ruralTextileProduction!.blankets).toBe(0);
    expect(market.ruralTextileProduction!.beddingDiagnostic!.beddingBudget).toBe(0);
    expect(market.ruralTextileProduction!.beddingDiagnostic!.remainingWardrobeCost).toBeGreaterThan(100);
    expect(market.blanketLedger!.householdConsumption).toBe(0);
    expect(market.goods[byName("Wool Blankets").i].stock).toBe(100);
  });

  it.each(["labor", "stock", "cash", "price", "rounding"])(
    "captures the actual bedding %s constraint without inventing production",
    constraint => {
      const market = getMarkets()[0];
      market.goods[byName("Wool").i].price = 1;
      market.goods[byName("Wool Cloth").i] = { stock: 0, price: 100 };
      if (constraint === "labor") setHouseholdTextileWorkers(new Float32Array());
      if (constraint === "stock") market.goods[byName("Wool").i].stock = 0;
      if (constraint === "price") {
        market.goods[byName("Wool").i].price = 0;
        market.goods[byName("Wool Cloth").i].price = 0;
      }
      if (constraint === "rounding") market.goods[byName("Wool").i].stock = 0.000001;
      const result = settleRuralTextileProduction(market, 0, 1, 0, constraint === "cash" ? 0 : 100);
      const diagnostic = result.beddingDiagnostic!;
      expect(result.blankets).toBe(0);
      if (constraint === "labor") {
        expect(result.homeDiagnostic!.status).toBe("noLabor");
        expect(diagnostic.laborAfterGarments).toBe(0);
        expect(diagnostic.routes).toHaveLength(0);
      } else {
        const route = diagnostic.routes.find(route => route.weavesCloth)!;
        if (constraint === "stock") expect(route.stockLimitLots).toBe(0);
        if (constraint === "cash") expect(route.cashLimitLots).toBe(0);
        if (constraint === "price") expect(route.inputPrice).toBeNull();
        if (constraint === "rounding") expect(route.belowPaymentPrecision).toBe(true);
        expect(route.producedLots).toBe(0);
        const homeRoute = result.homeDiagnostic!.routes.find(
          row => row.productGoodId === byName("Wool Blankets").i && row.weavesCloth
        )!;
        // A sliver of wool is still a materials limit; the rounding to no payment is a secondary reason.
        const reason = { stock: "materials", cash: "budget", price: "missingPrice", rounding: "materials" }[constraint];
        expect(homeRoute.primary).toBe(reason);
        expect(homeRoute.constraints).toContain(reason);
        if (constraint === "rounding") expect(homeRoute.constraints).toContain("paymentPrecision");
      }
    }
  );

  it("captures clothing routes and the remaining home need without inventing a market shortage", () => {
    const market = getMarkets()[0];
    market.goods[byName("Wool").i].stock = 0;
    const result = settleRuralTextileProduction(market, 1, 0, 1000, 0);
    expect(result.garments).toBe(0);
    expect(result.homeDiagnostic!.garmentUnmetAfterHome).toBe(1);
    const routes = result.homeDiagnostic!.routes.filter(row => row.productGoodId === byName("Wool Garments").i);
    expect(routes.some(row => row.primary === "materials")).toBe(true);
    expect(routes.some(row => row.pass === "releasedLabor")).toBe(true);
    expect(routes.every(row => row.producedLots === 0)).toBe(true);
    expect(estimateRuralTextileProduction(market, 1, 0, 1000, 0).homeDiagnostic).toBeUndefined();
  });

  it("shares scarce work between independent garment and blanket needs without increasing total capacity", () => {
    const market = getMarkets()[0];
    market.goods[byName("Wool").i].price = 1;
    setHouseholdTextileWorkers(Float32Array.from([10]));
    const before = market.goods[byName("Wool").i].stock;
    const home = settleRuralTextileProduction(market, 1, 10, 1000, 1000);
    expect(home.garments).toBeGreaterThan(0);
    expect(home.blankets).toBeGreaterThan(0);
    expect(home.garments).toBeLessThanOrEqual(1);
    expect(home.blankets).toBeLessThanOrEqual(10);
    expect(home.beddingDiagnostic!.beddingLaborReserved).toBeGreaterThan(0);
    expect(home.laborUsed).toBeLessThanOrEqual(10);
    const bill = home.garmentSpending + home.blanketSpending;
    expect(before - market.goods[byName("Wool").i].stock).toBeCloseTo(bill, 8);
    expect(market.foodLedger!.ruralHouseholdWealth).toBeCloseTo(100_000 - bill, 8);
  });

  it("counts as short of wool only what the families' spare hands could have spun (labor-per-good.md §10.22)", () => {
    const market = getMarkets()[0];
    market.goods[byName("Wool").i].price = 1;
    // Hands run out with wool and money to spare: the clothes not made want hands, not wool.
    setHouseholdTextileWorkers(Float32Array.from([10]));
    const handsShort = settleRuralTextileProduction(market, 1, 10, 1000, 1000);
    // About 0.99 wardrobes and 9.9 blankets were not made, about 1.8 lots of wool as counted before; the spare
    // tenth of the hands could have spun a few hundredths of a lot of it.
    expect(handsShort.garments).toBeLessThan(1);
    expect(handsShort.woolShortLots).toBeLessThan(0.01);
    // With hands to spare and no wool to buy, the clothes not made want wool.
    market.goods[byName("Wool").i].stock = 0;
    setHouseholdTextileWorkers(Float32Array.from([1000]));
    const woolShort = settleRuralTextileProduction(market, 1, 10, 1000, 1000);
    expect(woolShort.woolShortLots).toBeGreaterThan(0);
  });

  it("does not hold work for bedding without usable material", () => {
    const market = addPlantRoutes();
    market.goods[byName("Cotton").i] = { stock: 1000, price: 1 };
    setHouseholdTextileWorkers(Float32Array.from([10]));
    const home = settleRuralTextileProduction(market, 1, 10, 1000, 1000);
    expect(home.garments).toBeGreaterThan(0);
    expect(home.blankets).toBe(0);
    expect(home.beddingDiagnostic!.beddingLaborReserved).toBe(0);
  });

  it("returns reserved work to garments when reduced garment output leaves no bedding cash", () => {
    const market = getMarkets()[0];
    market.goods[byName("Wool").i].price = 0.01;
    setHouseholdTextileWorkers(Float32Array.from([1000]));
    const home = settleRuralTextileProduction(market, 2, 10000, 4, 0, {
      wardrobeNeed: 2,
      wardrobePrice: 10,
      blanketNeed: 10000,
      blanketStock: 0,
      blanketPrice: 8
    });
    expect(home.beddingDiagnostic!.beddingLaborReserved).toBeGreaterThan(0);
    expect(home.beddingDiagnostic!.beddingBudget).toBe(0);
    expect(home.beddingDiagnostic!.releasedLaborToGarments).toBeGreaterThan(0);
    expect(home.blankets).toBe(0);
    // Three whole-cent lots of wool at 0.01 make 3 / (4 × 0.444) = 1.69 of the 2 lots of garments.
    expect(home.garments).toBeGreaterThan(1.6);
    expect(home.garments).toBeLessThan(2);
    expect(home.laborUsed).toBeLessThanOrEqual(1000);
    expect(home.garmentSpending).toBeLessThanOrEqual(4);
  });

  it("quotes available cloth before a cheaper missing fiber instead of ordering a second wardrobe", () => {
    const market = addPlantRoutes();
    market.goods[byName("Cotton").i] = { stock: 0, price: 0.01 };
    market.goods[byName("Linen").i] = { stock: 100, price: 10 };
    const before = structuredClone(market);
    const plan = estimateRuralTextileProduction(market, 1, 0, 1000, 0);
    expect(plan.garments).toBeCloseTo(1, 8);
    expect(plan.inputOrders![byName("Linen").i]).toBeCloseTo(12, 8);
    expect(plan.inputOrders![byName("Cotton").i] ?? 0).toBe(0);
    expect(plan.garmentSpending).toBeCloseTo(120, 8);
    expect(market).toEqual(before);
    expect(flows).toHaveLength(0);
    const actual = settleRuralTextileProduction(market, 1, 0, 1000, 0);
    expect(plan.inputOrders).toEqual(actual.inputOrders);
    expect(plan.laborUsed).toBeCloseTo(actual.laborUsed, 8);
  });

  it.each([
    [300, 1000],
    [2000, 40]
  ])("orders only residual work and cash after local material use (%s workers, %s cash)", (workers, budget) => {
    const market = addPlantRoutes();
    for (const good of getGoods()) market.goods[good.i].price = 1000;
    market.goods[byName("Cotton").i] = { stock: 0, price: 1 };
    market.goods[byName("Linen").i] = { stock: 3, price: 10 };
    setHouseholdTextileWorkers(Float32Array.from([workers]));
    const before = structuredClone(market);
    const plan = estimateRuralTextileProduction(market, 1, 0, budget, 0);
    // Gross orders can also include a small residual import of the same cloth.
    expect(plan.inputOrders![byName("Linen").i]).toBeGreaterThanOrEqual(3);
    expect(plan.inputOrders![byName("Cotton").i]).toBeGreaterThan(0);
    expect(plan.garments).toBeGreaterThan(0.25);
    expect(plan.garments).toBeLessThanOrEqual(1);
    expect(plan.garmentSpending).toBeLessThanOrEqual(budget);
    expect(plan.laborUsed).toBeLessThanOrEqual(workers);
    const bill = Object.entries(plan.inputOrders!).reduce(
      (sum, [id, units]) => sum + units * market.goods[+id].price,
      0
    );
    expect(bill).toBeCloseTo(plan.garmentSpending, 8);
    expect(market).toEqual(before);
    expect(estimateRuralTextileProduction(market, 1, 0, budget, 0)).toEqual(plan);
    expect(flows).toHaveLength(0);
  });

  it("pays for real fiber and uses shared labor to self-supply independent replacements without buying them twice", () => {
    const market = getMarkets()[0];
    const wool = byName("Wool");
    const woolBefore = market.goods[wool.i].stock;
    settleTextileHouseholdDemand();
    const home = market.ruralTextileProduction!;
    expect(home.garments).toBeGreaterThan(0);
    expect(home.blankets).toBeGreaterThan(0);
    expect(home.laborUsed).toBeGreaterThan(0);
    expect(home.laborUsed).toBeLessThanOrEqual(home.laborCapacity);
    const paid = home.garmentSpending + home.blanketSpending;
    expect(market.foodLedger!.ruralHouseholdWealth).toBeCloseTo(100_000 - paid, 8);
    expect(market.marketTreasury!.balance).toBeCloseTo(10 + paid, 8);
    expect((woolBefore - market.goods[wool.i].stock) * wool.value).toBeCloseTo(paid, 8);
    expect(market.textileLedger!.householdConsumption).toBeCloseTo(home.garments, 2);
    expect(market.blanketLedger!.householdConsumption).toBeCloseTo(home.blankets, 2);
    expect(home.garments).toBeLessThanOrEqual(getMarketTextileDemandProfile(1).monthlyDemand);
    expect(home.blankets).toBeLessThanOrEqual(getMarketBlanketDemandProfile(1).monthlyDemand);
    for (const good of getGoods().filter(good => good.name !== "Wool")) {
      expect(market.goods[good.i].stock).toBe(0);
      const produced = flows
        .filter(flow => flow.goodId === good.i && flow.direction === "source")
        .reduce((sum, flow) => sum + flow.units, 0);
      const consumed = flows
        .filter(flow => flow.goodId === good.i && flow.direction === "sink")
        .reduce((sum, flow) => sum + flow.units, 0);
      expect(produced).toBeCloseTo(consumed, 10);
    }
    expect(market.textileLedger!.ruralHomeProduction).toBe(home.garments);
    settleTextileHouseholdDemand();
    expect(market.ruralTextileProduction!.laborUsed).toBeLessThanOrEqual(home.laborCapacity);
    expect(market.textileLedger!.cumulativeRuralHomeProduction).toBeCloseTo(
      home.garments + market.ruralTextileProduction!.garments,
      10
    );
  });

  it.each(["cash", "fiber", "labor", "population"])("does not create products without %s", missing => {
    const market = getMarkets()[0];
    if (missing === "cash") market.foodLedger!.ruralHouseholdWealth = 0;
    if (missing === "fiber") market.goods[byName("Wool").i].stock = 0;
    if (missing === "labor") setHouseholdTextileWorkers(new Float32Array());
    if (missing === "population") {
      worldContext.pack.cells.maleAdults.fill(0);
      worldContext.pack.cells.femaleAdults.fill(0);
    }
    settleTextileHouseholdDemand();
    expect(market.ruralTextileProduction!.garments).toBe(0);
    expect(market.ruralTextileProduction!.blankets).toBe(0);
    expect(market.marketTreasury!.balance).toBe(10);
  });

  it("uses the same labor for weaving and both final goods and caps work after adult losses", () => {
    setHouseholdTextileWorkers(Float32Array.from([10]));
    setFarmLaborRequired(Float32Array.from([0.01]));
    settleTextileHouseholdDemand();
    expect(getMarkets()[0].ruralTextileProduction!.laborUsed).toBeLessThanOrEqual(10);
    const home = getMarkets()[0].ruralTextileProduction!;
    expect(home.laborUsed).toBeCloseTo(
      home.garments *
        (getLaborPointsPerLotAtDefaultRate("Wool Garments")! +
          getLaborPointsPerLotAtDefaultRate("Wool Cloth")! * CLOTH_LOTS_PER_GARMENT) *
        1000 +
        home.blankets * (0.0151875 + (getLaborPointsPerLotAtDefaultRate("Wool Cloth")! * 250) / 0.95 / 4000) * 1000,
      8
    );
    worldContext.pack.cells.maleAdults[0] = 0.001;
    worldContext.pack.cells.femaleAdults[0] = 0.001;
    settleTextileHouseholdDemand();
    expect(getMarkets()[0].ruralTextileProduction!.laborCapacity).toBeCloseTo(2, 5);
  });

  it("can buy fiber for self-supply when finished stock exists but households cannot afford enough", () => {
    const market = getMarkets()[0];
    market.foodLedger!.ruralHouseholdWealth = 100;
    market.goods[byName("Wool Garments").i].stock = 100;
    settleTextileHouseholdDemand();
    expect(market.ruralTextileProduction!.garments).toBeGreaterThan(5 / byName("Wool Garments").value);
    expect(market.ruralTextileProduction!.garmentSpending).toBeLessThanOrEqual(5);
    expect(market.foodLedger!.ruralHouseholdWealth).toBeGreaterThanOrEqual(95);
  });

  it("keeps edited multi-input recipes with the workshops and gives existing finished supply priority", () => {
    byName("Wool Cloth").recipes = [{ [byName("Wool").i]: 6, 12345: 1 }];
    settleTextileHouseholdDemand();
    expect(getMarkets()[0].ruralTextileProduction!.laborUsed).toBe(0);
    byName("Wool Cloth").recipes = [{ [byName("Wool").i]: 6 }];
    const market = getMarkets()[0];
    market.goods[byName("Wool Garments").i].stock = 100;
    market.goods[byName("Wool Blankets").i].stock = 100;
    settleTextileHouseholdDemand();
    expect(market.ruralTextileProduction!.laborUsed).toBe(0);
    expect(market.textileLedger!.ruralConsumption).toBeGreaterThan(0);
  });
});
