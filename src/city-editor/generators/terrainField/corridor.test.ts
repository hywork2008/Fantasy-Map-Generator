import { describe, expect, it } from "vitest";
import type { TerrainRiverCorridor } from "@/city-editor/types/contracts/riverHydraulics";
import { corridorGround, corridorWaterAt } from "./corridor";

// A river 10 m wide along the x axis, its bed at 0 and its water 1 m deep.
const river = (lipMeters?: number): TerrainRiverCorridor => ({
  kind: "riverCorridor",
  id: "r",
  sourceId: "r",
  centerline: [
    [-100, 0],
    [100, 0]
  ],
  widthsMeters: [10, 10],
  bedMeters: [0, 0],
  depthMeters: 1,
  bank: { kind: "slope", runMeters: 30, ...(lipMeters === undefined ? {} : { lipMeters }) }
});

describe("river banks on natural relief (P8i-1)", () => {
  it("starts the bank above the water at its edge, not at the bed", () => {
    const water = corridorWaterAt([river(1.3)], [0, 0])!;
    expect(corridorGround(river(1.3), 10, [0, 6])!).toBeGreaterThan(water);
    // The mesh editor's corridors keep their bank from the bed.
    expect(corridorGround(river(), 10, [0, 6])!).toBeLessThan(water);
  });

  it("raises a levee where the land beside lies below the water", () => {
    const water = corridorWaterAt([river(1.3)], [0, 0])!;
    expect(corridorGround(river(1.3), -2, [0, 6])!).toBeCloseTo(1.3, 6);
    expect(corridorGround(river(1.3), -2, [0, 7])!).toBeGreaterThan(water);
    expect(corridorGround(river(1.3), -2, [0, 20])!).toBeCloseTo(-2, 6);
  });
});
