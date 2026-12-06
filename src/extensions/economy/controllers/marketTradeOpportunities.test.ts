import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEconomyContext, getGoods, getMarkets, initEconomyContext } from "@/extensions/economy/economyContext";
import { Goods } from "@/extensions/economy/generators/goods-generator";
import { getMarketTradeOpportunitiesState } from "@/extensions/economy/store/marketTradeOpportunitiesState";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { downloadCsv, refresh, setSelectedGoodId } from "./marketTradeOpportunities";

vi.mock("@/extensions/hostUi", async () => ({
  openDialog: vi.fn(),
  downloadFile: vi.fn(),
  getFileName: (await import("@/io/fileTransfer")).getFileName
}));

describe("market trade opportunities", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.graphWidth = 1000;
    worldContext.graphHeight = 1000;
    worldContext.distanceScale = 1;
    worldContext.pack = {
      goods: [
        {
          i: 1,
          name: "Silk",
          value: 10,
          tags: ["luxury"],
          unit: "unit",
          icon: "icon",
          color: "#fff",
          distribution: "1",
          recipes: [],
          demandCoverage: { food: 1 }
        }
      ],
      burgs: [
        { i: 0 } as unknown as Burg,
        { i: 1, cell: 1, name: "Cheapport", x: 0, y: 0 } as unknown as Burg,
        { i: 2, cell: 2, name: "Dearport", x: 100, y: 0 } as unknown as Burg,
        { i: 3, cell: 3, name: "Remoteport", x: 900, y: 0 } as unknown as Burg
      ],
      markets: [
        { i: 1, centerBurgId: 1, color: "#f00", goods: { 1: { stock: 20, price: 5 } } },
        { i: 2, centerBurgId: 2, color: "#0f0", goods: { 1: { stock: 5, price: 30 } } },
        { i: 3, centerBurgId: 3, color: "#00f", goods: { 1: { stock: 0, price: 8 } } }
      ],
      routes: []
    } as unknown as PackedGraph;
    Goods.sync();
  });

  afterEach(() => {
    clearEconomyContext();
  });

  it("lists profitable buy-low / sell-high routes for the selected good", () => {
    setSelectedGoodId(1);
    refresh();

    const rows = getMarketTradeOpportunitiesState().rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceMarketName).toBe("Cheapport");
    expect(rows[0].targetMarketName).toBe("Dearport");
    expect(rows[0].sourceBurgId).toBe(1);
    expect(rows[0].targetBurgId).toBe(2);
    expect(rows[0].distance).toBe(100);
    expect(rows[0].landDistance).toBe(100);
    expect(rows[0].seaDistance).toBe(0);
    expect(rows[0].transferCount).toBe(0);
    expect(rows[0].unitProfit).toBeGreaterThan(0);
    expect(rows[0].totalProfit).toBeCloseTo(rows[0].unitProfit * 20 - 2, 1);
  });

  it("uses route distance and reports land / sea legs for transport cost", () => {
    worldContext.pack.routes = [
      {
        i: 1,
        group: "roads",
        feature: 0,
        points: [
          [0, 0, 1],
          [100, 0, 10]
        ]
      },
      {
        i: 2,
        group: "searoutes",
        feature: 0,
        points: [
          [100, 0, 10],
          [100, 150, 20]
        ]
      },
      {
        i: 3,
        group: "trails",
        feature: 0,
        points: [
          [100, 150, 20],
          [100, 300, 2]
        ]
      }
    ];

    setSelectedGoodId(1);
    refresh();

    const rows = getMarketTradeOpportunitiesState().rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceMarketName).toBe("Cheapport");
    expect(rows[0].targetMarketName).toBe("Dearport");
    expect(rows[0].distance).toBe(400);
    expect(rows[0].landDistance).toBe(250);
    expect(rows[0].seaDistance).toBe(150);
    expect(rows[0].transferCount).toBe(2);
    // Transport cost is now (distance/mapDiagonal) * DISTANCE_COST_FACTOR * (weight+bulk), not
    // * good.value (docs/plan/economy-coupling-audit.md L6). Silk's catalog trade profile is
    // weight 1 / bulk 2 (goods-generator.ts's GOOD_TRADE_PROFILES): (400/1414.2136) * 0.5 * 3 ≈ 0.424,
    // and the 150 sea of 400 pays a tenth of the road (goods-physical-units.md §16):
    // 0.424 * (250 + 150 * 0.1) / 400 ≈ 0.28.
    expect(rows[0].transportCost).toBeCloseTo(0.28, 2);
  });

  it("skips low-value trade opportunities that exceed their value-density day limit", () => {
    getGoods()[0] = {
      ...getGoods()[0],
      name: "Wood",
      value: 1,
      tags: ["construction"]
    };
    Goods.sync();
    getMarkets()[2].goods[1].price = 80;

    setSelectedGoodId(1);
    refresh();

    const rows = getMarketTradeOpportunitiesState().rows;
    expect(rows.map(row => row.targetMarketName)).not.toContain("Remoteport");
  });

  it("fabricates nearby opportunities when current prices have no natural spread", () => {
    getMarkets()[0].goods[1] = { stock: 20, price: 10 };
    getMarkets()[1].goods[1] = { stock: 5, price: 10 };
    getMarkets()[2].goods[1] = { stock: 5, price: 10 };

    setSelectedGoodId(1);
    refresh();

    const rows = getMarketTradeOpportunitiesState().rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some(row => row.sourceMarketName === "Cheapport" && row.targetMarketName === "Dearport")).toBe(true);
    expect(rows.every(row => row.distance <= 400)).toBe(true);
    expect(rows.every(row => row.unitProfit > 0)).toBe(true);
  });

  it("fabricates a one-way nearby opportunity even when stock and prices match", () => {
    getMarkets()[0].goods[1] = { stock: 10, price: 10 };
    getMarkets()[1].goods[1] = { stock: 10, price: 10 };
    getMarkets()[2].goods[1] = { stock: 10, price: 10 };

    setSelectedGoodId(1);
    refresh();

    const rows = getMarketTradeOpportunitiesState().rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(row => row.distance <= 400)).toBe(true);
    expect(rows.every(row => row.unitProfit > 0)).toBe(true);
    const nearPairRows = rows.filter(
      row =>
        (row.sourceMarketName === "Cheapport" && row.targetMarketName === "Dearport") ||
        (row.sourceMarketName === "Dearport" && row.targetMarketName === "Cheapport")
    );
    expect(nearPairRows).toHaveLength(1);
  });

  it("skips market pairs that are not connected by routes when a trade route graph exists", () => {
    getMarkets()[2].goods[1].price = 30;
    worldContext.pack.routes = [
      {
        i: 1,
        group: "roads",
        feature: 0,
        points: [
          [0, 0, 1],
          [100, 0, 2]
        ]
      }
    ];

    setSelectedGoodId(1);
    refresh();

    const rows = getMarketTradeOpportunitiesState().rows;
    expect(rows.map(row => row.targetMarketName)).not.toContain("Remoteport");
  });

  it("writes plain numeric prices in the CSV export, without display-only decoration", async () => {
    const { downloadFile } = await import("@/extensions/hostUi");

    setSelectedGoodId(1);
    refresh();
    downloadCsv();

    expect(downloadFile).toHaveBeenCalledTimes(1);
    const [csv] = vi.mocked(downloadFile).mock.calls[0];
    expect(csv).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
