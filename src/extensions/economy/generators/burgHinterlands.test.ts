import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { clearBurgHinterlands, FOREIGN_VIEW_WEIGHT, getBurgHinterlands, getForeignViews } from "./burgHinterlands";

describe("burgHinterlands", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    clearBurgHinterlands();
    worldContext.options = { year: 1000 } as typeof worldContext.options;
    // A row: cells 0-2 State 1, 3-4 State 2, 5 sea, 6 State 3.
    // Towns: 1 at cell 0 (market 1), 2 at cell 4 (market 1), 3 at cell 6 (market 9).
    worldContext.pack = {
      cells: {
        i: [0, 1, 2, 3, 4, 5, 6],
        h: [30, 30, 30, 30, 30, 10, 30],
        c: [[1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5]],
        state: [1, 1, 1, 2, 2, 0, 3]
      },
      burgs: [
        { i: 0 },
        { i: 1, cell: 0, state: 1, market: 1 },
        { i: 2, cell: 4, state: 2, market: 1 },
        { i: 3, cell: 6, state: 3, market: 9 }
      ],
      states: [{ i: 0 }, { i: 1 }, { i: 2 }, { i: 3 }]
    } as unknown as PackedGraph;
  });

  afterEach(() => clearEconomyContext());

  it("gives each land cell of a State to its nearest own town", () => {
    expect([...getBurgHinterlands()]).toEqual([1, 1, 1, 2, 2, 0, 3]);
  });

  it("sees a foreign State across the hinterland's border, near the town, or in the same market", () => {
    const views = getForeignViews();
    // Town 1: State 2 touches its hinterland (and shares its market); State 3 is too far.
    expect([...(views.get(1) ?? [])]).toEqual([[2, FOREIGN_VIEW_WEIGHT.border]]);
    // Town 2: State 1 across its border; State 3 two cells away over the sea.
    expect(views.get(2)?.get(1)).toBe(FOREIGN_VIEW_WEIGHT.border);
    expect(views.get(2)?.get(3)).toBe(FOREIGN_VIEW_WEIGHT.nearBorder);
    // Town 3: State 2 within three cells; no market in common.
    expect([...(views.get(3) ?? [])]).toEqual([[2, FOREIGN_VIEW_WEIGHT.nearBorder]]);
  });
});
