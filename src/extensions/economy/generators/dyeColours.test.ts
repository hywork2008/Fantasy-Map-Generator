import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { orderByDyeTurn, putDyeTurnFirst } from "./dyeColours";
import type { RuralTextileChain } from "./ruralTextileChains";

const WOAD = { i: 1, name: "Woad" };
const MADDER = { i: 2, name: "Madder" };
const WOOL = { i: 3, name: "Wool" };
const used = (woad: number, madder: number) => ({
  clothUse: { 1: { month: 0, past: [woad] }, 2: { month: madder, past: [] } }
});
const RECIPES = [
  [WOOL, WOAD],
  [WOOL, MADDER]
];

describe("dye colours", () => {
  afterEach(() => setMarketSettings(DEFAULT_MARKET_SETTINGS));

  it("dyes red until madder has its share of the bags, and blue after it", () => {
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, madderDyeShare: 0.2 });
    const behind = orderByDyeTurn(used(80, 10), RECIPES, recipe => recipe);
    expect(behind.ordered[0]).toContain(MADDER);
    // The other dye stays as the way out when the first is short.
    expect(behind).toMatchObject({ preferred: 1 });
    expect(behind.ordered).toHaveLength(2);
    expect(orderByDyeTurn(used(80, 30), RECIPES, recipe => recipe).ordered[0]).toContain(WOAD);
  });

  it("takes woad first at a share of 0, and leaves goods without both dyes as they are", () => {
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, madderDyeShare: 0 });
    expect(orderByDyeTurn(used(80, 0), RECIPES, recipe => recipe).ordered[0]).toContain(WOAD);
    const plain = [[WOOL], [WOOL, MADDER]];
    expect(orderByDyeTurn(used(0, 0), plain, recipe => recipe)).toEqual({ ordered: plain, preferred: 2 });
  });

  it("swaps only the two dyes' routes among the homes' routes", () => {
    const route = (dye?: object) => ({ input: WOOL, cloth: { i: 4 }, product: { i: 5 }, dye }) as RuralTextileChain;
    const [plain, blue, red] = [route(), route(WOAD), route(MADDER)];
    const chains = [blue, plain, red];
    putDyeTurnFirst(used(80, 0), chains);
    expect(chains).toEqual([red, plain, blue]);
  });
});
