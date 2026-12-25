import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearEconomyContext,
  initEconomyContext,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import type { NobleHolding } from "@/extensions/nobility/holdings/types";
import { setMarketSettings } from "@/simulation/marketSettings";
import { accrueHarvestTithe, creditLandTaxSale, creditTitheGrainSale, settleLordsDues } from "./lordsDues";
import type { FoodLedger, Market } from "./marketTypes";
import { repayRuralGrainPayable } from "./payables";
import { getLordPurses } from "./rightsOwnership";
import { creditRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";

const ledger: NobleHolding[] = [];
vi.mock("@/extensions/nobility/nobilityContext", () => ({
  getHoldingsLedger: () => ledger,
  getHoldingGovernance: () => undefined
}));
vi.mock("@/extensions/nobility/holdings/ledgerRefresh", () => ({ ensureHoldingsLedger: () => undefined }));

const holding = (id: number, holderKind: NobleHolding["holderKind"], shares: [number, number][]) =>
  ({
    id,
    stateId: 1,
    holderKind,
    cellIds: [],
    shares: shares.map(([cellId, basisPoints]) => ({ cellId, basisPoints }))
  }) as unknown as NobleHolding;

describe("lords' dues (docs/plan/lords-share.md §2.2)", () => {
  /** Market 1 over cells 1 and 2 (equal rural population) of state 1, its rural purse holding 1,000. */
  function setUp(state: Partial<State>): { market: Market; state: State } {
    const theState = { i: 1, capital: 0, treasury: 0, name: "S", ...state } as State;
    worldContext.pack = {
      states: [{ i: 0 } as State, theState],
      burgs: [{ i: 0 }],
      cells: { i: [0, 1, 2], h: [0, 30, 30], pop: [0, 10, 10], state: [0, 1, 1], province: [0, 1, 1] },
      provinces: [{ i: 0 }, { i: 1, state: 1, name: "P" }],
      characters: []
    } as unknown as PackedGraph;
    initEconomyContext({ worldContext, simulationContext: { extensions: {} } } as unknown as ExtensionAPI);
    setMarketCellColumn(Uint16Array.from([0, 1, 1]));
    const market = {
      i: 1,
      centerBurgId: 0,
      goods: {},
      foodLedger: { ruralHouseholdWealth: 1000 } as FoodLedger
    } as Market;
    setMarkets([market]);
    return { market, state: theState };
  }

  afterEach(() => {
    ledger.length = 0;
    setMarketSettings({ lordsRentIncomeShare: 0.16, harvestTithe: "on", harvestTithePayment: "kind" });
    clearEconomyContext();
  });

  it("pays the tithe in cash to the market's parish and the rent to the holdings by their shares of each cell", () => {
    setMarketSettings({ harvestTithePayment: "cash" });
    ledger.push(
      holding(1, "crown", [
        [1, 2000],
        [2, 2000]
      ]),
      holding(2, "abbey", [[1, 1500]]),
      holding(3, "baron", [
        [1, 6500],
        [2, 8000]
      ])
    );
    const { market, state } = setUp({ form: "Monarchy" });
    state.departmentBalances = { ecclesiastica: 0 } as State["departmentBalances"];
    creditRuralHouseholdWealth(market, 500);
    accrueHarvestTithe(market, 2000);
    const result = settleLordsDues();
    expect(result).toEqual({ rent: 80, tithe: 200, rentDue: 80, titheDue: 200, landTax: 0, landTaxDue: 0 });
    expect(getRuralHouseholdWealth(market)).toBe(1500 - 280);
    expect(getLordPurses()["parish:1"]).toBe(200);
    expect(state.departmentBalances!.ecclesiastica).toBe(0);
    // Cell 1: 40 = crown 8, abbey 6, baron 26. Cell 2: 40 = crown 8, baron 32.
    expect(getLordPurses()["holding:2"]).toBe(6);
    expect(getLordPurses()["holding:3"]).toBe(58);
    expect(state.treasury).toBe(16);
    expect(market.foodLedger!.lordsDuesAccrual).toBeUndefined();
  });

  it("pays the province lord where the state keeps no holding ledger, and nothing with both settings off", () => {
    const { market } = setUp({ form: "Monarchy" });
    creditRuralHouseholdWealth(market, 100);
    settleLordsDues();
    expect(getLordPurses()["province:1"]).toBe(16);

    setMarketSettings({ lordsRentIncomeShare: 0, harvestTithe: "off" });
    creditRuralHouseholdWealth(market, 100);
    accrueHarvestTithe(market, 100);
    expect(market.foodLedger!.lordsDuesAccrual).toBeUndefined();
    expect(settleLordsDues()).toMatchObject({ rent: 0, tithe: 0 });
  });

  it("in kind, leaves the families' purse to the rent and gives the parish its part of the grain's price", () => {
    const { market } = setUp({ form: "Monarchy" });
    accrueHarvestTithe(market, 2000);
    expect(market.foodLedger!.lordsDuesAccrual).toBeUndefined();
    creditTitheGrainSale(market, 200, 150);
    expect(settleLordsDues()).toEqual({ rent: 0, tithe: 150, rentDue: 0, titheDue: 200, landTax: 0, landTaxDue: 0 });
    expect(getLordPurses()["parish:1"]).toBe(150);
    expect(getRuralHouseholdWealth(market)).toBe(1000);
  });

  it("repays the market's grain credit to the parish and the families by their shares of it", () => {
    const { market } = setUp({ form: "Monarchy" });
    market.marketTreasury = { balance: 0, claims: { ruralGrain: 400, titheGrain: 100 } };
    repayRuralGrainPayable(market, 200);
    expect(market.marketTreasury).toMatchObject({ claims: { ruralGrain: 200, titheGrain: 50 } });
    expect(getLordPurses()["parish:1"]).toBe(50);
    expect(getRuralHouseholdWealth(market)).toBe(1150);
    expect(settleLordsDues()).toMatchObject({ tithe: 50 });
  });

  it("pays the land tax grain's price to the lords of the land, now and as the credit is repaid", () => {
    const { market, state } = setUp({ form: "Monarchy" });
    ledger.push(
      holding(1, "crown", [[1, 2500]]),
      holding(2, "baron", [
        [1, 7500],
        [2, 6000]
      ])
    );
    creditLandTaxSale(market, 300, 100);
    // Each cell pays 50: the baron 37.5 and 30, the crown 12.5 and, with the unheld land, 20.
    expect(getLordPurses()["holding:2"]).toBeCloseTo(67.5, 2);
    expect(state.treasury).toBeCloseTo(32.5, 2);
    market.marketTreasury = { balance: 0, claims: { ruralGrain: 400, landTaxGrain: 200 } };
    repayRuralGrainPayable(market, 200);
    expect(market.marketTreasury).toMatchObject({ claims: { ruralGrain: 200, landTaxGrain: 100 } });
    expect(getLordPurses()["holding:2"]! + state.treasury!).toBeCloseTo(200, 2);
    expect(getRuralHouseholdWealth(market)).toBe(1100);
    expect(settleLordsDues()).toMatchObject({ landTax: 200, landTaxDue: 300, tithe: 0 });
  });
});
