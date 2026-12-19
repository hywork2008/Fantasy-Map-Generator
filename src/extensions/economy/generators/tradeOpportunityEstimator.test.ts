import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import type { Good } from "./goodsGeneratorTypes";
import {
  estimateSpeculativeTrade,
  getGoodMaxTradeDurationDays,
  getRouteFreightModeFactor,
  getTransportCost,
  isGoodTradePermitted
} from "./tradeOpportunityEstimator";

describe("estimateSpeculativeTrade", () => {
  it("admits a hundredth-unit military shipment when it is a valid retail lot", () => {
    const gunpowder = {
      i: 999,
      name: "Gunpowder",
      tags: ["military"],
      value: 12,
      unit: "barrel",
      icon: "good-gunpowder",
      color: "#b0c4de",
      recipes: [{ 1: 0.75 }]
    } as Good;

    const estimate = estimateSpeculativeTrade({
      good: gunpowder,
      sourceMarketId: 3,
      targetMarketId: 4,
      sourceGood: { stock: 0.05, price: 5 },
      targetGood: { stock: 0, price: 100 },
      sourcePopulation: 0,
      targetPopulation: 0,
      distance: 1,
      distanceKm: 1,
      mapDiagonal: 1000,
      durationDays: 1
    });

    expect(estimate?.maxUnits).toBe(0.01);
  });

  // docs/analytics/wool-caravan-speculation-20261219.md: the sale was raised to the buy price, freight and margin
  // whatever the destination's price, and the importer paid it.
  it("sells at the destination's price and carries nothing to a market where that does not pay", () => {
    const wool = { i: 7, name: "Wool", tags: [], value: 39, unit: "lot", icon: "", color: "#fff" } as Good;
    const estimate = (sourcePrice: number, targetPrice: number) =>
      estimateSpeculativeTrade({
        good: wool,
        sourceMarketId: 1,
        targetMarketId: 2,
        sourceGood: { stock: 50, price: sourcePrice },
        targetGood: { stock: 5, price: targetPrice },
        sourcePopulation: 100,
        targetPopulation: 100,
        distance: 1,
        distanceKm: 10,
        mapDiagonal: 1000,
        durationDays: 1
      });

    const paying = estimate(10, 38);
    expect(paying?.sellPrice).toBe(38);
    expect(paying!.unitProfit).toBeGreaterThanOrEqual(paying!.minUnitProfit);
    expect(estimate(38, 10)).toBeNull();
    expect(estimate(20, 20)).toBeNull();
  });
});

/**
 * docs/plan/economy-coupling-audit.md L6: transport cost is proportional to a good's physical
 * bulk (`trade.weight + trade.bulk`), not its price — the opposite of the old
 * `distanceFactor * good.value` formula, which made the same trip cost more for gold than for
 * grain purely because gold is worth more.
 */
describe("getTransportCost", () => {
  function goodWith(trade: { weight: number; bulk: number }, value: number): Good {
    return {
      i: 1,
      name: "Test Good",
      tags: [],
      value,
      unit: "unit",
      icon: "icon",
      color: "#fff",
      trade: {
        weight: trade.weight,
        bulk: trade.bulk,
        rarity: 1,
        distancePremium: 0,
        timeValueTrend: 0,
        durability: 3,
        lossRisk: 1
      }
    } as Good;
  }

  it("is independent of the good's price", () => {
    const cheap = goodWith({ weight: 3, bulk: 3 }, 1);
    const expensive = goodWith({ weight: 3, bulk: 3 }, 500);

    expect(getTransportCost(100, cheap)).toBe(getTransportCost(100, expensive));
  });

  it("charges a bulky good more than a compact good over the same distance", () => {
    const bulky = goodWith({ weight: 8, bulk: 8 }, 10); // e.g. Grain-shaped: heavy, cheap
    const compact = goodWith({ weight: 1, bulk: 1 }, 10); // e.g. Gold-shaped: light, same price

    const bulkyCost = getTransportCost(100, bulky);
    const compactCost = getTransportCost(100, compact);

    expect(bulkyCost).toBeGreaterThan(compactCost);
    expect(bulkyCost).toBeCloseTo(compactCost * 8, 5); // linear in weight+bulk
  });

  it("scales linearly with distance", () => {
    const good = goodWith({ weight: 4, bulk: 4 }, 10);
    const near = getTransportCost(100, good);
    const far = getTransportCost(300, good);

    expect(far).toBeCloseTo(near * 3, 10);
  });

  it("falls back to the good's default trade profile when none is set", () => {
    // value kept below 8 and untagged so getDefaultGoodTradeProfile's isLuxury/isMineral/
    // isLiveCargo heuristics all stay false and it returns the plain DEFAULT_TRADE_PROFILE
    // (weight 3 / bulk 3) instead of one of their overrides.
    const noTradeProfile = { i: 2, name: "Untagged Good", tags: [], value: 5, unit: "unit" } as Good;
    expect(getTransportCost(100, noTradeProfile)).toBeCloseTo(100 * (0.0025 / 8) * 6, 10);
  });

  it("charges a wain of grain 0.25% of its value a kilometre by road, a pile of wood nineteen times that", () => {
    const measured = (name: string, unit: string, weight: number, bulk: number) => ({
      ...goodWith({ weight, bulk }, 1),
      name,
      unit
    });
    const grain = measured("Grain", "wain", 4, 4);
    const wood = measured("Wood", "pile", 4, 5);
    expect(getTransportCost(100, grain)).toBeCloseTo(100 * 0.0025, 10);
    expect(getTransportCost(100, wood) / getTransportCost(100, grain)).toBeCloseTo(60 / 3.13, 1);
  });

  it("charges a sea leg a twentieth and a river leg a fifth of the road over the same path", () => {
    const leg = (type: "land" | "river" | "sea", from: number, to: number) => ({
      type,
      points: [
        [from, 0],
        [to, 0]
      ] as [number, number][]
    });
    const good = goodWith({ weight: 3, bulk: 3 }, 5);
    const road = getTransportCost(100, good, [leg("land", 0, 100)]);

    expect(getTransportCost(100, good, [leg("sea", 0, 100)])).toBeCloseTo(road * 0.05, 10);
    expect(getRouteFreightModeFactor([leg("land", 0, 20), leg("river", 20, 60), leg("sea", 60, 100)])).toBeCloseTo(
      0.2 + 0.4 * 0.2 + 0.4 * 0.05,
      10
    );
    expect(getTransportCost(100, good)).toBeCloseTo(road, 10);
  });
});

describe("Charcoal journey limit (iron-distribution.md §5 J-1.6 step 2, option L2a)", () => {
  const charcoal = { i: 3, name: "Charcoal", tags: ["fuel"], value: 3, unit: "sack", icon: "", color: "" } as Good;
  const land = [{ type: "land" as const }];

  afterEach(() => setMarketSettings(DEFAULT_MARKET_SETTINGS));

  it("keeps Charcoal off any journey longer than half a day by default", () => {
    expect(getGoodMaxTradeDurationDays(charcoal, land)).toBe(0.5);
    expect(isGoodTradePermitted(charcoal, 1, land)).toBe(false);
  });

  it("follows the charcoalMaxTradeDays setting", () => {
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, charcoalMaxTradeDays: 2 });
    expect(isGoodTradePermitted(charcoal, 1, land)).toBe(true);
    expect(isGoodTradePermitted(charcoal, 3, land)).toBe(false);
  });
});
