import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import type { Market } from "@/extensions/economy/generators/marketTypes";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import { getMarketById, getMarkets, setMarkets } from "./trade";

describe("getMarketById", () => {
  beforeEach(() => initEconomyContext({ worldContext } as unknown as ExtensionAPI));
  afterEach(() => clearEconomyContext());

  it("finds a market founded after the first lookup", () => {
    setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: {} } as Market]);
    expect(getMarketById(1)?.i).toBe(1);

    // New markets are pushed into the live array during play (docs/plan/farm-labour-calibration.md §17).
    const founded = { i: 2, centerBurgId: 2, color: "#222", goods: {} } as Market;
    getMarkets().push(founded);

    expect(getMarketById(2)).toBe(founded);
  });
});
