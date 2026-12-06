import { beforeEach, expect, it } from "vitest";
import { getShipbuildingRuntimeState } from "@/extensions/shipbuilding/shipbuildingContext";
import type { SettlementIdMap } from "@/simulation/settlementRebuild";
import { berthHullsAfterEconomyReset, repointShipbuilding } from "./settlementRebuild";
import { clearShipyardQueues } from "./shipyardQueue";
import type { ShipHull } from "./shipyardQueueTypes";

const hull = (partial: Partial<ShipHull> & Pick<ShipHull, "id" | "owner" | "ownerId" | "homeBurgId">): ShipHull => ({
  shipClassId: "cog",
  status: "docked",
  currentBurgId: partial.homeBurgId,
  ...partial
});

beforeEach(() => clearShipyardQueues());

it("re-points queues by the town carrying them on, tech points by place, and hulls to the nearest port", () => {
  const runtime = getShipbuildingRuntimeState();
  runtime.queues = { 1: { shipClassId: "cog", owner: "state", progress: 0.5, pendingWorkPoints: 0 } };
  runtime.surplusQueues = { 2: { shipClassId: "cog", owner: "shipyard", progress: 0.2, pendingWorkPoints: 0 } };
  runtime.stateTechPoints = { 1: 3, 2: 4 };
  runtime.completedHulls = { "state:1:cog": 1, "state:2:cog": 2, "market:2:cog": 1 };
  runtime.hulls = {
    1: hull({ id: 1, owner: "state", ownerId: 2, homeBurgId: 2, status: "voyage", currentBurgId: null }),
    2: hull({ id: 2, owner: "market", ownerId: 2, homeBurgId: 2 })
  };
  // Old town 1 (port) is carried on by new town 3; old town 2 (a port at x = 10) has no successor: the nearest
  // new port is town 4 at x = 9. Old States 1 and 2 both fall in new State 1.
  const ids: SettlementIdMap = {
    burgs: { territory: { 1: 3, 2: 4 }, successor: { 1: 3 } },
    states: { territory: { 1: 1, 2: 1 }, successor: { 1: 1 } },
    provinces: { territory: {}, successor: {} },
    oldBurgs: { 1: { x: 0, y: 0, cell: 0, state: 1 }, 2: { x: 10, y: 0, cell: 10, state: 2 } }
  };
  const burgs = [
    0,
    { i: 3, x: 0, y: 0, port: 1, state: 1 },
    { i: 4, x: 9, y: 0, port: 1, state: 1 },
    { i: 5, x: 10, y: 0, state: 1 }
  ];

  expect(repointShipbuilding(ids, burgs)).toEqual({ droppedHulls: 0 });
  expect(Object.keys(runtime.queues)).toEqual(["3"]);
  expect(runtime.surplusQueues).toEqual({});
  expect(runtime.stateTechPoints).toEqual({ 1: 7 });
  expect(runtime.completedHulls).toEqual({ "state:1:cog": 3, "market:4:cog": 1 });
  expect(runtime.hulls[1]).toMatchObject({ ownerId: 1, homeBurgId: 4, currentBurgId: null });
  expect(runtime.hulls[2]).toMatchObject({ ownerId: 4, homeBurgId: 4, currentBurgId: 4 });
});

it("berths the hulls the economy's initialization leaves without a caravan or an expedition", () => {
  const runtime = getShipbuildingRuntimeState();
  runtime.hulls = {
    1: hull({
      id: 1,
      owner: "market",
      ownerId: 2,
      homeBurgId: 2,
      status: "cargo",
      caravanId: 7,
      currentBurgId: null,
      nextBurgId: 5,
      duty: "cargo"
    }),
    2: hull({
      id: 2,
      owner: "state",
      ownerId: 1,
      homeBurgId: 2,
      status: "voyage",
      overseasExpeditionId: 3,
      duty: "overseas"
    }),
    3: hull({ id: 3, owner: "market", ownerId: 2, homeBurgId: 2, duty: "idle" })
  };

  expect(berthHullsAfterEconomyReset()).toBe(2);
  expect(runtime.hulls[1]).toMatchObject({ status: "docked", currentBurgId: 5, caravanId: null, duty: "idle" });
  expect(runtime.hulls[2]).toMatchObject({ status: "voyage", duty: "patrol", overseasExpeditionId: null });
  expect(runtime.hulls[3]).toMatchObject({ status: "docked", currentBurgId: 2, duty: "idle" });
});
