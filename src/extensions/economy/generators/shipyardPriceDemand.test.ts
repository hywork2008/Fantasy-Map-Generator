import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext, setGoods } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import { ShipyardPriceDemand } from "./shipyardPriceDemand";

const materials = (units: number) => ({ Wood: units * 10, Sails: units, Ropes: units, Tar: units / 2 });

describe("ShipyardPriceDemand (shipyard-material-pricing.md)", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setGoods([
      { i: 1, name: "Wood", value: 2, tags: [] },
      { i: 2, name: "Sails", value: 50, tags: [] },
      { i: 3, name: "Ropes", value: 6, tags: [] },
      { i: 4, name: "Tar", value: 5, tags: [] }
    ] as never);
  });

  afterEach(() => {
    ShipyardPriceDemand.clear();
    clearEconomyContext();
  });

  it("takes a month of each yard's work, a State's hull and another owner's window alike, and leaves Wood out", () => {
    ShipyardPriceDemand.update(
      [
        // 30 points a year: a month is 2.5 of the 25 points left, a tenth of what the hull still draws.
        {
          burgId: 1,
          stateId: 1,
          destinationMarketId: 2,
          shipClassId: "caravel",
          remainingWorkPoints: 25,
          hullWorkPoints: 40,
          remainingMaterials: materials(10),
          hullMaterials: materials(16),
          workPointsPerYear: 30
        }
      ],
      // A merchant yard's three-month window of 7.5 points: a third of it.
      [{ burgId: 5, stateId: 1, marketId: 2, workPoints: 7.5, workPointsPerYear: 30, materials: materials(1.5) }]
    );

    expect(Object.fromEntries(ShipyardPriceDemand.getMonthlyDrawByGood(2))).toEqual({ 2: 1.5, 3: 1.5, 4: 0.75 });
  });

  it("asks no price for a keel not yet weighed, but keeps its next draw from the town", () => {
    const yard = {
      burgId: 5,
      stateId: 1,
      marketId: 2,
      workPoints: 7.5,
      workPointsPerYear: 30,
      materials: materials(1.5)
    };
    ShipyardPriceDemand.update([], [{ ...yard, settledWorkPoints: 0, settledMaterials: materials(0) }]);
    expect(ShipyardPriceDemand.getMonthlyDrawByGood(2).size).toBe(0);
    expect(ShipyardPriceDemand.getNextDrawByGood(2).size).toBeGreaterThan(0);
    // One settled hull of the two in the window: a month of its own points.
    ShipyardPriceDemand.update([], [{ ...yard, settledWorkPoints: 5, settledMaterials: materials(1) }]);
    expect(ShipyardPriceDemand.getMonthlyDrawByGood(2).get(3)).toBeCloseTo(0.5);
  });

  it("takes all of what a hull needs when less than a month is left", () => {
    ShipyardPriceDemand.update(
      [
        {
          burgId: 1,
          stateId: 1,
          destinationMarketId: 2,
          shipClassId: "sloop",
          remainingWorkPoints: 1,
          hullWorkPoints: 10,
          remainingMaterials: materials(0.1),
          hullMaterials: materials(1),
          workPointsPerYear: 30
        }
      ],
      []
    );

    expect(ShipyardPriceDemand.getMonthlyDrawByGood(2).get(3)).toBeCloseTo(0.1);
  });

  it("keeps at least a yard's next whole draw for the town's buying, however slow the yard (shipyard-nails-supply.md §12)", () => {
    // 12 points a year: a month is 1 point, but the yard draws 2.5 at once, a third of its 7.5-point window.
    ShipyardPriceDemand.update(
      [],
      [{ burgId: 5, stateId: 0, marketId: 2, workPoints: 7.5, workPointsPerYear: 12, materials: materials(3) }]
    );

    expect(ShipyardPriceDemand.getMonthlyDrawByGood(2).get(3)).toBeCloseTo(0.4);
    expect(ShipyardPriceDemand.getNextDrawByGood(2).get(3)).toBeCloseTo(1);
  });

  it("replaces last month's draw", () => {
    ShipyardPriceDemand.update(
      [],
      [{ burgId: 5, stateId: 0, marketId: 2, workPoints: 7.5, workPointsPerYear: 30, materials: materials(1.5) }]
    );
    ShipyardPriceDemand.update([], []);

    expect(ShipyardPriceDemand.getMonthlyDrawByGood(2).size).toBe(0);
  });
});
