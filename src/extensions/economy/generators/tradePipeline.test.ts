import { afterEach, describe, expect, it, vi } from "vitest";
import { getCaravans, getExportStagingLots } from "@/extensions/economy/context/trade";
import type { Caravan, ExportStagingLot, TradeRouteSegment } from "./marketTypes";
import { daysUntilSeaBookableFrom } from "./seaSeason";
import { getInboundTradeUnits, getPipelineExtraDays, TRADE_CYCLE_DAYS } from "./tradePipeline";

vi.mock("@/extensions/economy/context/trade", () => ({
  getCaravans: vi.fn(() => []),
  getExportStagingLots: vi.fn(() => [])
}));
vi.mock("./seaSeason", () => ({ daysUntilSeaBookableFrom: vi.fn((_port, after: number) => after) }));
vi.mock("./seaRoutePorts", () => ({
  seaDeparturePortBurgId: (segments?: readonly TradeRouteSegment[]) =>
    segments?.some(segment => segment.type === "sea") ? 7 : undefined,
  daysToSeaDeparture: () => 2
}));

const lot = (destinationMarketId: number, goodId: number, units: number): ExportStagingLot => ({
  id: destinationMarketId * 100 + goodId,
  marketId: 9,
  destinationMarketId,
  goodId,
  units,
  unitCost: 1
});

const caravan = (overrides: Partial<Caravan>, payload: Caravan["payload"]): Caravan =>
  ({
    i: 1,
    seller: 9,
    sellerType: "market",
    buyer: 2,
    buyerType: "market",
    state: "transit",
    payload,
    ...overrides
  }) as Caravan;

const item = (goodId: number, units: number, isFoodCoLoad?: boolean): Caravan["payload"][number] => ({
  goodId,
  units,
  dealId: 0,
  value: units,
  ...(isFoodCoLoad ? { isFoodCoLoad } : {})
});

describe("trade pipeline (docs/plan/iron-distribution.md §5 J-1.6 step 3)", () => {
  afterEach(() => {
    vi.mocked(daysUntilSeaBookableFrom).mockImplementation((_port, after: number) => after);
  });

  it("counts the booked lots and the market-to-market cargo loading or on the road as on the way", () => {
    vi.mocked(getExportStagingLots).mockReturnValue([lot(2, 5, 3), lot(2, 5, 1.5), lot(3, 5, 4)]);
    vi.mocked(getCaravans).mockReturnValue([
      caravan({ state: "transit" }, [item(5, 2), item(6, 1)]),
      caravan({ i: 2, state: "loading" }, [item(5, 0.5)]),
      // Staple food riding free room is settled apart.
      caravan({ i: 3 }, [item(5, 10, true)]),
      // A town's cargo for its market is in that market's stock already.
      caravan({ i: 4, sellerType: "burg" }, [item(5, 10)]),
      caravan({ i: 5, state: "arrived" }, [item(5, 10)])
    ]);
    const inbound = getInboundTradeUnits();
    expect(inbound.get(2)?.get(5)).toBeCloseTo(3 + 1.5 + 2 + 0.5, 6);
    expect(inbound.get(2)?.get(6)).toBeCloseTo(1, 6);
    expect(inbound.get(3)?.get(5)).toBeCloseTo(4, 6);
  });

  it("holds the journey and the wait to load, and a sea closed past the next cycle", () => {
    const land = [{ type: "land" }] as unknown as TradeRouteSegment[];
    const sea = [{ type: "sea" }] as unknown as TradeRouteSegment[];
    expect(getPipelineExtraDays({ durationDays: 0, segments: land }, 0)).toBe(0);
    expect(getPipelineExtraDays({ durationDays: 40, segments: land }, 5)).toBe(45);
    expect(getPipelineExtraDays({ durationDays: 40, segments: sea }, 5)).toBe(45);
    // The port is laid up when the next cycle's cargo would sail: it may be booked again in 100 days.
    vi.mocked(daysUntilSeaBookableFrom).mockImplementation(() => 100);
    expect(getPipelineExtraDays({ durationDays: 40, segments: sea }, 5)).toBe(45 + 100 - TRADE_CYCLE_DAYS);
    expect(daysUntilSeaBookableFrom).toHaveBeenLastCalledWith(7, TRADE_CYCLE_DAYS, 2);
  });
});
