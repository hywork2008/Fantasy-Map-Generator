import { describe, expect, it } from "vitest";
import type { BuildingMassing } from "@/city-editor/types/contracts/buildingMassing";
import type { Point } from "@/city-editor/types/primitives";
import { alignTerraceRoofs, partyWalls } from "./terraceRoofs";

const massing = (form: "gable" | "hip" = "hip", ridgeAzimuth = Math.PI / 2): BuildingMassing => ({
  storeys: 2,
  floors: [
    { level: 0, use: "residential", heightMeters: 3 },
    { level: 1, use: "residential", heightMeters: 2.8 }
  ],
  cellar: false,
  jettyMeters: 0,
  eaveHeightMeters: 5.8,
  roof: { form, pitchDeg: 45, ridgeAzimuth, material: "thatch" },
  wall: "timber-frame",
  baseElevationMeters: 0,
  tint: 0
});
// Counter-clockwise plot on the street (y = 0): edge 0 is the front, 1 the right wall, 2 the back, 3 the left wall.
const plot = (x: number, width: number, depth: number): Point[] => [
  [x, 0],
  [x + width, 0],
  [x + width, depth],
  [x, depth]
];

describe("terrace roofs", () => {
  it("finds the walls a row of houses shares, and none across a gap", () => {
    expect(partyWalls([plot(0, 6, 8), plot(6, 6, 8), plot(12, 6, 8)])).toEqual([[1], [1, 3], [3]]);
    expect(partyWalls([plot(0, 6, 8), plot(7, 6, 8)])).toEqual([[], []]);
  });

  it("matches a wall through CE's 1 cm grid jogs and a clockwise ring", () => {
    const jogged: Point[] = [
      [6, 0],
      [12, 0],
      [12, 8],
      [6.01, 8],
      [6.01, 4],
      [6, 4]
    ];
    const clockwise = [...plot(0, 6, 8)].reverse();
    const [left, right] = partyWalls([clockwise, jogged]);
    expect(left).toHaveLength(1);
    expect(right).toHaveLength(1);
  });

  it("runs the ridge along a row of broad plots, gabled between houses and hipped only at the free ends", () => {
    const row = [plot(0, 7, 8), plot(7, 7, 8), plot(14, 7, 8)].map(polygon => ({ polygon, massing: massing() }));
    const roofs = alignTerraceRoofs(row).map(m => m.roof);
    for (const roof of roofs) expect(Math.abs(Math.cos(roof.ridgeAzimuth))).toBeCloseTo(1, 6);
    expect(roofs.map(roof => roof.form)).toEqual(["hip", "gable", "hip"]);
    expect(roofs.map(roof => roof.partyWalls)).toEqual([[1], [1, 3], [3]]);
  });

  it("turns the gable of a narrow deep plot to the street", () => {
    const row = [plot(0, 4, 12), plot(4, 4, 12)].map(polygon => ({ polygon, massing: massing("gable", 0) }));
    for (const roof of alignTerraceRoofs(row).map(m => m.roof)) {
      expect(Math.abs(Math.sin(roof.ridgeAzimuth))).toBeCloseTo(1, 6);
      expect(roof.form).toBe("gable");
    }
  });

  it("leaves a free-standing house as it was", () => {
    const alone = { polygon: plot(0, 7, 8), massing: massing() };
    expect(alignTerraceRoofs([alone])[0]).toBe(alone.massing);
  });
});
