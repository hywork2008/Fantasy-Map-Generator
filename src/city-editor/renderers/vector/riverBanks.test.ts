import { describe, expect, it } from "vitest";
import { corridorGround, corridorStation, corridorWaterAt } from "@/city-editor/generators/terrainField/corridor";
import type { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { TerrainRiverCorridor } from "@/city-editor/types/terrain";
import { riverBankPoints, withRiverBanks } from "./riverBanks";

/** A gently bending river 16 m wide, its bed at 9 m, its water at 10 m and its banks' edges at 10.3 m. */
const bend = Array.from({ length: 41 }, (_, i): Point => {
  const a = (i / 40) * 0.8;
  return [200 * Math.sin(a), 200 * (1 - Math.cos(a))];
});
const river = {
  kind: "riverCorridor",
  id: "terrain:river",
  sourceId: "river",
  centerline: bend,
  widthsMeters: bend.map(() => 16),
  bedMeters: bend.map(() => 9),
  depthMeters: 1,
  bank: { kind: "slope", runMeters: 12, lipMeters: 1.3 }
} as TerrainRiverCorridor;
const plannedAt = (p: Point) => corridorGround(river, 12, p) ?? 12;
const planned = (over: object = {}) =>
  ({
    relief: {},
    rivers: [river],
    heightAt: plannedAt,
    waterAt: (p: Point) => corridorWaterAt([river], p),
    riverStation: (r: TerrainRiverCorridor, p: Point) => corridorStation(r, p, 8.05),
    inStandingWater: () => false,
    nearQuay: () => false,
    ...over
  }) as unknown as ReturnType<typeof vectorTerrain>;

/** Points `inside` metres into the water from both edges, at every other centre-line vertex. */
const along = (inside: number) =>
  bend.slice(2, -2).flatMap((c, i): Point[] => {
    const a = ((i + 2) / 40) * 0.8,
      d = 8 - inside;
    return [
      [c[0] - Math.sin(a) * d, c[1] + Math.cos(a) * d],
      [c[0] + Math.sin(a) * d, c[1] - Math.cos(a) * d]
    ];
  });

describe("the drawn banks of a river on relief", () => {
  it("keeps the ground level along the water's edge, whichever side of it a vertex falls", () => {
    const heights = [-0.005, 0, 0.005].flatMap(inside => along(inside).map(withRiverBanks(planned()).heightAt));
    expect(Math.min(...heights)).toBeGreaterThan(10.25);
    expect(Math.max(...heights)).toBeLessThan(10.35);
    // The planned ground drops to the bed there.
    expect(Math.min(...along(0.005).map(plannedAt))).toBe(9);
  });

  it("slopes down through the waterline to the bed, and leaves the land and the bed as planned", () => {
    const { heightAt } = withRiverBanks(planned());
    for (const p of along(0.3)) expect(heightAt(p)).toBeGreaterThan(10);
    for (const p of along(1)) expect(heightAt(p)).toBeLessThan(10);
    for (const p of [...along(4), ...along(-3), ...along(-30)]) expect(heightAt(p)).toBe(plannedAt(p));
  });

  it("leaves the bed beside a quay and in the sea, and level ground, as they are", () => {
    for (const over of [{ nearQuay: () => true }, { inStandingWater: () => true }])
      for (const p of along(0.5)) expect(withRiverBanks(planned(over)).heightAt(p)).toBe(9);
    const level = planned({ relief: undefined });
    expect(withRiverBanks(level)).toBe(level);
    expect(riverBankPoints(level, 2)).toEqual([]);
  });
});
