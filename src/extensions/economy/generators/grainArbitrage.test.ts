import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { forecastStaplePrice } from "./foodLedgerConsumption";
import { type GrainArbitrageContext, settleGrainArbitrage } from "./grainArbitrage";
import type { Market } from "./marketTypes";

vi.mock("@/extensions/economy/economyContext", () => ({
  getGoods: vi.fn(),
  getMarkets: vi.fn(),
  getWorldContext: vi.fn()
}));
vi.mock("./foodImportNetwork", () => ({ getExportCropGoodId: () => 1, getSecurityRisk: () => 0 }));
vi.mock("./goodsAnnualBalance", () => ({ granaryGoodId: () => 1, recordAnnualGranaryFlow: vi.fn() }));
vi.mock("./foodCoLoad", async importActual => ({
  ...(await importActual<typeof import("./foodCoLoad")>()),
  syncStapleFoodMarketStock: vi.fn()
}));

const grain = { i: 1, name: "Wheat", tags: ["food", "stapleCrop"], value: 1 } as any;
const staple = { i: 9, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
const COST = 0.1;
let credit = 0;

function market(i: number, harvest: number, stock: number): Market {
  const harvestByMonth = new Array(12).fill(0);
  const normalHarvestByMonth = new Array(12).fill(0);
  harvestByMonth[7] = harvest;
  normalHarvestByMonth[7] = 1000;
  return {
    i,
    centerBurgId: i,
    goods: {},
    marketTreasury: { balance: 100_000 },
    foodLedger: {
      foodProduced: 0,
      ruralNeed: 0,
      urbanNeed: 0,
      exportable: stock,
      importNeed: 0,
      targetStock: 0,
      satisfiedImport: 0,
      importCapacityBonus: 0,
      foodStockAge0: stock,
      foodStockAge1: 0,
      foodStockAge2: 0,
      foodStockAge0UnitCost: 1,
      foodStockAge1UnitCost: 0,
      foodStockAge2UnitCost: 0,
      storageOverflow: 0,
      ruralFoodStressQuarters: 0,
      urbanFoodStressQuarters: 0,
      ruralSevereDeficitQuarters: 0,
      urbanSevereDeficitQuarters: 0,
      harvestByMonth,
      normalHarvestByMonth,
      staplePriceTerms: { stockCoverage: stock / 1000, yearSupplyNeed: 1000, seasonal: 1, base: 1, harvestDefault: 1 }
    }
  } as unknown as Market;
}

const context: GrainArbitrageContext = {
  quote: (exporter, importer) => ({
    durationDays: 0,
    costPerUnit: COST,
    knownExporterPrice: forecastStaplePrice(exporter.foodLedger!, 0)!,
    knownImporterPrice: forecastStaplePrice(importer.foodLedger!, 0)!
  }),
  purchaseRoom: () => new Map(getMarkets().map(m => [m.i, m.marketTreasury!.balance + credit]))
};

describe("settleGrainArbitrage", () => {
  let cheap: Market;
  let dear: Market;
  const states = (exporterState: number, importerState: number, droughtStage?: string) =>
    vi.mocked(getWorldContext).mockReturnValue({
      pack: {
        burgs: [{}, { state: exporterState }, { state: importerState }],
        states: [{}, { droughtStage }, {}]
      }
    } as any);

  beforeEach(() => {
    cheap = market(1, 1200, 2000);
    dear = market(2, 700, 2000);
    vi.mocked(getGoods).mockReturnValue([grain, staple]);
    vi.mocked(getMarkets).mockReturnValue([cheap, dear]);
    states(1, 2);
    setMarketSettings({ grainTradeFinance: "merchants" });
  });
  afterEach(() => {
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS });
    credit = 0;
  });

  it("ships until the forecast gap no longer pays the way, without emptying the cheap market", () => {
    const before = forecastStaplePrice(dear.foodLedger!, 0)! - forecastStaplePrice(cheap.foodLedger!, 0)!;
    const startBalance = cheap.marketTreasury!.balance + dear.marketTreasury!.balance;

    const [flow] = settleGrainArbitrage(context);

    expect(before).toBeGreaterThan(COST);
    expect(flow.loaded).toBeGreaterThan(0);
    expect(cheap.foodLedger!.tradedGrainNet).toBeCloseTo(-flow.loaded, 1);
    expect(dear.foodLedger!.tradedGrainNet).toBeCloseTo(flow.delivered, 1);
    const after = forecastStaplePrice(dear.foodLedger!, 0)! - forecastStaplePrice(cheap.foodLedger!, 0)!;
    expect(after).toBeCloseTo(COST, 2);
    expect(cheap.foodLedger!.foodStockAge0).toBeGreaterThan(1000);
    expect(cheap.marketTreasury!.balance + dear.marketTreasury!.balance).toBeCloseTo(startBalance, 1);
  });

  it("buys on its merchants' credit what its cash does not cover, and owes the exporter for it", () => {
    setMarketSettings({ grainTradeFinance: "buyer" });
    dear.marketTreasury!.balance = 10;
    credit = 100;

    const [flow] = settleGrainArbitrage(context);

    const owed = dear.marketTreasury!.claims?.trade?.[cheap.i] ?? 0;
    expect(dear.marketTreasury!.balance).toBe(0);
    expect(owed).toBeGreaterThan(0);
    expect(10 + owed).toBeCloseTo(flow.loaded * (flow.exporterPrice + COST), 0);
    expect(10 + owed).toBeLessThanOrEqual(110 + 0.01);
  });

  it("lets the exporting merchants carry a penniless buyer's grain on credit, up to its need's months", () => {
    setMarketSettings({ grainMerchantCreditBasis: "need" });
    dear.marketTreasury!.balance = 0;
    const dearPrice = forecastStaplePrice(dear.foodLedger!, 0)!;

    const [flow] = settleGrainArbitrage(context);

    const owed = dear.marketTreasury!.claims?.trade?.[cheap.i] ?? 0;
    expect(flow.loaded).toBeGreaterThan(0);
    expect(owed).toBeCloseTo(flow.loaded * (flow.exporterPrice + COST), 0);
    expect(owed).toBeLessThanOrEqual((3 * 1000 * dearPrice) / 12 + 0.01);
    setMarketSettings({ grainTradeFinance: "buyer" });
    expect(settleGrainArbitrage(context)).toHaveLength(0);
  });

  it("lends a penniless buyer no more than months of its grain sales", () => {
    dear.marketTreasury!.balance = 0;
    dear.foodLedger!.grainSalesByMonth = [...new Array(11).fill(-1), 40];

    settleGrainArbitrage(context);

    const owed = dear.marketTreasury!.claims?.trade?.[cheap.i] ?? 0;
    expect(owed).toBeGreaterThan(0);
    expect(owed).toBeLessThanOrEqual(3 * 40 + 0.01);
    delete dear.foodLedger!.grainSalesByMonth;
    dear.marketTreasury!.claims = { ...dear.marketTreasury!.claims, trade: {} };
    expect(settleGrainArbitrage(context)).toHaveLength(0);
  });

  it("leaves the grain on consignment in the buyer's granary, up to months of its sales, moving no money", () => {
    setMarketSettings({ grainTradeFinance: "consign" });
    dear.marketTreasury!.balance = 0;
    dear.foodLedger!.grainSalesByMonth = [...new Array(11).fill(-1), 40];
    const cash = cheap.marketTreasury!.balance;

    const [flow] = settleGrainArbitrage(context);

    const held = dear.foodLedger!.consignedGrain?.[cheap.i] ?? 0;
    expect(held).toBeCloseTo(flow.delivered, 1);
    expect(held * forecastStaplePrice(dear.foodLedger!, 0)!).toBeLessThanOrEqual(3 * 40 + 1);
    expect(dear.marketTreasury!.balance).toBe(0);
    expect(dear.marketTreasury!.claims?.trade).toBeUndefined();
    expect(cheap.marketTreasury!.balance).toBe(cash);
  });

  it("stops selling abroad from a state in dearth, but not within it", () => {
    states(1, 2, "severe");
    expect(settleGrainArbitrage(context)).toHaveLength(0);
    states(1, 1, "severe");
    expect(settleGrainArbitrage(context)).toHaveLength(1);
    setMarketSettings({ grainDearthEmbargo: "off" });
    cheap = market(1, 1200, 2000);
    dear = market(2, 700, 2000);
    vi.mocked(getMarkets).mockReturnValue([cheap, dear]);
    states(1, 2, "severe");
    expect(settleGrainArbitrage(context)).toHaveLength(1);
  });

  it("sends no grain to a market whose people cannot pay for the grain it has", () => {
    dear.foodLedger!.urbanUnpaidGrainShare = 0.05;
    dear.foodLedger!.unpaidGrainShare = 0.01;
    expect(settleGrainArbitrage(context)).toHaveLength(0);
    setMarketSettings({ grainMerchantUnpaidLimit: 1 });
    expect(settleGrainArbitrage(context)).toHaveLength(1);
  });

  it("moves nothing with merchant grain trade off", () => {
    setMarketSettings({ grainArbitrage: "off" });
    expect(settleGrainArbitrage(context)).toHaveLength(0);
    expect(cheap.foodLedger!.tradedGrainNet).toBeUndefined();
  });
});
