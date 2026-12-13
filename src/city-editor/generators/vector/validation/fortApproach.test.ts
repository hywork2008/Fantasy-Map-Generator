import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { checkFortApproach, type FortApproachGeometry } from "./fortApproach";

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1]
];

/** A gate at the origin facing +y over a 12 m ditch, with a bridgehead barbican on its far lip: every rule kept. */
function bridgehead(overrides: Partial<FortApproachGeometry> = {}, barbicanFrom = 14.5): FortApproachGeometry {
  return {
    terrain: "natural",
    mode: "barbican-moat",
    hasWetMoat: false,
    gatePoint: [0, 0],
    outward: [0, 1],
    gateLevelMeters: 0,
    groundAt: () => 0,
    obstacle: {
      line: [
        [-30, 8.5],
        [30, 8.5]
      ],
      halfWidthMeters: 6
    },
    curtain: {
      line: [
        [-30, 0],
        [30, 0]
      ],
      halfWidthMeters: 1
    },
    bridge: {
      outer: [0, barbicanFrom],
      outerMeters: 0,
      gateMeters: 0,
      widthMeters: 4.2,
      pierFloorMeters: -7,
      lowestGroundMeters: -4.5
    },
    barbicans: [
      {
        source: "plan",
        outline: rect(-6, barbicanFrom, 6, barbicanFrom + 9),
        passages: [
          [0, barbicanFrom],
          [0, barbicanFrom + 9]
        ],
        widthMeters: 4.5,
        baseMeters: 0,
        skirtMeters: 0
      }
    ],
    approach: {
      line: [
        [0, 0],
        [0, 40]
      ],
      widthMeters: 4
    },
    otherRoads: [],
    raised3d: {
      outworks: [rect(-6, barbicanFrom, 6, barbicanFrom + 9)],
      bridges: [{ from: [0, barbicanFrom], to: [0, 0] }]
    },
    drawn2d: [{ outer: rect(-40, -5, 40, 50), holes: [] }],
    ...overrides
  };
}

describe("checkFortApproach (docs/plan/ce-meshless-fort-approach-consistency.md §10.1)", () => {
  it("passes a bridgehead barbican on the ditch's lip with the road straight through it", () => {
    expect(checkFortApproach(bridgehead())).toEqual([]);
  });

  it("finds an approach road running along the curtain's foot (R1)", () => {
    const along = checkFortApproach(
      bridgehead({
        approach: {
          line: [
            [0, 0],
            [0, 3],
            [-25, 3]
          ],
          widthMeters: 4
        }
      })
    ).filter(v => v.rule === "R1");
    expect(along).toHaveLength(1);
    expect(along[0].measured).toBeGreaterThan(15);
  });

  it("finds the way round a barbican standing off the lip (B1, B2)", () => {
    // The plan's outer barbican begins `lipMargin` (2.5 m) beyond the ditch: a strip to walk round it.
    const codes = checkFortApproach(bridgehead({}, 17)).map(v => v.rule);
    expect(codes).toEqual(expect.arrayContaining(["B1", "B2"]));
  });

  it("finds a road turning at the outer passage and a road under the barbican (B4, B5)", () => {
    const rules = checkFortApproach(
      bridgehead({
        approach: {
          line: [
            [0, 0],
            [0, 24],
            [30, 24]
          ],
          widthMeters: 4
        },
        otherRoads: [
          {
            line: [
              [-30, 20],
              [30, 20]
            ],
            widthMeters: 5
          }
        ]
      })
    ).map(v => v.rule);
    expect(rules).toEqual(expect.arrayContaining(["B4", "B5"]));
  });

  it("finds a crag's viaduct held at the gate's level over low ground, and the combination flat land cannot carry", () => {
    const g = bridgehead({ mode: "crag-viaduct", gateLevelMeters: 20 });
    g.bridge = { ...g.bridge!, outerMeters: 18, gateMeters: 20 };
    g.barbicans[0] = { ...g.barbicans[0], baseMeters: 18, skirtMeters: 18 };
    const rules = checkFortApproach(g).map(v => v.rule);
    expect(rules).toEqual(expect.arrayContaining(["§5.1", "B6", "H5"]));
  });

  it("finds an approach the 2D view does not draw (§9)", () => {
    const rules = checkFortApproach(bridgehead({ drawn2d: [] })).map(v => v.rule);
    expect(rules.filter(r => r === "§9")).toHaveLength(2);
  });
});
