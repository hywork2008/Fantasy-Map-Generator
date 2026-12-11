import { describe, expect, it } from "vitest";
import { createRoster } from "./model";
import { resolveRegionOrganizationScope, resolveRegionRosterContext } from "./regionScope";
import { putOrganization } from "./runtime";

describe("regionScope", () => {
  const buildFixture = () => {
    const roster = createRoster("region-seed", 1000);
    putOrganization(roster, { id: "state:1", name: "Kingdom A", stateId: 1 });
    putOrganization(roster, { id: "state:2", name: "Duchy B", stateId: 2 });
    putOrganization(roster, { id: "holding:10", name: "Border March", stateId: 1, parentId: "state:1" });
    putOrganization(roster, { id: "holding:11", name: "Co-Holder Baron", stateId: 1, parentId: "state:1" });
    putOrganization(roster, { id: "holding:20", name: "East County", stateId: 2, parentId: "state:2" });
    putOrganization(roster, { id: "burg:1", name: "Marchburg", stateId: 1, parentId: "state:1", burgId: 1 });
    putOrganization(roster, { id: "burg:2", name: "Farburg", stateId: 1, parentId: "state:1", burgId: 2 });
    putOrganization(roster, { id: "burg:3", name: "Eastburg", stateId: 2, parentId: "state:2", burgId: 3 });
    putOrganization(roster, {
      id: "state:1:military:regiment:1",
      name: "1st Guard",
      stateId: 1,
      parentId: "state:1:military"
    });
    putOrganization(roster, {
      id: "state:2:regiment:5",
      name: "East Garrison",
      stateId: 2,
      parentId: "state:2"
    });

    const world = {
      pack: {
        states: [
          { i: 0 },
          {
            i: 1,
            name: "Kingdom A",
            diplomacy: [undefined, "x", "Enemy"],
            military: [
              { i: 1, cell: 0 },
              { i: 2, cell: 1 }
            ]
          },
          {
            i: 2,
            name: "Duchy B",
            diplomacy: [undefined, "Enemy", "x"],
            military: [{ i: 5, cell: 2 }]
          }
        ],
        provinces: [undefined, { i: 1, name: "Prov A", state: 1 }],
        burgs: [
          undefined,
          { i: 1, name: "Marchburg", state: 1, cell: 0 },
          { i: 2, name: "Farburg", state: 1, cell: 1 },
          { i: 3, name: "Eastburg", state: 2, cell: 2 }
        ],
        cells: {
          i: [0, 1, 2],
          c: [[1, 2], [0], [0]],
          h: [30, 30, 30],
          state: [1, 1, 2],
          province: [1, 1, 0]
        }
      }
    };
    const simulation = {
      extensions: {
        nobility: {
          holdings: [
            {
              id: 10,
              stateId: 1,
              holderKind: "character",
              dignity: "earl",
              seatName: "Border March",
              cellIds: [],
              shares: [{ cellId: 0, basisPoints: 4500 }]
            },
            {
              id: 11,
              stateId: 1,
              holderKind: "character",
              dignity: "baron",
              seatName: "Co-Holder Baron",
              cellIds: [],
              shares: [{ cellId: 0, basisPoints: 2000 }]
            },
            {
              id: 20,
              stateId: 2,
              holderKind: "character",
              dignity: "count",
              seatName: "East County",
              cellIds: [2]
            }
          ]
        }
      }
    };
    return { roster, world, simulation };
  };

  it("collects in-territory settlements and garrison regiments while excluding distant ones", () => {
    const { roster, world, simulation } = buildFixture();
    const scope = resolveRegionOrganizationScope(roster, world, simulation, "holding:10");
    expect(scope.stateId).toBe(1);
    expect(scope.burgCount).toBe(1);
    expect(scope.regimentCount).toBe(1);
    expect(scope.garrisonRegimentIds).toEqual([1]);
    expect(scope.scopedOrganizationIds).toEqual(["holding:10", "burg:1", "state:1:military:regiment:1"]);
  });

  it("resolves land borders, counterpart holdings and shared-cell co-holders and updates on counterpart switch", () => {
    const { roster, world, simulation } = buildFixture();
    const ctx = resolveRegionRosterContext(roster, world, simulation, "holding:10");
    expect(ctx.borderKind).toBe("land");
    expect(ctx.borderNeighborStates).toEqual([
      {
        stateId: 2,
        name: "Duchy B",
        relation: "Enemy",
        borderKind: "land",
        counterpartOrgIds: ["holding:20"]
      }
    ]);
    expect(ctx.coHolderHoldingIds).toEqual(["holding:11"]);

    const counterpart = resolveRegionRosterContext(roster, world, simulation, "holding:20");
    expect(counterpart.stateId).toBe(2);
    expect(counterpart.scopedOrganizationIds).toEqual(["holding:20", "burg:3", "state:2:regiment:5"]);
    expect(counterpart.borderNeighborStates[0].counterpartOrgIds).toEqual(["holding:10"]);
  });
});
