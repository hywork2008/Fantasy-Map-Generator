import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import type { Burg, ShipbuildingKeelViabilityRequest, State } from "@/extensions/hostTypes";
import { getShipbuildingRuntimeState } from "@/extensions/shipbuilding/shipbuildingContext";
import { setTechnologyProgressForTests } from "@/generators/technologyProgress";
import {
  DEFAULT_SHIPYARD_BUILD_POINTS_PER_YEAR,
  setShipyardViabilityCheckEnabled
} from "@/simulation/shipyardBuildSettings";
import { startTestWar } from "@/test-support/war";
import type { PortCapacity } from "./portCapacity";
import type { ShipyardCandidate } from "./shipyardCandidates";
import {
  clearShipyardQueues,
  ensureStateFleetTargets,
  type GetEffectiveSkillFn,
  getCompletedHulls,
  getHulls,
  getHullsAtBurg,
  getInitialStateOwnedDemand,
  getQueueEntry,
  getStateHullMaterialOutlook,
  getStateNavalCrewCapacity,
  getStateTechPoints,
  getYardMaterialOutlook,
  isStateAtWar,
  orderMerchantHull,
  runShipyardTick,
  setHullStatus
} from "./shipyardQueue";

/** Technology-graph gate for caravel/galleon (roadmap Phase 3); tests that assert higher hulls must seed it. */
function unlockOceanGoingHulls(stateId: number, stage: "demonstrated" | "adopted" = "demonstrated"): void {
  setTechnologyProgressForTests([
    {
      technologyId: "oceanGoingHulls",
      scope: "state",
      ownerId: stateId,
      stage,
      diffusion: stage === "adopted" ? 0.2 : 0
    },
    {
      technologyId: "oceanNavigation",
      scope: "state",
      ownerId: stateId,
      stage: stage === "adopted" ? "known" : "locked",
      diffusion: 0
    }
  ]);
}

function makeBurgs(overrides: Partial<Burg>[]): Burg[] {
  const burgs: Burg[] = [{} as Burg]; // index 0 is unused, matches pack.burgs convention
  for (const o of overrides) burgs.push({ x: 0, y: 0, cell: 0, ...o } as Burg);
  return burgs;
}

// rulerId is declared via a module augmentation in nobility/types.ts (only activated
// when that file is imported); declare it locally so this test stays self-contained
// and doesn't need to import another extension's types just for one optional field.
function makeStates(overrides: (Partial<State> & { rulerId?: number })[]): State[] {
  const states: State[] = [{} as State];
  for (const o of overrides) states.push({ ...o } as State);
  return states;
}

const noSkill: GetEffectiveSkillFn = () => 0; // no Nobility ruler data -> engineering multiplier stays 1x

/** Years one shipyard takes to work `points` build points at the default rate (shipyard-build-speed.md §7). */
const yearsFor = (points: number) => points / DEFAULT_SHIPYARD_BUILD_POINTS_PER_YEAR;

