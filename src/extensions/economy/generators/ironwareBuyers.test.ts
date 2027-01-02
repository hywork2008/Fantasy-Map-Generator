import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("./footwearDemand", { spy: true });
vi.mock("./householdWealth", { spy: true });
vi.mock("./husbandry", { spy: true });
vi.mock("./ruralHouseholdWealth", { spy: true });

import { getOrCreateFaunaStockTable } from "@/extensions/economy/context/cellTables";
import {
  clearEconomyContext,
  getGoods,
  getMarkets,
  getStateAgriculturalProductivity,
  initEconomyContext,
  setCultivatedArea,
  setGoodCellColumn,
  setGoods,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import {
  IRON_TOOLS_TECHNOLOGY_ID,
  resetTechnologyProgress,
  setTechnologyProgressForTests
} from "@/generators/technologyProgress";
import type { TechnologyStage } from "@/generators/technologyTypes";
import { setShipyardNailsFirstEnabled } from "@/simulation/shipyardBuildSettings";
import { AgTechInvestment } from "./agTechInvestment";
import {
  getAnnualLotsPerTownPerson,
  getGoodDemandCalibration,
  getTownToolsSetsPerPerson,
  setFarmToolsFloorProvider
} from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { getFarmToolSetsPerHectare } from "./farmToolsDemand";
import { getMarketBuyerFactor } from "./footwearDemand";
import "./forgeCharcoalFloor";
import { clearFarmToolsFloor } from "./farmToolsFloor";
import { Goods } from "./goods-generator";
import { clearHorseIronwareBudget } from "./horseIronwareBudget";
import { openRuralTownBudget, peekRuralTownGoodsBudget, recordRuralTownGoodsPaid } from "./householdWealth";
import { getWorkingHorseTargetsAtCell } from "./husbandry";
import { clearIronToolsDemandShares } from "./ironToolsDemand";
import { settleIronwareBuyers } from "./ironwareBuyers";
import { getIronwareTradeDemandByMarket, getTownIronwareMonthlyLots } from "./ironwareTradeDemand";
import { Markets } from "./markets-generator";
import { debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import { ShipyardPriceDemand } from "./shipyardPriceDemand";
import { planStartToolsStock, seedStartToolsStock } from "./startToolsStock";

const HORSESHOES_ID = 1;
const TOOLS_ID = 2;
/** 100 breeding and 50 old horses wear 150 × 0.8 kg a year: 1.2 lots, 0.1 a month. */
// The farm families of the market (getMarketBuyerFactor: the market's people over its towns') and their purse.
const farms = { buyerFactor: 1, purse: 0, paid: 0 };
// The working horses' teams of each cell and the horse target they are part of (husbandry.ts
// getWorkingHorseTargetsAtCell): the whole target works, so all 150 grown horses do.
const teams = { farm: 1000, mill: 0, herd: 0 };

function replaceFarmsAndTeams(): void {
  vi.mocked(getMarketBuyerFactor).mockImplementation(() => farms.buyerFactor);
  vi.mocked(openRuralTownBudget).mockImplementation(() => farms.purse);
  vi.mocked(peekRuralTownGoodsBudget).mockImplementation(() => farms.purse);
  vi.mocked(getRuralHouseholdWealth).mockImplementation(() => farms.purse);
  vi.mocked(recordRuralTownGoodsPaid).mockImplementation(() => undefined);
  vi.mocked(debitRuralHouseholdWealth).mockImplementation((_market, amount) => {
    const paid = Math.min(farms.purse, amount);
    farms.purse -= paid;
    farms.paid += paid;
    return paid;
  });
  vi.mocked(getWorkingHorseTargetsAtCell).mockImplementation(() => ({
    farm: teams.farm,
    mill: teams.mill,
    total: teams.farm + teams.mill + teams.herd
  }));
}

const MONTHLY_LOTS = (150 * 0.8) / 100 / 12;

function setup(stateTreasury: number): void {
  replaceFarmsAndTeams();
  clearHorseIronwareBudget();
  clearFarmToolsFloor();
  teams.farm = 1000;
  teams.mill = 0;
  teams.herd = 0;
  farms.purse = 0;
  farms.paid = 0;
  initEconomyContext({ worldContext, simulationContext: { extensions: {} } } as unknown as ExtensionAPI);
  worldContext.options = { year: 500 };
  worldContext.populationRate = 1000;
  Object.assign(worldContext, { grid: { cells: { temp: [10, 10] } } });
  worldContext.pack = {
    burgs: [{}, { i: 1, cell: 0, x: 0, y: 0, market: 1, state: 1, population: 0 }],
    states: [{ i: 0 }, { i: 1, treasury: stateTreasury }],
    cells: {
      pop: [0, 0],
      g: [0, 0],
      burg: [1, 0],
      i: [0, 1],
      p: [
        [0, 0],
        [1, 1]
      ],
      h: Uint8Array.from([55, 55]),
      r: Uint16Array.from([0, 0]),
      state: Uint16Array.from([1, 1]),
      routes: {}
    }
  } as unknown as PackedGraph;
  setGoods([
    { i: HORSESHOES_ID, name: "Horseshoes", tags: ["military"], value: 3, unit: "set", icon: "", color: "" },
    { i: TOOLS_ID, name: "Tools", tags: ["construction"], value: 14, unit: "set", icon: "", color: "" }
  ]);
  setGoodCellColumn(new Uint16Array([0, 0]));
  setMarketCellColumn(new Uint16Array([1, 1]));
  setCultivatedArea(new Float32Array([50, 50]));
  Goods.sync();
  setMarkets([
    {
      i: 1,
      centerBurgId: 1,
      color: "#111",
      goods: { [HORSESHOES_ID]: { stock: 10, price: 3 }, [TOOLS_ID]: { stock: 100, price: 14 } },
      marketTreasury: { balance: 0 }
    }
  ]);
  Markets.sync();
  const herds = getOrCreateFaunaStockTable()!;
  herds["0:Horses"] = { breeding: 100, old: 50 } as never;
}

const state = () => (worldContext.pack.states as { treasury: number }[])[1];

describe("ironwareBuyers horseshoes (docs/plan/arms-stockpile.md §9.10)", () => {
  beforeEach(() => {
    setup(1200);
    farms.purse = 100;
  });
  afterEach(() => clearEconomyContext());

  it("has the farm families buy their working horses' shoes from their wealth, not the state", () => {
    settleIronwareBuyers();
    const market = getMarkets()[0];
    expect(market.goods[HORSESHOES_ID].stock).toBeCloseTo(10 - MONTHLY_LOTS, 4);
    // The shoes at the customer price, and the farms' month of tools from the same purse.
    expect(farms.paid).toBeGreaterThanOrEqual(MONTHLY_LOTS * Markets.customerBuyPrice(3, 1, HORSESHOES_ID) - 0.01);
    expect(1200 - state().treasury).toBe(0);
    expect(state().treasury).toBe(1200);
  });

  it("asks the trade for the owners' shoes but leaves them out of the price demand (iron-supply.md §25.13)", () => {
    expect(getIronwareTradeDemandByMarket().get(1)?.get(HORSESHOES_ID)).toBeCloseTo(MONTHLY_LOTS, 4);
    expect(getIronwareTradeDemandByMarket({ horseGoods: false }).get(1)?.get(HORSESHOES_ID)).toBeUndefined();
  });

  it("buys no more than the farm families' wealth", () => {
    // 0.1 left buys 0.1 ÷ the customer price of the 0.1 lots the horses wear out.
    farms.purse = 0.1;
    settleIronwareBuyers();
    expect(farms.paid).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(getMarkets()[0].goods[HORSESHOES_ID].stock).toBeGreaterThan(10 - MONTHLY_LOTS);
  });

  it("shoes only the working horses, not the pastoral herd (decision H1)", () => {
    // The cell's target is 400 farm horses and 600 of herd: 40% of the 150 grown horses work.
    teams.farm = 400;
    teams.herd = 600;
    expect(getIronwareTradeDemandByMarket().get(1)?.get(HORSESHOES_ID)).toBeCloseTo((60 * 0.8) / 100 / 12, 6);
  });

  it("has the town buy its mill horses' shoes from its treasury", () => {
    teams.farm = 0;
    teams.mill = 1000;
    const town = worldContext.pack.burgs[1] as { treasury: number };
    town.treasury = 50;
    settleIronwareBuyers();
    expect(getMarkets()[0].goods[HORSESHOES_ID].stock).toBeCloseTo(10 - MONTHLY_LOTS, 4);
    expect(town.treasury).toBeCloseTo(50 - MONTHLY_LOTS * Markets.customerBuyPrice(3, 1, HORSESHOES_ID), 2);
  });

  it("makes the smiths' floor of shoes only what the owners buy (option Q, decision H2)", () => {
    farms.purse = 0.1;
    (worldContext.pack.burgs[1] as { population: number }).population = 2;
    const row = getGoodDemandCalibration("Horseshoes")!;
    const perPerson = getAnnualLotsPerTownPerson(row, getMarkets()[0]) ?? 0;
    const price = Markets.customerBuyPrice(3, 1, HORSESHOES_ID);
    expect((perPerson * 2000) / 12).toBeCloseTo(0.1 / price, 6);
    expect((perPerson * 2000) / 12).toBeLessThan(MONTHLY_LOTS);
  });

  it("makes the smiths' floor of shoes what the market's working horses wear out, whatever its town people", () => {
    // 2,000 town people stand for the 150 horses' 1.2 lots a year.
    (worldContext.pack.burgs[1] as { population: number }).population = 2;
    const row = getGoodDemandCalibration("Horseshoes")!;
    const perPerson = getAnnualLotsPerTownPerson(row, getMarkets()[0]) ?? 0;
    expect(perPerson * 2000).toBeCloseTo(MONTHLY_LOTS * 12, 6);
  });

  it("leaves the state's whole farm budget to its tools", () => {
    // 0.1 × 1,200 buys the farms' 0.008 sets a hectare (100 ha) at 14: 0.8 sets for 11.2, well within 120.
    AgTechInvestment.settleAnnual();
    expect(getStateAgriculturalProductivity()[1] ?? 0).toBeGreaterThan(0);
  });
});

describe("ironwareBuyers town tools", () => {
  beforeEach(() => {
    setup(0);
    // No working horses: the farm families' purse pays only for the tools.
    teams.farm = 0;
  });
  afterEach(() => clearEconomyContext());

  it("buys the town's month of tools from its treasury (docs/plan/iron-supply.md §18.3 option K)", () => {
    const town = worldContext.pack.burgs[1] as { population: number; treasury: number };
    town.population = 2;
    town.treasury = 1000;
    const requested = (laborPeople(2, 1000) * getTownToolsSetsPerPerson()) / 12;
    expect(requested).toBeGreaterThan(0);
    settleIronwareBuyers();
    const market = getMarkets()[0];
    expect(market.goods[TOOLS_ID].stock).toBeCloseTo(100 - requested, 2);
    expect(1000 - town.treasury).toBeCloseTo(market.marketTreasury!.balance, 2);
    expect(market.marketTreasury!.balance).toBeGreaterThan(0);
  });

  it("shares a short stock between the town and the farms by what each asks (iron-distribution.md §5 J-1.5)", () => {
    const town = worldContext.pack.burgs[1] as { population: number; treasury: number };
    town.population = 200;
    town.treasury = 1e6;
    setCultivatedArea(new Float32Array([600000, 600000]));
    const market = getMarkets()[0];
    market.goods[TOOLS_ID].stock = 10;
    farms.purse = 1e6;
    const townAsks = (laborPeople(200, 1000) * getTownToolsSetsPerPerson()) / 12;
    const farmAsks = (1200000 * getFarmToolSetsPerHectare()) / 12;
    expect(townAsks + farmAsks).toBeGreaterThan(10);

    settleIronwareBuyers();

    expect(market.goods[TOOLS_ID].stock).toBeCloseTo(0, 4);
    const [asked, bought] = market.farmToolsYear!;
    expect(asked).toBeCloseTo(farmAsks, 4);
    expect(bought).toBeCloseTo((10 * farmAsks) / (townAsks + farmAsks), 3);
    // The farm families pay from their town budget (§5 J-1.7 option B1).
    expect(farms.paid).toBeCloseTo(bought * 14, 1); // The town's own share moves its town tool stock (§5 J-1.10 option F-town).
    const [townAsked, townBought] = market.townToolsYear!;
    expect(townAsked).toBeCloseTo(townAsks, 4);
    expect(townBought).toBeCloseTo((10 * townAsks) / (townAsks + farmAsks), 3);
  });

  it("opens with a year of the town's and farms' tools, the share its state's treasury pays (iron-distribution.md §5 J-1.11)", () => {
    (worldContext.pack.burgs[1] as { population: number }).population = 2;
    const townAsks = (laborPeople(2, 1000) * getTownToolsSetsPerPerson()) / 12;
    const farmAsks = (100 * getFarmToolSetsPerHectare()) / 12;
    const asked = 12 * (townAsks + farmAsks);
    const cost = asked * 14;
    // A treasury that pays the whole within the default share (0.5) gets the whole year.
    state().treasury = 4 * cost;
    getMarkets()[0].goods[TOOLS_ID].stock = 0;
    const plan = seedStartToolsStock()!;
    expect(plan.asked.get(1)).toBeCloseTo(asked, 6);
    expect(getMarkets()[0].goods[TOOLS_ID].stock).toBeCloseTo(asked, 3);
    // A treasury worth the whole cost pays half of it.
    state().treasury = cost;
    expect(planStartToolsStock()!.seeded.get(1)).toBeCloseTo(asked / 2, 6);
  });

  it("has the smiths make the farms' tools as well as the town's (iron-distribution.md §5 J-1.6 step 1)", () => {
    const town = worldContext.pack.burgs[1] as { population: number; treasury: number };
    town.population = 200;
    setCultivatedArea(new Float32Array([600000, 600000]));
    const market = getMarkets()[0];
    farms.purse = 1e6;
    const people = laborPeople(200, 1000);
    const farmSetsYear = 1200000 * getFarmToolSetsPerHectare();
    const row = getGoodDemandCalibration("Tools")!;

    // The floor a town person stands for holds the farms' year of tools besides the town's own.
    expect(getAnnualLotsPerTownPerson(row, market)).toBeCloseTo(getTownToolsSetsPerPerson() + farmSetsYear / people, 6);
    // The town still buys only its own.
    expect(getTownIronwareMonthlyLots("Tools", market, people).town).toBeCloseTo(
      (people * getTownToolsSetsPerPerson()) / 12,
      6
    );
  });

  it("asks the share of the iron goods its state's iron tools stage gives (iron-distribution.md §5 J-1 option D1)", () => {
    onTestFinished(() => {
      resetTechnologyProgress();
      clearIronToolsDemandShares();
    });
    const town = worldContext.pack.burgs[1] as { population: number; state: number };
    town.population = 200;
    setCultivatedArea(new Float32Array([600000, 600000]));
    const market = getMarkets()[0];
    farms.purse = 1e6;
    const people = laborPeople(200, 1000);
    const farmSetsYear = 1200000 * getFarmToolSetsPerHectare();
    const row = getGoodDemandCalibration("Tools")!;
    const setStage = (stage: TechnologyStage) => {
      setTechnologyProgressForTests([
        { technologyId: IRON_TOOLS_TECHNOLOGY_ID, scope: "state", ownerId: 1, stage, diffusion: 0 }
      ]);
      clearIronToolsDemandShares();
      clearFarmToolsFloor();
      clearHorseIronwareBudget();
    };

    // Known: a tenth of the town's and the farms' tools, the smiths' floor with them.
    setStage("known");
    expect(getTownIronwareMonthlyLots("Tools", market, people).town).toBeCloseTo(
      (people * getTownToolsSetsPerPerson() * 0.1) / 12,
      6
    );
    expect(getAnnualLotsPerTownPerson(row, market)).toBeCloseTo(
      (getTownToolsSetsPerPerson() + farmSetsYear / people) * 0.1,
      6
    );

    // Locked: no iron goods at all, the horseshoes the state could pay for included.
    state().treasury = 1200;
    setStage("locked");
    expect(getAnnualLotsPerTownPerson(row, market)).toBe(0);
    expect(getIronwareTradeDemandByMarket().get(1)).toBeUndefined();

    // Land of no state follows the map's period, which asks all.
    town.state = 0;
    clearIronToolsDemandShares();
    clearFarmToolsFloor();
    expect(getTownIronwareMonthlyLots("Tools", market, people).town).toBeCloseTo(
      (people * getTownToolsSetsPerPerson()) / 12,
      6
    );
  });
});

describe("ironwareBuyers town nails", () => {
  const NAILS_ID = 3;
  beforeEach(() => {
    setup(0);
    // No working horses: the farm families' purse pays only for the nails.
    teams.farm = 0;
    setGoods([...getGoods(), { i: NAILS_ID, name: "Nails", tags: [], value: 3, unit: "keg", icon: "", color: "" }]);
    Goods.sync();
    getMarkets()[0].goods[NAILS_ID] = { stock: 3, price: 3 };
    const town = worldContext.pack.burgs[1] as { population: number; treasury: number };
    town.population = 400;
    town.treasury = 1000;
    // A sloop's next draw takes 2.75 nails: the window of 2.5 points is all one draw.
    ShipyardPriceDemand.update(
      [],
      [
        {
          burgId: 1,
          stateId: 1,
          marketId: 1,
          workPoints: 2.5,
          workPointsPerYear: 30,
          materials: { Wood: 3, Nails: 2.75, Sails: 0.25, Ropes: 0.425, Tar: 0.25 }
        }
      ]
    );
  });
  afterEach(() => {
    ShipyardPriceDemand.clear();
    setShipyardNailsFirstEnabled(true);
    clearEconomyContext();
  });

  const townMonth = () =>
    (laborPeople(400, 1000) * getAnnualLotsPerTownPerson(getGoodDemandCalibration("Nails")!, getMarkets()[0])!) / 12;

  it("leaves the yards' next draw in the market before the town buys (shipyard-nails-supply.md §12)", () => {
    expect(townMonth()).toBeGreaterThan(0.25);
    settleIronwareBuyers();
    expect(getMarkets()[0].goods[NAILS_ID].stock).toBeCloseTo(2.75, 4);
  });

  it("lets the town buy first with fmg-shipyard-nails-first off", () => {
    setShipyardNailsFirstEnabled(false);
    settleIronwareBuyers();
    expect(getMarkets()[0].goods[NAILS_ID].stock).toBeCloseTo(Math.max(0, 3 - townMonth()), 4);
  });

  it("has the farm families buy their own nails, over the whole people (iron-supply.md §23)", () => {
    setShipyardNailsFirstEnabled(false);
    getMarkets()[0].goods[NAILS_ID].stock = 100;
    Object.assign(farms, { buyerFactor: 4, purse: 1000, paid: 0 });
    const town = (laborPeople(400, 1000) * getGoodDemandCalibration("Nails")!.annualLotsPerPerson!) / 12;
    settleIronwareBuyers();
    Object.assign(farms, { buyerFactor: 1, purse: 0 });

    // The town buys its own people's nails, the farms three times as many (three farm people a town person).
    expect(getMarkets()[0].goods[NAILS_ID].stock).toBeCloseTo(100 - 4 * town, 3);
    expect(farms.paid).toBeCloseTo(3 * town * 3, 1);
  });

  it("asks the trade for the month the town and farms buy, whatever the stock (iron-supply.md §25.4 option N5)", () => {
    Object.assign(farms, { buyerFactor: 4 });
    getMarkets()[0].goods[NAILS_ID].stock = 0;
    const town = (laborPeople(400, 1000) * getGoodDemandCalibration("Nails")!.annualLotsPerPerson!) / 12;
    const demand = getIronwareTradeDemandByMarket().get(1);
    Object.assign(farms, { buyerFactor: 1 });

    expect(demand?.get(NAILS_ID)).toBeCloseTo(4 * town, 6);
    // An empty state treasury buys no shoes, so the market asks for none.
    expect(demand?.get(HORSESHOES_ID)).toBeUndefined();
  });

  it("prices an empty market's nails up from what its town buys (iron-supply.md §25.10 option P1)", () => {
    // Made goods are priced by the second pass: give the nails a recipe of tools' iron.
    Object.assign(getGoods().find(good => good.i === NAILS_ID)!, { recipes: [{ [TOOLS_ID]: 0.01 }] });
    Goods.sync();
    const priceAfterPass = (population: number) => {
      (worldContext.pack.burgs[1] as { population: number }).population = population;
      const row = getMarkets()[0].goods[NAILS_ID];
      Object.assign(row, { stock: 0, price: 3 });
      // The first pass opens the count of what is bought and takes the month as served; none is bought before the second.
      Markets.initializeMarketPrices();
      Markets.initializeMarketPrices();
      return row.price;
    };
    expect(priceAfterPass(4000)).toBeGreaterThan(priceAfterPass(0));
  });
});

describe("Charcoal price demand (docs/plan/arms-stockpile.md §9.13 H11)", () => {
  const WOOD_ID = 4;
  const CHARCOAL_ID = 5;
  beforeEach(() => {
    setup(0);
    teams.farm = 0;
    setGoods([
      ...getGoods(),
      { i: WOOD_ID, name: "Wood", tags: [], value: 1, unit: "pile", icon: "", color: "" },
      {
        i: CHARCOAL_ID,
        name: "Charcoal",
        tags: [],
        value: 0.05,
        unit: "sack",
        icon: "",
        color: "",
        recipes: [{ [WOOD_ID]: 0.0385 }]
      }
    ]);
    // The smiths' tools burn a sack a set, so the towns' Charcoal floor follows their tools floor.
    Object.assign(getGoods().find(good => good.i === TOOLS_ID)!, { recipes: [{ [CHARCOAL_ID]: 1 }] });
    Goods.sync();
    Object.assign(getMarkets()[0].goods, {
      [WOOD_ID]: { stock: 1000, price: 1 },
      [CHARCOAL_ID]: { stock: 20, price: 0.05 }
    });
  });
  afterEach(() => clearEconomyContext());

  it("prices Charcoal from the sacks the towns' smiths burn, not the per-head factor alone", () => {
    (worldContext.pack.burgs[1] as { population: number }).population = 20000;
    const monthlyFloor =
      (laborPeople(20000, 1000) * getAnnualLotsPerTownPerson(getGoodDemandCalibration("Charcoal")!, getMarkets()[0])!) /
      12;
    // The smiths burn more than the stock in a month: the price rises above the value, not to the Wood it is burned
    // from (without the floor it fell to 0.048).
    expect(monthlyFloor).toBeGreaterThan(20);
    Markets.initializeMarketPrices();
    expect(getMarkets()[0].goods[CHARCOAL_ID].price).toBeGreaterThan(0.05);
  });

  it("prices Tools from at least the towns' Tools floor, the farms' tools in it (§9.13 H40)", () => {
    (worldContext.pack.burgs[1] as { population: number }).population = 20000;
    const priceAfterPass = () => {
      const row = getMarkets()[0].goods[TOOLS_ID];
      Object.assign(row, { stock: 3000, price: 14 });
      Markets.initializeMarketPrices();
      return row.price;
    };
    const townOnly = priceAfterPass();
    // The farms wear out two sets a year a town person besides: the floor, not the towns' own purchases, prices them.
    setFarmToolsFloorProvider(() => 2);
    onTestFinished(() => setFarmToolsFloorProvider(undefined));
    expect(priceAfterPass()).toBeGreaterThan(townOnly);
  });
});

describe("ironwareBuyers harness", () => {
  const HARNESSES_ID = 3;
  /** 150 grown horses wear a set each over 10 years: 15 sets, 0.15 lots a year (docs/plan/arms-stockpile.md §4.3). */
  const MONTHLY_HARNESS_LOTS = 150 / 10 / 100 / 12;
  const addHarnesses = () => {
    setGoods([
      ...getGoods(),
      { i: HARNESSES_ID, name: "Harnesses", tags: ["military"], value: 10, unit: "lot", icon: "", color: "" }
    ]);
    Goods.sync();
    getMarkets()[0].goods[HARNESSES_ID] = { stock: 10, price: 10 };
    Markets.sync();
  };
  afterEach(() => clearEconomyContext());

  it("has the farm families buy the working horses' harness after their shoes", () => {
    setup(1200);
    farms.purse = 100;
    addHarnesses();
    settleIronwareBuyers();
    const market = getMarkets()[0];
    expect(market.goods[HORSESHOES_ID].stock).toBeCloseTo(10 - MONTHLY_LOTS, 4);
    expect(market.goods[HARNESSES_ID].stock).toBeCloseTo(10 - MONTHLY_HARNESS_LOTS, 4);
    expect(state().treasury).toBe(1200);
  });

  it("leaves the harness unbought when the month's purse goes on the shoes", () => {
    // 0.1 left: less than the 0.3 the month's shoes cost.
    setup(1200);
    farms.purse = 0.1;
    addHarnesses();
    settleIronwareBuyers();
    expect(getMarkets()[0].goods[HARNESSES_ID].stock).toBe(10);
  });
});
