import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  initEconomyContext,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { getMarketSettings, setMarketSettings } from "@/simulation/marketSettings";
import { creditHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import {
  drawStateRuralHouseholdWealth,
  drawStateUrbanHouseholdWealth,
  holdRuralTownBudget,
  moveFarmHoldings,
  openRuralTownBudget,
  payOutMarketSurplus,
  RURAL_TOWN_SPEND_DUES_SHARE,
  recordRuralTownGoodsPaid,
  resetRuralHouseholdWealthCycleTracking,
  spendRuralHouseholdsInTowns,
  stateHasBurgs,
  stateOwnsRuralLand
} from "./householdWealth";
import type { Market } from "./marketTypes";
import { creditRuralHouseholdWealth, debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";

describe("householdWealth (docs/plan/economy-coupling-audit.md L2 Phase 2/3)", () => {
  beforeEach(() => {
    const api = { worldContext } as unknown as ExtensionAPI;
    initEconomyContext(api);
    worldContext.pack = {
      states: [{ i: 0 } as unknown as State, { i: 1 } as unknown as State, { i: 2 } as unknown as State],
      burgs: [{ i: 0 } as unknown as Burg],
      cells: { i: [], h: [], pop: [], state: [] }
    } as unknown as PackedGraph;
  });

  afterEach(() => {
    clearEconomyContext();
  });

  describe("urban leg (Burg wallets)", () => {
    it("reports no wallet infrastructure for a state with no Burgs", () => {
      expect(stateHasBurgs(1)).toBe(false);
      expect(drawStateUrbanHouseholdWealth(1, 100)).toBe(0);
    });

    it("draws proportionally across every Burg wallet the state owns, never past what exists", () => {
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, state: 1, population: 0 } as unknown as Burg,
        { i: 2, state: 1, population: 0 } as unknown as Burg,
        { i: 3, state: 2, population: 0 } as unknown as Burg
      ];
      creditHouseholdWealth(1, 30);
      creditHouseholdWealth(2, 10);
      creditHouseholdWealth(3, 1000); // a different state's Burg — must stay untouched.

      expect(stateHasBurgs(1)).toBe(true);
      const collected = drawStateUrbanHouseholdWealth(1, 20);
      expect(collected).toBeCloseTo(20, 6);
      // 30/(30+10) and 10/40 pro-rata shares of the 20 collected.
      expect(getHouseholdWealth(1)).toBeCloseTo(15, 6);
      expect(getHouseholdWealth(2)).toBeCloseTo(5, 6);
      expect(getHouseholdWealth(3)).toBeCloseTo(1000, 6);

      // Demanding more than the two wallets hold together collects only what exists.
      const overdrawn = drawStateUrbanHouseholdWealth(1, 10_000);
      expect(overdrawn).toBeCloseTo(20, 6);
      expect(getHouseholdWealth(1)).toBe(0);
      expect(getHouseholdWealth(2)).toBe(0);
    });
  });

  describe("rural leg (per-Market wallets, apportioned by cells.state)", () => {
    function setUpSplitMarket(): Market {
      // Market 1's catchment: cells 1,2 (state 1, pop 10+5=15) and cell 3 (state 2, pop 5) — a
      // catchment straddling a border, out of 20 total rural population.
      worldContext.pack.cells = {
        i: [1, 2, 3],
        h: [0, 25, 25, 25],
        pop: [0, 10, 5, 5],
        state: [0, 1, 1, 2]
      } as unknown as PackedGraph["cells"];
      setMarketCellColumn(Uint16Array.from([0, 1, 1, 1]));
      const market = { i: 1, centerBurgId: 0, color: "#fff", goods: {} } as Market;
      setMarkets([market]);
      return market;
    }

    it("pays farm families' town spending mostly to town households, the dues share to the treasury", () => {
      const market = setUpSplitMarket();
      market.foodLedger = {
        ruralFoodStressQuarters: 0,
        urbanFoodStressQuarters: 0,
        ruralHouseholdWealth: 1000
      } as never;
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, market: 1, population: 3, treasury: 0 } as unknown as Burg,
        { i: 2, market: 1, population: 1, treasury: 0 } as unknown as Burg
      ];

      // Town wallets seed lazily from population, so compare what they gained.
      const before = [getHouseholdWealth(1), getHouseholdWealth(2)];
      const spent = spendRuralHouseholdsInTowns();
      const [, big, small] = worldContext.pack.burgs;

      // First month: the need is fixed from the purse-share amount; a purse that many times its
      // reserve months of need spends purse / reserve months (docs/plan/rural-town-spending.md §4.3).
      expect(spent).toBeCloseTo(1000 / getMarketSettings().ruralPurseMonths, 1);
      expect(big.treasury).toBeCloseTo(spent * 0.75 * RURAL_TOWN_SPEND_DUES_SHARE, 1);
      expect(getHouseholdWealth(1) - before[0]).toBeCloseTo(spent * 0.75 * (1 - RURAL_TOWN_SPEND_DUES_SHARE), 1);
      expect(small.treasury! + getHouseholdWealth(2) - before[1]).toBeCloseTo(spent * 0.25, 1);
    });

    it("asks the same of every market's farms where the need is set in the staple, whatever they hold", () => {
      const market = setUpSplitMarket();
      const need = (purse: number) => {
        market.foodLedger = { ruralHouseholdWealth: purse } as never;
        const budget = openRuralTownBudget(market) / (1 - getMarketSettings().ruralTownPaymentShare);
        // Between 1.3 and 3 months of need they spend need x (purse / reserve)^e; undo the purse to read the need.
        const { ruralPurseMonths, ruralSpendElasticityBelow: e } = getMarketSettings();
        return (budget / (purse / ruralPurseMonths) ** e) ** (1 / (1 - e));
      };
      setMarketSettings({ ...getMarketSettings(), ruralTownNeedStapleKg: 100 });
      const [thin, thicker] = [need(0.6), need(1)];
      setMarketSettings({ ...getMarketSettings(), ruralTownNeedStapleKg: 0 });
      expect(thin).toBeGreaterThan(0);
      expect(thicker / thin).toBeCloseTo(1, 1);
    });

    it("gives the towns their farm customers back after a purse spent to nothing at the start", () => {
      const market = setUpSplitMarket();
      market.foodLedger = { ruralHouseholdWealth: 0 } as never;
      expect(openRuralTownBudget(market)).toBe(0);
      delete market.foodLedger!.ruralTownBudget;
      creditRuralHouseholdWealth(market, 1000, "test");
      expect(openRuralTownBudget(market)).toBeGreaterThan(0);
    });

    it("keeps the towns' share of the farm budget when goods from stock would take all of it", () => {
      const market = setUpSplitMarket();
      market.foodLedger = {
        ruralFoodStressQuarters: 0,
        urbanFoodStressQuarters: 0,
        ruralHouseholdWealth: 1000
      } as never;
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, market: 1, population: 1, treasury: 0 } as unknown as Burg
      ];
      const share = getMarketSettings().ruralTownPaymentShare;
      const goods = openRuralTownBudget(market);
      const budget = market.foodLedger!.ruralTownBudget!;
      expect(goods).toBeCloseTo(budget * (1 - share), 6);
      // The goods take every coin they may (docs/plan/rural-town-payment-share.md).
      recordRuralTownGoodsPaid(market, debitRuralHouseholdWealth(market, goods));
      expect(openRuralTownBudget(market)).toBeCloseTo(0, 1);
      expect(spendRuralHouseholdsInTowns()).toBeCloseTo(budget * share, 1);
    });

    it("keeps the month's money for the farms' iron from the footwear and the drinks", () => {
      const market = setUpSplitMarket();
      market.foodLedger = { ruralHouseholdWealth: 1000 } as never;
      holdRuralTownBudget(market, 2);
      const goods = openRuralTownBudget(market);
      expect(openRuralTownBudget(market, true)).toBeCloseTo(goods + 2, 6);
      // The footwear takes all it may; what was held still pays for the tools (docs/analytics/farm-ironware-20270101.md).
      recordRuralTownGoodsPaid(market, goods);
      expect(openRuralTownBudget(market)).toBeCloseTo(0, 6);
      expect(openRuralTownBudget(market, true)).toBeCloseTo(2, 6);
      spendRuralHouseholdsInTowns();
      holdRuralTownBudget(market, 0);
      expect(market.foodLedger?.ruralTownIronwareHeld).toBe(0);
    });

    it("keeps the cash owed for salt bought on credit out of the market surplus payout", () => {
      const market = setUpSplitMarket();
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, { i: 1, market: 1, population: 1 } as unknown as Burg];
      const payout = (saltPayables?: Record<string, number>) => {
        market.marketTreasury = { balance: 1e6, ...(saltPayables ? { claims: { salt: saltPayables } } : {}) };
        payOutMarketSurplus(() => false);
        return 1e6 - market.marketTreasury.balance;
      };
      const free = payout();
      expect(free).toBeGreaterThan(0);
      // Owing nearly the whole balance to the saltworks leaves almost nothing to pay out.
      expect(payout({ 7: 1e6 - 1 })).toBeLessThan(1);
    });

    it("keeps the cash owed for consigned craft payables out of the market surplus payout", () => {
      const market = setUpSplitMarket();
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, { i: 1, market: 1, population: 1 } as unknown as Burg];
      const payout = (craftPayables?: Record<number, Record<number, [number, number]>>) => {
        market.marketTreasury = {
          balance: 1e6,
          ...(craftPayables ? { claims: { craft: craftPayables } } : {})
        };
        payOutMarketSurplus(() => false);
        return 1e6 - market.marketTreasury.balance;
      };
      const free = payout();
      expect(free).toBeGreaterThan(0);
      expect(payout({ 1: { 2: [50, 1e6 - 1] } })).toBeLessThan(1);
    });

    it("pays the surplus wages in the towns and the countryside by population, weighted by the setting", () => {
      const market = setUpSplitMarket();
      market.foodLedger = { ruralFoodStressQuarters: 0, urbanFoodStressQuarters: 0, ruralHouseholdWealth: 0 } as never;
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, { i: 1, market: 1, population: 1 } as unknown as Burg];
      const pay = (weight: number) => {
        setMarketSettings({ surplusRuralWeight: weight });
        market.marketTreasury = { balance: 1e6 };
        market.foodLedger!.ruralHouseholdWealth = 0;
        const town = getHouseholdWealth(1);
        payOutMarketSurplus(() => false);
        return {
          paid: 1e6 - market.marketTreasury.balance,
          rural: getRuralHouseholdWealth(market),
          town: getHouseholdWealth(1) - town
        };
      };
      try {
        // 20 rural population points against a town of 1.
        const both = pay(1);
        expect(both.paid).toBeGreaterThan(0);
        expect(both.rural).toBeCloseTo((both.paid * 20) / 21, 1);
        expect(both.rural + both.town).toBeCloseTo(both.paid, 1);
        const towns = pay(0);
        expect(towns.rural).toBe(0);
        expect(towns.town).toBeCloseTo(towns.paid, 1);
      } finally {
        setMarketSettings({ surplusRuralWeight: 1 });
      }
    });

    it("moves farm families' cash with their farms when market territories are redrawn", () => {
      setUpSplitMarket();
      const ledger = (purse: number | undefined) =>
        ({ ruralFoodStressQuarters: 0, urbanFoodStressQuarters: 0, ruralHouseholdWealth: purse }) as never;
      const [a, b, c] = [1, 2, 3].map(i => ({ i, centerBurgId: 0, color: "#fff", goods: {} }) as Market);
      a.foodLedger = ledger(2000); // cells 1–3, 20 points: 100 a head
      c.foodLedger = ledger(9000); // the richest purse, untouched by the redraw
      setMarkets([a, b, c]);
      const previous = Uint16Array.from([0, 1, 1, 1]);
      const next = Uint16Array.from([0, 1, 2, 2]); // the new market 2 takes cells 2 and 3 (10 points)
      setMarketCellColumn(next);

      moveFarmHoldings(previous, next); // market 2 has no Food Ledger yet: one is opened for the cash

      expect(getRuralHouseholdWealth(b)).toBeCloseTo(1000, 6);
      expect(getRuralHouseholdWealth(a)).toBeCloseTo(1000, 6);
      expect(getRuralHouseholdWealth(c)).toBe(9000);
    });

    it("splits a dissolved market's farm cash, flax and wool by the people each market takes", () => {
      setUpSplitMarket();
      const [a, b, c] = [1, 2, 3].map(i => ({ i, centerBurgId: 0, color: "#fff", goods: {} }) as Market);
      a.foodLedger = { ruralFoodStressQuarters: 0, urbanFoodStressQuarters: 0, ruralHouseholdWealth: 2000 } as never;
      a.gardenFlaxStock = 40;
      a.homeWoolStock = 20;
      setMarkets([a, b, c]);
      // Market 1 is dissolved: cell 1 (10 points) goes to market 2, cells 2 and 3 (10 points) to market 3.
      const next = Uint16Array.from([0, 2, 3, 3]);
      setMarketCellColumn(next);

      moveFarmHoldings(Uint16Array.from([0, 1, 1, 1]), next);

      expect([a, b, c].map(m => m.foodLedger?.ruralHouseholdWealth ?? 0)).toEqual([0, 1000, 1000]);
      expect([a, b, c].map(m => m.gardenFlaxStock ?? 0)).toEqual([0, 20, 20]);
      expect([a, b, c].map(m => m.homeWoolStock ?? 0)).toEqual([0, 10, 10]);
    });

    it("never moves more farm cash than the dissolved market held when shares round up", () => {
      setUpSplitMarket();
      const [a, b, c] = [1, 2, 3].map(i => ({ i, centerBurgId: 0, color: "#fff", goods: {} }) as Market);
      a.foodLedger = { ruralFoodStressQuarters: 0, urbanFoodStressQuarters: 0, ruralHouseholdWealth: 0.01 } as never;
      a.gardenFlaxStock = 0.0001;
      setMarkets([a, b, c]);
      const next = Uint16Array.from([0, 2, 3, 3]); // half the people each: both halves round up
      setMarketCellColumn(next);

      moveFarmHoldings(Uint16Array.from([0, 1, 1, 1]), next);

      const purses = [a, b, c].map(m => m.foodLedger?.ruralHouseholdWealth ?? 0);
      expect(purses[0]).toBe(0);
      expect(purses[1] + purses[2]).toBeCloseTo(0.01, 10);
      expect(a.gardenFlaxStock).toBe(0);
      expect((b.gardenFlaxStock ?? 0) + (c.gardenFlaxStock ?? 0)).toBeCloseTo(0.0001, 10);
    });

    it("reports no rural land for a state that owns none", () => {
      expect(stateOwnsRuralLand(1)).toBe(false);
      expect(drawStateRuralHouseholdWealth(1, 100)).toBe(0);
    });

    it("gives every market of a new map its families' purses, and a market founded later only a share of them", () => {
      setUpSplitMarket();
      const ledger = () => ({ ruralFoodStressQuarters: 0, urbanFoodStressQuarters: 0 }) as never;
      const markets = [1, 2, 3].map(i => ({ i, centerBurgId: 0, color: "#fff", goods: {} }) as Market);
      setMarketCellColumn(Uint16Array.from([0, 1, 2, 2]));
      setMarkets(markets.slice(0, 2));
      for (const market of markets) market.foodLedger = ledger();

      const first = getRuralHouseholdWealth(markets[0]);
      expect(first).toBeGreaterThan(0);
      expect(getRuralHouseholdWealth(markets[1])).toBeCloseTo(first, 2); // 10 points of country people each.

      setMarketCellColumn(Uint16Array.from([0, 1, 2, 3]));
      setMarkets(markets);
      expect(getRuralHouseholdWealth(markets[2])).toBeGreaterThan(0);
      const held = markets.reduce((sum, market) => sum + getRuralHouseholdWealth(market), 0);
      expect(held).toBeCloseTo(2 * first, 1);
    });

    it("seeds, credits, and debits a Market's rural wallet directly", () => {
      const market = setUpSplitMarket();
      expect(getRuralHouseholdWealth(market)).toBe(0); // no foodLedger yet.

      // ruralHouseholdWealth: 0 (rather than leaving it undefined) opts out of the lazy
      // population-based seed, so this test's numbers are the credit/debit math alone.
      market.foodLedger = {
        ruralFoodStressQuarters: 0,
        urbanFoodStressQuarters: 0,
        ruralHouseholdWealth: 0
      } as never;
      creditRuralHouseholdWealth(market, 50);
      expect(getRuralHouseholdWealth(market)).toBeCloseTo(50, 6);

      const debited = debitRuralHouseholdWealth(market, 20);
      expect(debited).toBeCloseTo(20, 6);
      expect(getRuralHouseholdWealth(market)).toBeCloseTo(30, 6);
    });

    it("splits one Market's rural wallet across the two states whose cells feed it, pro-rata by population", () => {
      const market = setUpSplitMarket();
      // ruralHouseholdWealth: 0 (rather than leaving it undefined) opts out of the lazy
      // population-based seed, so this test's numbers are the credit/debit math alone.
      market.foodLedger = {
        ruralFoodStressQuarters: 0,
        urbanFoodStressQuarters: 0,
        ruralHouseholdWealth: 0
      } as never;
      creditRuralHouseholdWealth(market, 100);

      expect(stateOwnsRuralLand(1)).toBe(true);
      expect(stateOwnsRuralLand(2)).toBe(true);
      expect(stateOwnsRuralLand(0)).toBe(false); // cell 0 (index padding) belongs to neither.

      // State 1 owns 15/20 = 75% of the rural population under this Market.
      const collected1 = drawStateRuralHouseholdWealth(1, 1000);
      expect(collected1).toBeCloseTo(75, 6);
      expect(getRuralHouseholdWealth(market)).toBeCloseTo(25, 6);

      // State 2's own 25% share is untouched by State 1's draw above.
      const collected2 = drawStateRuralHouseholdWealth(2, 1000);
      expect(collected2).toBeCloseTo(25, 6);
      expect(getRuralHouseholdWealth(market)).toBeCloseTo(0, 6);
    });

    it("does not let stale cross-state bookkeeping leak into the next settlement cycle", () => {
      const market = setUpSplitMarket();
      market.foodLedger = {
        ruralFoodStressQuarters: 0,
        urbanFoodStressQuarters: 0,
        ruralHouseholdWealth: 0
      } as never;
      creditRuralHouseholdWealth(market, 100);
      resetRuralHouseholdWealthCycleTracking(); // taxes-generator.ts calls this once per cycle.

      expect(drawStateRuralHouseholdWealth(1, 1000)).toBeCloseTo(75, 6);

      // A new month's farmgate payment replenishes the wallet before the next cycle's poll tax.
      creditRuralHouseholdWealth(market, 100);
      resetRuralHouseholdWealthCycleTracking();

      // Without the reset, State 1's now-stale "already collected 75" would still be added to
      // this cycle's baseline, inflating both states' entitlement past what the wallet holds.
      expect(drawStateRuralHouseholdWealth(1, 1000)).toBeCloseTo(93.75, 6); // 75% of (25 + 100)
      expect(drawStateRuralHouseholdWealth(2, 1000)).toBeCloseTo(31.25, 6); // 25% of (25 + 100)
    });
  });
});