describe("shipyardQueue", () => {
  beforeEach(() => {
    clearShipyardQueues();
    // Default: no ocean-going tech — sloop only unless a test unlocks higher tiers.
    setTechnologyProgressForTests([]);
  });

  it("assigns a state-owned queue to a state capital", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

    runShipyardTick(candidates, burgs, [], 1, noSkill);

    expect(getQueueEntry(1)?.owner).toBe("state");
  });

  it("counts only completed, serviceable state hulls toward naval crew capacity", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const allowMaterials = () => ({ status: "fulfilled" as const });

    runShipyardTick(candidates, burgs, makeStates([{}]), yearsFor(10), noSkill, allowMaterials); // one sloop

    expect(getStateNavalCrewCapacity(1)).toBe(100);
    const hull = getHullsAtBurg(1)[0];
    setHullStatus(hull.id, "maintenance");
    expect(getStateNavalCrewCapacity(1)).toBe(0);
  });

  it("assigns a state-owned queue to a fortified (citadel) port even if not the capital", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 0, citadel: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

    runShipyardTick(candidates, burgs, [], 1, noSkill);

    expect(getQueueEntry(1)?.owner).toBe("state");
  });

  it("assigns a market-owned queue to an ordinary port of a state", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 0, citadel: 0 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

    runShipyardTick(candidates, burgs, [], 1, noSkill);

    expect(getQueueEntry(1)?.owner).toBe("market");
  });

  it("assigns a market-owned queue to a stateless (free-city) port", () => {
    const burgs = makeBurgs([{ i: 1, state: 0 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

    runShipyardTick(candidates, burgs, [], 1, noSkill);

    expect(getQueueEntry(1)?.owner).toBe("market");
  });

  it("accumulates state tech points proportional to shipyard count", () => {
    const burgs = makeBurgs([
      { i: 1, state: 1, capital: 1 },
      { i: 2, state: 1, capital: 0 }
    ]);
    const candidates: ShipyardCandidate[] = [
      { burgId: 1, forestRatio: 0.5 },
      { burgId: 2, forestRatio: 0.5 }
    ];

    runShipyardTick(candidates, burgs, [], 3, noSkill); // 2 shipyards * 1 point/year * 3 years

    expect(getStateTechPoints(1)).toBe(6);
  });

  it("completes a sloop hull exactly when progress reaches its build-point threshold, then resets", () => {
    const burgs = makeBurgs([{ i: 1, state: 0 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

    // sloop.buildPointsRequired=10: the time to work 10 points completes exactly one hull
    runShipyardTick(candidates, burgs, [], yearsFor(10), noSkill);

    expect(getCompletedHulls("market", 1, "sloop")).toBe(1);
    expect(getQueueEntry(1)?.progress).toBe(0);
  });

  it("has the nearest merchant yard build an ordered hull first and deliver it to the ordering port", () => {
    // Yard 1 is nearer burg 3 than yard 2 is; burg 3's market has no yard of its own.
    const burgs = makeBurgs([
      { i: 1, state: 0, x: 0, y: 0 },
      { i: 2, state: 0, x: 500, y: 0 },
      { i: 3, state: 0, x: 100, y: 0, market: 7 }
    ]);
    const candidates: ShipyardCandidate[] = [
      { burgId: 1, forestRatio: 0.5 },
      { burgId: 2, forestRatio: 0.5 }
    ];
    orderMerchantHull(7, 3);
    runShipyardTick(candidates, burgs, [], yearsFor(4), noSkill);
    // Renewed while the trade still waits: the hull under way is kept.
    orderMerchantHull(7, 3);
    runShipyardTick(candidates, burgs, [], yearsFor(16), noSkill);

    const homes = getHulls().map(hull => hull.homeBurgId);
    expect(homes.filter(home => home === 3)).toHaveLength(1);
    expect(homes.filter(home => home === 1)).toHaveLength(1);
    expect(homes.filter(home => home === 2)).toHaveLength(2);
  });

  it("tells Economy of each merchant keel once, as it is laid, with its home port (shipbuilding-viability.md §9.2)", () => {
    const burgs = makeBurgs([
      { i: 1, state: 0, x: 0, y: 0 },
      { i: 2, state: 0, x: 500, y: 0 },
      { i: 3, state: 0, x: 100, y: 0, market: 7 }
    ]);
    const candidates: ShipyardCandidate[] = [
      { burgId: 1, forestRatio: 0.5 },
      { burgId: 2, forestRatio: 0.5 }
    ];
    const keels: ShipbuildingKeelViabilityRequest[] = [];
    const tick = (years: number) =>
      runShipyardTick(candidates, burgs, [], years, noSkill, undefined, undefined, undefined, new Map(), request =>
        keels.push(request)
      );
    orderMerchantHull(7, 3);
    tick(yearsFor(4));
    expect(keels.map(keel => [keel.source, keel.yardBurgId, keel.portBurgId])).toEqual([
      ["order", 1, 3],
      ["own", 2, 2]
    ]);
    // The ordered hull is the only one for port 3, so no other hull stands to take its cargo.
    expect(keels[0].pendingSlots).toBe(0);
    expect(keels[0].classes.map(shipClass => shipClass.id)).toEqual(["sloop"]);
    // The order and yard 2's hull go on without a new notice; yard 1's own keel and yard 2's next one are laid.
    tick(yearsFor(16));
    expect(keels.slice(2).map(keel => [keel.source, keel.yardBurgId, keel.portBurgId])).toEqual([
      ["own", 1, 1],
      ["own", 2, 2]
    ]);
  });

  describe("with the viability check on (shipbuilding-viability.md §9.7)", () => {
    beforeEach(() => setShipyardViabilityCheckEnabled(true));
    afterEach(() => setShipyardViabilityCheckEnabled(false));

    const yard = () => ({
      burgs: makeBurgs([
        { i: 1, state: 0, x: 0, y: 0, market: 5 },
        { i: 2, state: 0, x: 100, y: 0, market: 7 }
      ]),
      candidates: [{ burgId: 1, forestRatio: 0.5 }] as ShipyardCandidate[]
    });
    const tick = (
      { burgs, candidates }: ReturnType<typeof yard>,
      years: number,
      answer: (request: ShipbuildingKeelViabilityRequest) => ShipbuildingKeelViabilityRequest["result"]
    ) =>
      runShipyardTick(candidates, burgs, [], years, noSkill, undefined, undefined, undefined, new Map(), request => {
        request.result = answer(request);
      });

    it("lays no hull that would not pay back, and withdraws the order it was for", () => {
      const world = yard();
      orderMerchantHull(7, 2);
      const asked: string[] = [];
      tick(world, yearsFor(20), request => {
        asked.push(request.source);
        return { viable: false };
      });
      expect(getHulls()).toHaveLength(0);
      expect(getQueueEntry(1)?.progress ?? 0).toBe(0);
      expect(getShipbuildingRuntimeState().merchantHullOrders?.[7]).toBeUndefined();
      expect(asked).toContain("order");
      expect(asked).toContain("own");
    });

    it("builds the class Economy finds pays back soonest, and lays down without Economy", () => {
      const world = yard();
      tick(world, yearsFor(10), () => ({ viable: true, shipClassId: "sloop" }));
      expect(getHulls().map(hull => hull.shipClassId)).toEqual(["sloop"]);
      // No answer (Economy off): the yard builds as before.
      tick(world, yearsFor(10), () => undefined);
      expect(getHulls()).toHaveLength(2);
    });

    it("weighs a keel once while it waits for its first materials (§10.4)", () => {
      const { burgs, candidates } = yard();
      const asked: string[] = [];
      let materials: "insufficientMaterials" | "fulfilled" = "insufficientMaterials";
      const run = (years: number) =>
        runShipyardTick(
          candidates,
          burgs,
          [],
          years,
          noSkill,
          () => (materials === "fulfilled" ? { status: "fulfilled" } : { status: materials, missing: { Wood: 1 } }),
          undefined,
          undefined,
          new Map(),
          request => {
            // While it waits, only whether its materials reach the yard is asked (shipyard-nails-supply.md §3 option D).
            asked.push(request.reachOnly ? "reach" : request.source);
            request.result = { viable: true, shipClassId: "sloop" };
          }
        );
      run(yearsFor(2.5));
      run(yearsFor(2.5));
      expect(asked).toEqual(["own", "reach"]);
      expect(getQueueEntry(1)).toMatchObject({ progress: 0, approvedKeelClassId: "sloop" });
      materials = "fulfilled";
      run(yearsFor(2.5));
      // Its earnings are weighed once; the reach is asked again each time it had waited.
      expect(asked).toEqual(["own", "reach", "reach"]);
      expect(getQueueEntry(1)?.progress).toBeGreaterThan(0);
      expect(getQueueEntry(1)?.approvedKeelClassId).toBeUndefined();
    });

    it("gives up a keel waiting for materials that do not reach its yard (shipyard-nails-supply.md §3 option D)", () => {
      const { burgs, candidates } = yard();
      const drawn: number[] = [];
      let reaches = true;
      const run = () =>
        runShipyardTick(
          candidates,
          burgs,
          [],
          yearsFor(2.5),
          noSkill,
          request => {
            drawn.push(request.workPoints);
            return { status: "insufficientMaterials", missing: { Nails: 2.75 } };
          },
          undefined,
          undefined,
          new Map(),
          request => {
            request.result =
              request.reachOnly && !reaches
                ? { viable: false, unreachable: ["Nails"] }
                : { viable: true, shipClassId: "sloop" };
          }
        );
      run();
      expect(getQueueEntry(1)).toMatchObject({
        progress: 0,
        approvedKeelClassId: "sloop",
        blockedReason: "insufficientMaterials"
      });
      reaches = false;
      run();
      // Refused before drawing: no second request, no approval kept, no longer waiting for materials.
      expect(drawn).toHaveLength(1);
      expect(getQueueEntry(1)?.approvedKeelClassId).toBeUndefined();
      expect(getQueueEntry(1)?.blockedReason).toBeUndefined();
    });
  });

  it("drains every hull completed within a single large tick, not just one", () => {
    const burgs = makeBurgs([{ i: 1, state: 0 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

    // 45 points -> floor(45/10) = 4 sloops, 5 leftover (two 2.5-point material draws)
    runShipyardTick(candidates, burgs, [], yearsFor(45), noSkill);

    expect(getCompletedHulls("market", 1, "sloop")).toBe(4);
    expect(getQueueEntry(1)?.progress).toBeCloseTo(5, 9);
  });

  it("only advances work batches whose materials Economy fulfills, and preserves the attempted work points across the failure", () => {
    const burgs = makeBurgs([{ i: 1, state: 0, market: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const requests: number[] = [];

    runShipyardTick(candidates, burgs, [], yearsFor(2.5), noSkill, request => {
      requests.push(request.workPoints);
      return { status: "insufficientMaterials", missing: { Wood: 0.1 } };
    });

    expect(getQueueEntry(1)).toMatchObject({ progress: 0, blockedReason: "insufficientMaterials" });
    expect(getQueueEntry(1)?.pendingWorkPoints).toBeCloseTo(2.5, 9);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toBeCloseTo(2.5, 9);

    // The failed attempt's 2.5 carries over on top of this tick's own 5 build points,
    // so all 7.5 accumulated work points clear once materials become available — not just the new tick's 5.
    runShipyardTick(candidates, burgs, [], yearsFor(5), noSkill, () => ({ status: "fulfilled" }));

    expect(getQueueEntry(1)?.progress).toBeCloseTo(7.5, 9);
    expect(getQueueEntry(1)?.blockedReason).toBeUndefined();
  });

  it("does not force a state-owned shipyard to reaccumulate a full MATERIAL_REQUEST_WORK_POINTS threshold from zero after one bad day", () => {
    // Mirrors real daily Advance Time: the yearly build points accrued over ~1/365.2425 of a year
    // per tick. Reaching the 2.5-point request threshold from zero takes about a month at the
    // default rate; before the fix, one failed attempt at that threshold reset the accumulator and
    // forced another month's wait, although materials were missing on that one day only.
    const oneDay = 1 / 365.2425;
    const daysBelowThreshold = Math.ceil(2.5 / (DEFAULT_SHIPYARD_BUILD_POINTS_PER_YEAR * oneDay)) - 1;
    const burgs = makeBurgs([{ i: 1, state: 0, market: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

    for (let day = 0; day < daysBelowThreshold; day++) {
      runShipyardTick(candidates, burgs, [], oneDay, noSkill, () => ({ status: "fulfilled" }));
    }
    // These days accumulate just under the 2.5 request threshold — no request attempted yet.
    expect(getQueueEntry(1)?.progress).toBe(0);
    expect(getQueueEntry(1)?.blockedReason).toBeUndefined();

    // The day the threshold is finally crossed, materials happen to be unavailable.
    runShipyardTick(candidates, burgs, [], oneDay, noSkill, () => ({ status: "insufficientMaterials", missing: {} }));
    expect(getQueueEntry(1)).toMatchObject({ progress: 0, blockedReason: "insufficientMaterials" });

    // Materials arrive the very next day — this must succeed immediately, not a month later.
    runShipyardTick(candidates, burgs, [], oneDay, noSkill, () => ({ status: "fulfilled" }));
    expect(getQueueEntry(1)?.progress).toBeGreaterThan(0);
  });

  it("reports what each state-owned hull on the slip has still to draw, and no merchant hull", () => {
    const burgs = makeBurgs([
      { i: 1, state: 1, capital: 1, market: 2 },
      { i: 2, state: 1, market: 2 }
    ]);
    const candidates: ShipyardCandidate[] = [
      { burgId: 1, forestRatio: 0.5 },
      { burgId: 2, forestRatio: 0.5 }
    ];

    runShipyardTick(candidates, burgs, [], yearsFor(5), noSkill, () => ({ status: "fulfilled" })); // 5 of the sloop's 10 points

    const [outlook, ...others] = getStateHullMaterialOutlook(candidates, burgs);
    expect(others).toEqual([]);
    expect(outlook).toMatchObject({
      burgId: 1,
      stateId: 1,
      destinationMarketId: 2,
      shipClassId: "sloop",
      hullWorkPoints: 10,
      hullMaterials: { Wood: 12, Nails: 11, Sails: 1, Ropes: 1.7, Tar: 1 },
      workPointsPerYear: DEFAULT_SHIPYARD_BUILD_POINTS_PER_YEAR
    });
    expect(outlook.remainingWorkPoints).toBeCloseTo(5, 9);
    expect(outlook.remainingMaterials.Wood).toBeCloseTo(6, 9);
    expect(outlook.remainingMaterials.Nails).toBeCloseTo(5.5, 9);
    expect(outlook.remainingMaterials.Sails).toBeCloseTo(0.5, 9);
    expect(outlook.remainingMaterials.Ropes).toBeCloseTo(0.85, 9);
    expect(outlook.remainingMaterials.Tar).toBeCloseTo(0.5, 9);
  });

  describe("getYardMaterialOutlook (merchant-yard-material-supply.md §4)", () => {
    it("counts a free city's yard whose first draw failed, up to three months of its work", () => {
      const burgs = makeBurgs([{ i: 1, state: 0, market: 1 }]);
      const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5, loggingCellId: 9 }];
      runShipyardTick(candidates, burgs, [], yearsFor(2.5), noSkill, () => ({
        status: "insufficientMaterials",
        missing: { Tar: 0.25 }
      }));
      expect(getQueueEntry(1)?.progress).toBe(0);

      const [yard, ...others] = getYardMaterialOutlook(candidates, burgs);
      expect(others).toEqual([]);
      expect(yard).toMatchObject({ burgId: 1, stateId: 0, marketId: 1, timberCellId: 9 });
      // Three months at the default rate: 7.5 of the sloop's 10 points.
      expect(yard.workPoints).toBeCloseTo(DEFAULT_SHIPYARD_BUILD_POINTS_PER_YEAR / 4, 9);
      expect(yard.materials.Ropes).toBeCloseTo((DEFAULT_SHIPYARD_BUILD_POINTS_PER_YEAR / 4) * 0.17, 9);
    });

    it("does not count work banked before the keel is weighed as settled", () => {
      const burgs = makeBurgs([{ i: 1, state: 0, market: 1 }]);
      const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5, loggingCellId: 9 }];
      const queue = { shipClassId: "sloop", owner: "market" as const, progress: 0, pendingWorkPoints: 2 };
      getShipbuildingRuntimeState().queues[1] = queue;
      const [banked] = getYardMaterialOutlook(candidates, burgs);
      expect(banked.workPoints).toBeGreaterThan(0);
      expect(banked.settledWorkPoints).toBe(0);
      expect(banked.settledMaterials?.Ropes).toBe(0);

      getShipbuildingRuntimeState().queues[1] = { ...queue, approvedKeelClassId: "sloop" };
      const [approved] = getYardMaterialOutlook(candidates, burgs);
      expect(approved.settledWorkPoints).toBe(approved.workPoints);
      expect(approved.settledMaterials).toEqual(approved.materials);
    });

    it("shares one window between a market's order and the yard's own queue, in that order", () => {
      const burgs = makeBurgs([
        { i: 1, state: 0, x: 0, y: 0, market: 1 },
        { i: 2, state: 0, x: 100, y: 0, market: 7 }
      ]);
      const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5, loggingCellId: 9 }];
      orderMerchantHull(7, 2);
      const runtime = getShipbuildingRuntimeState();
      runtime.merchantHullOrders![7].build = {
        shipClassId: "sloop",
        owner: "market",
        progress: 8,
        pendingWorkPoints: 0,
        yardBurgId: 1
      };
      runtime.queues[1] = { shipClassId: "sloop", owner: "market", progress: 9, pendingWorkPoints: 0 };

      // 2 points left on the order and 1 on the yard's own hull: 3 in all, not a window each.
      const [yard] = getYardMaterialOutlook(candidates, burgs);
      expect(yard.workPoints).toBeCloseTo(3, 9);
      expect(yard.materials.Wood).toBeCloseTo(3.6, 9);
    });

    it("leaves out a state-owned hull and a yard with nothing laid down", () => {
      const burgs = makeBurgs([
        { i: 1, state: 1, capital: 1, market: 1 },
        { i: 2, state: 1, market: 2 }
      ]);
      const candidates: ShipyardCandidate[] = [
        { burgId: 1, forestRatio: 0.5, loggingCellId: 9 },
        { burgId: 2, forestRatio: 0.5, loggingCellId: 9 }
      ];
      const runtime = getShipbuildingRuntimeState();
      runtime.queues[1] = { shipClassId: "sloop", owner: "state", progress: 5, pendingWorkPoints: 0 };
      runtime.queues[2] = { shipClassId: "sloop", owner: "market", progress: 0, pendingWorkPoints: 0 };

      expect(getYardMaterialOutlook(candidates, burgs)).toEqual([]);
    });
  });

  it("requests exactly one Sloop recipe over its full construction progress", () => {
    const burgs = makeBurgs([{ i: 1, state: 0, market: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const consumed = { Wood: 0, Nails: 0, Sails: 0, Ropes: 0, Tar: 0 };

    runShipyardTick(candidates, burgs, [], yearsFor(10), noSkill, request => {
      for (const material of Object.keys(consumed) as Array<keyof typeof consumed>) {
        consumed[material] += request.materials[material];
      }
      return { status: "fulfilled" };
    });

    expect(consumed.Wood).toBeCloseTo(12, 10);
    expect(consumed.Nails).toBeCloseTo(11, 10);
    expect(consumed.Sails).toBeCloseTo(1, 10);
    expect(consumed.Ropes).toBeCloseTo(1.7, 10);
    expect(consumed.Tar).toBeCloseTo(1, 10);
    expect(getCompletedHulls("market", 1, "sloop")).toBe(1);
  });

  it("upgrades a state's queue to caravel once tech points clear the threshold", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    unlockOceanGoingHulls(1, "demonstrated");

    // 1 shipyard * 1 point/year * 60 years = 60 tech points >= 50 required for caravel
    runShipyardTick(candidates, burgs, [], 60, noSkill);

    expect(getStateTechPoints(1)).toBe(60);
    expect(getQueueEntry(1)?.shipClassId).toBe("caravel");
  });

  it("finishes a hull in the class it was laid down in and builds the next one in the newer class", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

    runShipyardTick(candidates, burgs, [], yearsFor(2.5), noSkill); // 2.5 points of a sloop
    expect(getQueueEntry(1)?.shipClassId).toBe("sloop");
    expect(getQueueEntry(1)?.progress).toBeCloseTo(2.5, 9);

    unlockOceanGoingHulls(1, "demonstrated");
    getShipbuildingRuntimeState().stateTechPoints[1] = 60; // caravel unlocked
    runShipyardTick(candidates, burgs, [], yearsFor(2.5), noSkill);
    expect(getQueueEntry(1)?.shipClassId).toBe("sloop");
    expect(getQueueEntry(1)?.progress).toBeCloseTo(5, 9);

    runShipyardTick(candidates, burgs, [], yearsFor(5), noSkill); // the sloop's last 5 points
    expect(getCompletedHulls("state", 1, "sloop")).toBe(1);
    expect(getQueueEntry(1)).toMatchObject({ shipClassId: "caravel", progress: 0 });
  });

  it("turns only a market queue's unused capacity into a port-limited generic ship stock", () => {
    const burgs = makeBurgs([{ i: 1, state: 0, market: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const portCapacity: ReadonlyMap<number, PortCapacity> = new Map([[1, { small: 1, medium: 1, large: 0 }]]);
    const stock = { Sloop: 0, Caravel: 0, Galleon: 0 };
    const completed: string[] = [];

    const requestMaterials = ({ owner }: { owner: string }) =>
      owner === "market"
        ? { status: "insufficientMaterials" as const, missing: { Wood: 0.1 } }
        : { status: "fulfilled" as const };
    const getShipStock = () => ({ ...stock });
    const addShipStock = (_burgId: number, _marketId: number, shipClassId: string) => {
      completed.push(shipClassId);
      stock[shipClassId === "sloop" ? "Sloop" : shipClassId === "caravel" ? "Caravel" : "Galleon"]++;
      return true;
    };

    runShipyardTick(
      candidates,
      burgs,
      [],
      yearsFor(10),
      noSkill,
      requestMaterials,
      getShipStock,
      addShipStock,
      portCapacity
    );
    runShipyardTick(
      candidates,
      burgs,
      [],
      yearsFor(2.5),
      noSkill,
      requestMaterials,
      getShipStock,
      addShipStock,
      portCapacity
    );

    expect(completed).toEqual(["sloop"]);
    expect(stock).toEqual({ Sloop: 1, Caravel: 0, Galleon: 0 });
    expect(getHullsAtBurg(1)).toEqual([]);
    expect(getCompletedHulls("market", 1, "sloop")).toBe(0);
  });

  it("never starts the surplus stream at a state-owned shipyard", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 1, market: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const completed: string[] = [];

    runShipyardTick(
      candidates,
      burgs,
      [],
      5,
      noSkill,
      ({ owner }) => (owner === "market" ? { status: "insufficientMaterials", missing: {} } : { status: "fulfilled" }),
      () => ({ Sloop: 0, Caravel: 0, Galleon: 0 }),
      (_burgId, _marketId, shipClassId) => {
        completed.push(shipClassId);
        return true;
      },
      new Map([[1, { small: 99, medium: 99, large: 99 }]])
    );

    expect(completed).toEqual([]);
  });

  it("keeps a berth for a hull at sea from its home port (shipyard-build-speed.md §5.2)", () => {
    onTestFinished(startTestWar(1));
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 1, market: 1 }]);
    const states = makeStates([{ i: 1, diplomacy: ["Enemy"] }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const capacity = new Map([[1, { small: 1, medium: 1, large: 0 }]]);
    const completed: string[] = [];
    const getShipStock = () => ({ Sloop: 0, Caravel: 0, Galleon: 0 });
    const addShipStock = (_burgId: number, _marketId: number, shipClassId: string) => {
      completed.push(shipClassId);
      return true;
    };

    // Build a docked state hull first, then make this same burg an ordinary market yard.
    runShipyardTick(candidates, burgs, states, yearsFor(10), noSkill);
    expect(getHullsAtBurg(1)[0]?.status).toBe("docked");
    burgs[1].capital = 0;

    runShipyardTick(
      candidates,
      burgs,
      states,
      yearsFor(10),
      noSkill,
      ({ owner }) => (owner === "market" ? { status: "insufficientMaterials", missing: {} } : { status: "fulfilled" }),
      getShipStock,
      addShipStock,
      capacity
    );
    expect(completed).toEqual([]);

    // At sea she still holds her berth; it frees only when she no longer calls the port home.
    setHullStatus(getHullsAtBurg(1)[0].id, "voyage");
    runShipyardTick(
      candidates,
      burgs,
      states,
      yearsFor(10),
      noSkill,
      ({ owner }) => (owner === "market" ? { status: "insufficientMaterials", missing: {} } : { status: "fulfilled" }),
      getShipStock,
      addShipStock,
      capacity
    );
    runShipyardTick(
      candidates,
      burgs,
      states,
      yearsFor(2.5),
      noSkill,
      ({ owner }) => (owner === "market" ? { status: "insufficientMaterials", missing: {} } : { status: "fulfilled" }),
      getShipStock,
      addShipStock,
      capacity
    );
    expect(completed).toEqual([]);

    delete getShipbuildingRuntimeState().hulls[getHullsAtBurg(1)[0].id];
    runShipyardTick(
      candidates,
      burgs,
      states,
      yearsFor(20),
      noSkill,
      ({ owner }) => (owner === "market" ? { status: "insufficientMaterials", missing: {} } : { status: "fulfilled" }),
      getShipStock,
      addShipStock,
      capacity
    );

    expect(completed).toEqual(["sloop"]);
  });

  it("uses one Caravel stock slot when unlocked, then returns to Sloop instead of producing Galleons", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, market: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const capacity = new Map([[1, { small: 2, medium: 1, large: 1 }]]);
    const stock = { Sloop: 1, Caravel: 0, Galleon: 0 };
    const completed: string[] = [];
    const requestMaterials = ({ owner }: { owner: string }) =>
      owner === "market" ? { status: "insufficientMaterials" as const, missing: {} } : { status: "fulfilled" as const };
    const getShipStock = () => ({ ...stock });
    const addShipStock = (_burgId: number, _marketId: number, shipClassId: string) => {
      completed.push(shipClassId);
      stock[shipClassId === "sloop" ? "Sloop" : shipClassId === "caravel" ? "Caravel" : "Galleon"]++;
      return true;
    };

    // Tech points + technology-graph gate (oceanGoingHulls demonstrated) unlock Caravel.
    // Keep market main-queue materials dry so we do not fill berths with idle hulls (P1)
    // before the surplus stream is exercised.
    unlockOceanGoingHulls(1, "demonstrated");
    runShipyardTick(candidates, burgs, [], 50, noSkill, requestMaterials);
    runShipyardTick(
      candidates,
      burgs,
      [],
      yearsFor(25),
      noSkill,
      requestMaterials,
      getShipStock,
      addShipStock,
      capacity
    );
    runShipyardTick(
      candidates,
      burgs,
      [],
      yearsFor(5),
      noSkill,
      requestMaterials,
      getShipStock,
      addShipStock,
      capacity
    );
    expect(completed).toEqual(["caravel"]);

    runShipyardTick(
      candidates,
      burgs,
      [],
      yearsFor(10),
      noSkill,
      requestMaterials,
      getShipStock,
      addShipStock,
      capacity
    );
    runShipyardTick(
      candidates,
      burgs,
      [],
      yearsFor(2.5),
      noSkill,
      requestMaterials,
      getShipStock,
      addShipStock,
      capacity
    );

    expect(completed).toEqual(["caravel", "sloop"]);
    expect(completed).not.toContain("galleon");
  });

  it("finishes a partially built surplus hull's class even if the heuristic would switch mid-build", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, market: 1 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const capacity = new Map([[1, { small: 5, medium: 5, large: 5 }]]);
    const completed: string[] = [];
    const requestMaterials = ({ owner }: { owner: string }) =>
      owner === "market" ? { status: "insufficientMaterials" as const, missing: {} } : { status: "fulfilled" as const };
    const addShipStock = (_burgId: number, _marketId: number, shipClassId: string) => {
      completed.push(shipClassId);
      return true;
    };

    // Sink half a Sloop's worth of progress (and materials) while Caravel is still locked.
    // Market materials stay dry so the main queue does not park idle hulls in the berths.
    runShipyardTick(candidates, burgs, [], 1, noSkill, requestMaterials); // tech warm-up
    runShipyardTick(
      candidates,
      burgs,
      [],
      yearsFor(5.5),
      noSkill,
      requestMaterials,
      () => ({ Sloop: 0, Caravel: 0, Galleon: 0 }),
      addShipStock,
      capacity
    );
    expect(completed).toEqual([]);

    // Cross the Caravel tech threshold via a plain (non-surplus) tick, then report a Sloop
    // already in stock (e.g. imported by trade) — exactly the condition that would otherwise
    // make the heuristic switch the in-progress hull to Caravel.
    runShipyardTick(candidates, burgs, [], 50, noSkill, requestMaterials);
    runShipyardTick(
      candidates,
      burgs,
      [],
      yearsFor(5.5),
      noSkill,
      requestMaterials,
      () => ({ Sloop: 1, Caravel: 0, Galleon: 0 }),
      addShipStock,
      capacity
    );

    // The half-finished hull must complete as the Sloop it was started as, not be silently
    // reset into a fresh, still-incomplete Caravel that throws away the materials already spent.
    expect(completed).toEqual(["sloop"]);
  });

  it("boosts tech point accumulation with the state ruler's shipbuilding knowledge", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 1 }]);
    const states = makeStates([{ i: 1, rulerId: 42 }]);
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const engineering100: GetEffectiveSkillFn = (characterId, skill) =>
      characterId === 42 && skill === "engineering.shipbuilding" ? 100 : 0;

    // 1 shipyard * 1 point/year * 10 years * (1 + 100/100) = 20, vs. 10 with no bonus
    runShipyardTick(candidates, burgs, states, 10, engineering100);

    expect(getStateTechPoints(1)).toBe(20);
  });

  it("applies no bonus when the state has no ruler (rulerId unset)", () => {
    const burgs = makeBurgs([{ i: 1, state: 1, capital: 1 }]);
    const states = makeStates([{ i: 1 }]); // no rulerId
    const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
    const engineering100: GetEffectiveSkillFn = () => 100;

    runShipyardTick(candidates, burgs, states, 10, engineering100);

    expect(getStateTechPoints(1)).toBe(10);
  });

  describe("hull lifecycle (docs/plan/ships.md 航海訓練・偽装通商・諜報)", () => {
    it("berths a peacetime-completed market hull idle at home (finite fleet P1)", () => {
      const burgs = makeBurgs([{ i: 1, state: 0 }]);
      const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

      runShipyardTick(candidates, burgs, [], yearsFor(10), noSkill);

      const hulls = getHullsAtBurg(1);
      expect(hulls).toHaveLength(1);
      expect(hulls[0]).toMatchObject({
        owner: "market",
        ownerId: 1,
        homeBurgId: 1,
        status: "docked",
        duty: "idle",
        currentBurgId: 1
      });
    });

    it("launches a peacetime-completed state hull on patrol voyage", () => {
      const burgs = makeBurgs([{ i: 1, state: 1, capital: 1 }]);
      const states = makeStates([{ i: 1, diplomacy: [] }]);
      const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

      runShipyardTick(candidates, burgs, states, yearsFor(10), noSkill);

      expect(getHullsAtBurg(1)[0]).toMatchObject({
        owner: "state",
        ownerId: 1,
        status: "voyage",
        duty: "patrol"
      });
    });

    it("keeps a wartime-completed state hull docked/mobilized", () => {
      onTestFinished(startTestWar(1));
      const burgs = makeBurgs([{ i: 1, state: 1, capital: 1 }]);
      const states = makeStates([{ i: 1, diplomacy: ["Neutral", "Enemy"] }]);
      const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];

      runShipyardTick(candidates, burgs, states, yearsFor(10), noSkill);

      expect(getHullsAtBurg(1)[0]).toMatchObject({ owner: "state", status: "docked" });
    });

    it("isStateAtWar is true only while a war progresses, not for an Enemy relation alone", () => {
      const states = makeStates([
        { i: 1, diplomacy: ["Neutral", "Ally"] },
        { i: 2, diplomacy: ["Neutral", "Enemy"] }
      ]);

      expect(isStateAtWar(2, states)).toBe(false);
      onTestFinished(startTestWar(1));
      expect(isStateAtWar(1, states)).toBe(true);
    });
  });

  // New-map initial-stock warm-up input (docs/plan/shipbuilding-industrial-policy.md §4.6).
  describe("getInitialStateOwnedDemand", () => {
    // Three sloops a year at the default 30 points.
    const sloopDemand = { Wood: 36, Nails: 33, Sails: 3, Ropes: 1.7 * 3, Tar: 3 };

    it("returns nothing for an empty candidate list", () => {
      expect(getInitialStateOwnedDemand([], [])).toEqual([]);
    });

    it("includes only state-owned (capital/citadel) shipyards, not ordinary market-owned ports", () => {
      const burgs = makeBurgs([
        { i: 1, state: 1, capital: 1, market: 10 },
        { i: 2, state: 1, capital: 0, citadel: 0, market: 10 }
      ]);
      const candidates: ShipyardCandidate[] = [
        { burgId: 1, forestRatio: 0.5 },
        { burgId: 2, forestRatio: 0.5 }
      ];

      const demands = getInitialStateOwnedDemand(candidates, burgs);

      expect(demands).toEqual([
        { source: "shipbuilding", stateId: 1, destinationMarketId: 10, annualMaterials: sloopDemand }
      ]);
    });

    it("sums multiple state-owned shipyards that share the same (state, market) pair", () => {
      const burgs = makeBurgs([
        { i: 1, state: 1, capital: 1, market: 10 },
        { i: 2, state: 1, capital: 0, citadel: 1, market: 10 }
      ]);
      const candidates: ShipyardCandidate[] = [
        { burgId: 1, forestRatio: 0.5 },
        { burgId: 2, forestRatio: 0.5 }
      ];

      const demands = getInitialStateOwnedDemand(candidates, burgs);

      expect(demands).toEqual([
        {
          source: "shipbuilding",
          stateId: 1,
          destinationMarketId: 10,
          annualMaterials: { Wood: 72, Nails: 66, Sails: 6, Ropes: 1.7 * 3 * 2, Tar: 6 }
        }
      ]);
    });

    it("keeps separate entries for different (state, market) pairs", () => {
      const burgs = makeBurgs([
        { i: 1, state: 1, capital: 1, market: 10 },
        { i: 2, state: 2, capital: 1, market: 20 }
      ]);
      const candidates: ShipyardCandidate[] = [
        { burgId: 1, forestRatio: 0.5 },
        { burgId: 2, forestRatio: 0.5 }
      ];

      const demands = getInitialStateOwnedDemand(candidates, burgs);

      expect(demands).toHaveLength(2);
      expect(demands).toEqual(
        expect.arrayContaining([
          { source: "shipbuilding", stateId: 1, destinationMarketId: 10, annualMaterials: sloopDemand },
          { source: "shipbuilding", stateId: 2, destinationMarketId: 20, annualMaterials: sloopDemand }
        ])
      );
    });

    it("skips a candidate with no market or no state, even if otherwise state-owned", () => {
      const burgs = makeBurgs([
        { i: 1, state: 1, capital: 1 }, // no market assigned yet
        { i: 2, state: 0, capital: 1, market: 20 } // stateless (free city)
      ]);
      const candidates: ShipyardCandidate[] = [
        { burgId: 1, forestRatio: 0.5 },
        { burgId: 2, forestRatio: 0.5 }
      ];

      expect(getInitialStateOwnedDemand(candidates, burgs)).toEqual([]);
    });
  });

  describe("State fleet target (shipyard-build-speed.md §5.1)", () => {
    const stateHulls = () => getHulls().filter(hull => hull.owner === "state");

    it("stops a State yard at its target, turns its work to an order, and builds again when a hull is lost", () => {
      const burgs = makeBurgs([
        { i: 1, state: 1, capital: 1, market: 1 },
        { i: 2, state: 1, market: 2, x: 5 }
      ]);
      const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
      getShipbuildingRuntimeState().stateFleetTargets = { 1: 1 };

      runShipyardTick(candidates, burgs, [], yearsFor(10), noSkill);
      expect(stateHulls()).toHaveLength(1);
      expect(getQueueEntry(1)).toMatchObject({ progress: 0, pendingWorkPoints: 0 });

      orderMerchantHull(2, 2);
      runShipyardTick(candidates, burgs, [], yearsFor(10), noSkill);
      expect(stateHulls()).toHaveLength(1);
      expect(getHulls().filter(hull => hull.owner === "market")).toMatchObject([{ homeBurgId: 2, ownerId: 1 }]);

      delete getShipbuildingRuntimeState().hulls[stateHulls()[0].id];
      runShipyardTick(candidates, burgs, [], yearsFor(5), noSkill);
      expect(getQueueEntry(1)?.progress).toBeCloseTo(5, 9);
    });

    it("counts the hulls laid down at the State's other yards", () => {
      const burgs = makeBurgs([
        { i: 1, state: 1, capital: 1, market: 1 },
        { i: 2, state: 1, citadel: 1, market: 2 }
      ]);
      const candidates: ShipyardCandidate[] = [
        { burgId: 1, forestRatio: 0.5 },
        { burgId: 2, forestRatio: 0.5 }
      ];
      getShipbuildingRuntimeState().stateFleetTargets = { 1: 1 };

      runShipyardTick(candidates, burgs, [], yearsFor(1), noSkill);
      expect(getQueueEntry(1)?.pendingWorkPoints).toBeCloseTo(1, 9);
      expect(getQueueEntry(2)).toMatchObject({ progress: 0, pendingWorkPoints: 0 });
    });

    it("leaves an order with the yard that laid it down when a nearer yard falls idle", () => {
      const burgs = makeBurgs([
        { i: 1, state: 0, market: 1, x: 10 },
        { i: 2, state: 1, capital: 1, market: 2, x: 0 },
        { i: 3, state: 0, market: 3, x: 0 }
      ]);
      const candidates: ShipyardCandidate[] = [
        { burgId: 1, forestRatio: 0.5 },
        { burgId: 2, forestRatio: 0.5 }
      ];
      const runtime = getShipbuildingRuntimeState();
      runtime.stateFleetTargets = { 1: 5 };
      orderMerchantHull(3, 3);

      runShipyardTick(candidates, burgs, [], yearsFor(5), noSkill);
      expect(runtime.merchantHullOrders?.[3].build).toMatchObject({ yardBurgId: 1, progress: 5 });

      runtime.stateFleetTargets = { 1: 0 };
      runtime.queues[2] = { shipClassId: "sloop", owner: "state", progress: 0, pendingWorkPoints: 0 };
      runShipyardTick(candidates, burgs, [], yearsFor(5), noSkill);
      expect(getHullsAtBurg(3)).toMatchObject([{ owner: "market", ownerId: 1 }]);
    });

    it("gives an older save the State hulls it holds and a new State the generation rule's", () => {
      const burgs = makeBurgs([
        { i: 1, state: 1, capital: 1, market: 1 },
        { i: 2, state: 2, capital: 1, market: 2 }
      ]);
      const states = makeStates([{ i: 1 }, { i: 2 }]);
      const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
      runShipyardTick(candidates, burgs, states, yearsFor(10), noSkill);
      const runtime = getShipbuildingRuntimeState();
      runtime.stateFleetTargets = undefined;

      ensureStateFleetTargets(candidates, burgs, states, () => ({}));
      expect(runtime.stateFleetTargets).toEqual({ 1: 1, 2: 0 });

      delete runtime.stateFleetTargets![2];
      ensureStateFleetTargets([...candidates, { burgId: 2, forestRatio: 0.5 }], burgs, states, ids =>
        Object.fromEntries(ids.map(id => [id, 4]))
      );
      expect(runtime.stateFleetTargets).toEqual({ 1: 1, 2: 4 });
    });
  });

  describe("merchant yard's own queue (shipyard-build-speed.md §5.2)", () => {
    it("builds the largest class its port can berth and waits for a berth, counting hulls at sea", () => {
      const burgs = makeBurgs([{ i: 1, state: 1, market: 1 }]);
      const candidates: ShipyardCandidate[] = [{ burgId: 1, forestRatio: 0.5 }];
      unlockOceanGoingHulls(1, "demonstrated");
      getShipbuildingRuntimeState().stateTechPoints[1] = 60; // caravel unlocked
      const capacity = new Map([[1, { small: 1, medium: 0, large: 0 }]]);

      runShipyardTick(candidates, burgs, [], yearsFor(1), noSkill, undefined, undefined, undefined, capacity);
      expect(getQueueEntry(1)).toMatchObject({ shipClassId: "sloop", pendingWorkPoints: 1 });

      runShipyardTick(candidates, burgs, [], yearsFor(9), noSkill, undefined, undefined, undefined, capacity);
      const [hull] = getHullsAtBurg(1);
      setHullStatus(hull.id, "voyage");
      runShipyardTick(candidates, burgs, [], yearsFor(5), noSkill, undefined, undefined, undefined, capacity);
      expect(getHullsAtBurg(1)).toHaveLength(1);
      expect(getQueueEntry(1)).toMatchObject({ progress: 0, pendingWorkPoints: 0 });
    });
  });

  describe("State yards' outlook and first stock (shipyard-build-speed.md §5.4)", () => {
    const burgs = makeBurgs([
      { i: 1, state: 1, capital: 1, market: 1 },
      { i: 2, state: 1, citadel: 1, market: 2 }
    ]);
    const candidates: ShipyardCandidate[] = [
      { burgId: 1, forestRatio: 0.5 },
      { burgId: 2, forestRatio: 0.5 }
    ];

    it("leaves out a yard with no hull laid down once its State has its fleet", () => {
      getShipbuildingRuntimeState().stateFleetTargets = { 1: 1 };
      runShipyardTick(candidates, burgs, [], yearsFor(1), noSkill);
      expect(getStateHullMaterialOutlook(candidates, burgs)).toMatchObject([{ burgId: 1, nextHullsAllowed: 0 }]);
    });

    it("shares the hulls still to lay down between the State's yards", () => {
      getShipbuildingRuntimeState().stateFleetTargets = { 1: 3 };
      runShipyardTick(candidates, burgs, [], yearsFor(1), noSkill);
      expect(getStateHullMaterialOutlook(candidates, burgs).map(hull => hull.nextHullsAllowed)).toEqual([1, 0]);
    });

    it("stocks only for the hulls the State still has to build", () => {
      getShipbuildingRuntimeState().stateFleetTargets = { 1: 1 };
      expect(getInitialStateOwnedDemand(candidates, burgs)).toMatchObject([
        { destinationMarketId: 1, maxMaterials: { Wood: 12, Nails: 11, Sails: 1, Ropes: 1.7, Tar: 1 } }
      ]);

      getShipbuildingRuntimeState().stateFleetTargets = { 1: 0 };
      expect(getInitialStateOwnedDemand(candidates, burgs)).toEqual([]);
    });
  });
});
