import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { createShoreMap, SHORE_REACH } from "@/city3d/three/shoreMap";
import { shoreRibbon } from "@/city3d/three/shoreRibbon";
import { type BankSite, bankStyle, grainOf, planRiverBanks } from "./riverBankPlan";

/** A river 16 m wide along the x axis; its water a metre under level land. */
const site = (over: Partial<BankSite> = {}): BankSite => ({
  rivers: [
    {
      id: "river",
      centerline: [
        [-150, 0],
        [150, 0]
      ],
      halfWidths: [8, 8]
    }
  ],
  fort: false,
  waterLevelAt: () => -1,
  groundAt: () => 0,
  roads: [],
  buildings: [],
  bridges: [],
  excluded: () => false,
  ...over
});
const north = (over: Partial<BankSite>) => planRiverBanks(site(over)).find(run => run[0].out[1] > 0)!;
const kindAt = (over: Partial<BankSite>, x: number) => north(over).find(s => Math.abs(s.point[0] - x) < 1.6)!.kind;
const bridges = [{ from: [0, -9] as Point, to: [0, 9] as Point, half: 2 }];

describe("what holds a river's banks (docs/plan/ce-meshless-river-shores.md §3)", () => {
  it("leaves open banks natural, and holds those at a bridge, a house and a road beside the water", () => {
    expect(planRiverBanks(site()).flat()).toSatisfy((all: { kind: string }[]) => all.every(s => s.kind === "shore"));
    expect([0, 9, 30].map(x => kindAt({ bridges }, x))).toEqual(["revetted", "revetted", "shore"]);
    const house: Point[] = [
      [50, 12],
      [60, 12],
      [60, 20],
      [50, 20]
    ];
    expect([55, 90].map(x => kindAt({ buildings: [house] }, x))).toEqual(["revetted", "shore"]);
    const road = (y: number) => [
      {
        line: [
          [-150, y],
          [150, y]
        ] as Point[],
        half: 2
      }
    ];
    expect([13, 17].map(y => kindAt({ roads: road(y) }, 0))).toEqual(["revetted", "shore"]);
    // A river that falls 3 m in a hundred gnaws at the road further off.
    const waterLevelAt = ([x]: Point) => -1 - x * 0.03;
    expect(kindAt({ roads: road(17), waterLevelAt }, 0)).toBe("revetted");
  });

  it("makes every bank of a fort's river a natural shore", () => {
    const all = planRiverBanks(site({ fort: true, bridges })).flat();
    expect(all.length).toBeGreaterThan(150);
    expect(all.every(s => s.kind === "shore" && s.armour === 0)).toBe(true);
  });

  it("makes a levee where the land with the town on it lies under the water", () => {
    const low = {
      groundAt: ([, y]: Point) => (Math.abs(y) < 11 ? 0 : -2),
      roads: [
        {
          line: [
            [-150, 35],
            [150, 35]
          ] as Point[],
          half: 2
        }
      ]
    };
    expect(kindAt(low, 0)).toBe("levee");
    expect(kindAt({ ...low, roads: [] }, 0)).toBe("shore");
  });

  it("widens the shore inside a bend and narrows it outside, short of roads and houses", () => {
    const arc = Array.from({ length: 41 }, (_, i): Point => {
        const a = (i / 40) * Math.PI;
        return [40 * Math.cos(a), 40 * Math.sin(a)];
      }),
      runs = planRiverBanks(site({ rivers: [{ id: "bend", centerline: arc, halfWidths: arc.map(() => 8) }] })),
      width = (inside: boolean) => {
        const run = runs.find(r => {
          const { point, out } = r[r.length >> 1];
          return point[0] * out[0] + point[1] * out[1] < 0 === inside;
        })!;
        return run[run.length >> 1].width;
      };
    expect(width(true)).toBeGreaterThan(6);
    expect(width(false)).toBeLessThan(1.5);
  });

  it("follows the period and the river's fall", () => {
    expect((["highMedieval", "lateMedieval", "steamEra", "petroleumEra"] as const).map(bankStyle)).toEqual([
      "wattle",
      "pitching",
      "masonry",
      "concrete"
    ]);
    expect(grainOf(0.001)).toBeLessThan(grainOf(0.01));
    expect(grainOf(0.2)).toBe(1);
  });

  it("marks the distance from the water's edge for the ground's material", () => {
    const shores = { runs: planRiverBanks(site()), style: "pitching" as const },
      { map, extent } = createShoreMap(shores, [0, 0], 320),
      size = map.image.width,
      data = map.image.data as Uint8Array,
      read = (y: number) => {
        const i = Math.floor((y / extent + 0.5) * size) * size + (size >> 1);
        return (data[i * 4] / 255) * (SHORE_REACH.water + SHORE_REACH.land) - SHORE_REACH.water;
      };
    for (const y of [6, 9, 11]) expect(Math.abs(read(y) - (y - 8))).toBeLessThan(1);
    map.dispose();
  });

  it("lays strips on both banks of level land, and on a relief only on those the town holds", () => {
    const shores = { runs: planRiverBanks(site({ bridges })), style: "pitching" as const },
      reach = (heightAt?: (p: Point) => number) => {
        const geometry = shoreRibbon(shores, heightAt)!;
        geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox!;
        geometry.dispose();
        return [min.x, max.x, min.y];
      };
    const [west, east, foot] = reach();
    expect([west, east].map(Math.round)).toEqual([-150, 150]);
    expect(foot).toBeLessThan(-1);
    const held = reach(() => 0);
    expect(held[0]).toBeGreaterThan(-20);
    expect(held[1]).toBeLessThan(20);
    expect(shoreRibbon({ ...shores, runs: planRiverBanks(site()) }, () => 0)).toBeUndefined();
  });
});
