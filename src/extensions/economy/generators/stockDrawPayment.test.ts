import { beforeEach, describe, expect, it, vi } from "vitest";
import { debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import type { Market } from "./marketTypes";
import { settlePayables } from "./payables";
import { creditRuralHouseholdWealth } from "./ruralHouseholdWealth";
import { payForDrawnStock, payForStockDraw } from "./stockDrawPayment";

vi.mock("./marketPricing", () => ({ customerBuyPrice: (price: number) => price }));
vi.mock("./burgMarketLedgers", () => ({
  getHouseholdWealth: vi.fn(() => 0),
  debitHouseholdWealth: vi.fn((_burgId: number, amount: number) => amount)
}));
vi.mock("./ruralHouseholdWealth", () => ({
  getRuralHouseholdWealth: vi.fn(() => 0),
  debitRuralHouseholdWealth: vi.fn((_market: Market, amount: number) => amount),
  creditRuralHouseholdWealth: vi.fn()
}));
vi.mock("./payables", () => ({ settlePayables: vi.fn() }));

// docs/plan/market-stock-draw-payments.md §2
describe("payForStockDraw", () => {
  const wood = { i: 1, name: "Wood" };
  const stone = { i: 2, name: "Stone" };
  const hay = { i: 3, name: "Fodder" };
  let market: Market;

  beforeEach(() => {
    vi.clearAllMocks();
    market = {
      i: 1,
      centerBurgId: 1,
      color: "#000",
      goods: { 1: { stock: 10, price: 2 }, 2: { stock: 10, price: 4 }, 3: { stock: 10, price: 1 } },
      marketTreasury: { balance: 0 },
      foodLedger: {} as Market["foodLedger"]
    };
  });

  it("draws only what the town's households can pay for, and pays the market for its own goods", () => {
    vi.mocked(getHouseholdWealth).mockReturnValue(10);
    expect(payForStockDraw(market, stone, 5, { kind: "burg", burgId: 1 }, "construction.materials")).toBe(2.5);
    expect(debitHouseholdWealth).toHaveBeenCalledWith(1, 10, "construction.materials");
    expect(market.marketTreasury?.balance).toBe(10);
  });

  it("pays the market's rural households for firewood, as fuel sales do", () => {
    vi.mocked(getHouseholdWealth).mockReturnValue(100);
    expect(payForStockDraw(market, wood, 3, { kind: "burg", burgId: 1 }, "construction.materials")).toBe(3);
    expect(creditRuralHouseholdWealth).toHaveBeenCalledWith(market, 6, "construction.materials");
    expect(market.marketTreasury?.balance).toBe(0);
  });

  it("pays the farms for the consigned hay first and the market for the rest", () => {
    market.marketTreasury = { balance: 0, ruralHayConsignedLots: 2 } as Market["marketTreasury"];
    const state = { treasury: 100 };
    expect(payForStockDraw(market, hay, 4, { kind: "state", state }, "military.supplies")).toBe(4);
    expect(state.treasury).toBe(96);
    expect(creditRuralHouseholdWealth).toHaveBeenCalledWith(market, 2, "military.supplies");
    expect(market.marketTreasury?.balance).toBe(2);
    expect(market.marketTreasury?.ruralHayConsignedLots).toBe(0);
    expect(settlePayables).toHaveBeenCalledWith(market, { phase: "fodderSale", amount: 2 });
  });

  it("draws nothing for a payer with no money, and a cent's worth free", () => {
    expect(payForStockDraw(market, stone, 5, { kind: "state", state: { treasury: 0 } }, "military.supplies")).toBe(0);
    const state = { treasury: 0.001 };
    expect(payForStockDraw(market, stone, 0.0001, { kind: "state", state }, "military.supplies")).toBe(0.0001);
    expect(state.treasury).toBe(0.001);
  });
});

describe("payForDrawnStock", () => {
  it("charges goods already drawn as far as the payer's money goes", () => {
    const market: Market = {
      i: 1,
      centerBurgId: 1,
      color: "#000",
      goods: { 5: { stock: 0, price: 3 } },
      marketTreasury: { balance: 0 }
    };
    const state = { treasury: 4 };
    expect(payForDrawnStock(market, { i: 5, name: "Barrels" }, 2, { kind: "state", state }, "x")).toBe(4);
    expect(market.marketTreasury?.balance).toBe(4);
  });
});
