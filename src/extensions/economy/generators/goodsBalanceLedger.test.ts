import { afterEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import type { Good } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Market } from "./marketTypes";

describe("raw processing use", () => {
  afterEach(() => clearEconomyContext());

  it("counts the recipes' draws on the market, raw goods and made, but not what never stood in its stock", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    const good = (i: number, name: string, distribution?: string) =>
      ({ i, name, tags: [], unit: "", value: 1, icon: "", color: "", distribution }) as unknown as Good;
    setGoods([good(1, "Wool"), good(2, "Flax", "biome(1)"), good(3, "Wool Cloth")]);
    const market = { i: 1, goods: {} } as unknown as Market;
    setMarkets([market]);
    for (const goodId of [1, 2, 3])
      recordGoodFlow({ direction: "sink", category: "recipeInput", goodId, units: 2, marketId: 1 });
    recordGoodFlow({ direction: "sink", category: "recipeInput", goodId: 3, units: 5, marketId: 1, offMarket: true });
    // Wool has no cell distribution, but the price and the farms' sales follow what the weavers draw
    // (docs/plan/raw-good-processing-demand.md §2).
    expect(market.rawProcessingUse).toEqual({ 1: 2, 2: 2, 3: 2 });
  });
});
