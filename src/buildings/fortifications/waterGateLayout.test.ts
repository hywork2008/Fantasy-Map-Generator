import { describe, expect, it } from "vitest";
import { fortificationPart } from "./fortificationManifest";
import type { TownWallStyle } from "./townWallStyle";
import { type WaterGateSite, waterGateFootprint, waterGateLayout } from "./waterGateLayout";

const STYLES: TownWallStyle[] = [
  "roman",
  "late-roman",
  "high-medieval-square",
  "high-medieval-round",
  "late-medieval",
  "artillery",
  "timber-palisade",
  "timber-towered"
];
const VESSEL_HEIGHT = 4;

const site = (style: TownWallStyle, extra: Partial<WaterGateSite> = {}): WaterGateSite => ({
  style,
  openingMeters: 18.6,
  wallWidthMeters: 4.5,
  wallHeightMeters: style.startsWith("timber") ? 4.5 : 8,
  waterMeters: -1,
  walkMeters: style.startsWith("timber") ? [4.5, 4.5] : [8, 8],
  works: { kind: "arch", raised: false },
  maxSpanMeters: 8,
  ...extra
});

describe("water gate layout", () => {
  it("fills the opening of every style with bays no wider than the span limit, between its bank towers", () => {
    for (const style of STYLES)
      for (const openingMeters of [6, 11.4, 16.1, 24.1]) {
        const { placements } = waterGateLayout(site(style, { openingMeters }))!;
        for (const p of placements) expect(fortificationPart(p.part), p.part).toBeDefined();
        const reach = placements
          .filter(p => p.role === "bay")
          .map(p => waterGateFootprint(p, [0, 0], [0, 1]).map(q => -q[0]))
          .map(xs => [Math.min(...xs), Math.max(...xs)])
          .sort((a, b) => a[0] - b[0]);
        expect(reach[0][0]).toBeCloseTo(-openingMeters / 2);
        expect(reach.at(-1)![1]).toBeCloseTo(openingMeters / 2);
        reach.forEach(([a, b], i) => {
          expect(b - a).toBeLessThanOrEqual(8 + 1e-6);
          if (i) expect(a).toBeCloseTo(reach[i - 1][1]);
        });
        expect(placements.filter(p => p.role === "tower")).toHaveLength(style === "timber-palisade" ? 0 : 2);
      }
  });

  it("draws the grate up clear of a cargo vessel for a port within the walls, else lets it down to the bed", () => {
    for (const style of STYLES) {
      const level = (raised: boolean) =>
        waterGateLayout(site(style, { works: { kind: "arch", raised } }))!.placements.find(p => p.role === "grate")!
          .base - -1;
      expect(level(false)).toBeLessThanOrEqual(-1);
      expect(level(true)).toBeGreaterThanOrEqual(VESSEL_HEIGHT - 0.01);
    }
  });

  it("runs the curtain on at the lower bank's walk, never below the arches, and stands each tower to its own", () => {
    const { curtain, placements } = waterGateLayout(site("late-medieval", { walkMeters: [8, 10] }))!;
    expect(curtain!.top).toBe(8);
    expect(placements.filter(p => p.role === "tower").map(p => p.base)).toEqual([0, 2]);
    const low = waterGateLayout(site("late-medieval", { walkMeters: [3, 3] }))!.curtain!;
    expect(low.top).toBeGreaterThan(low.base);
  });

  it("bars deep water with a boom between the towers and no arch", () => {
    const layout = waterGateLayout(site("late-roman", { openingMeters: 27, works: { kind: "chain", raised: true } }))!;
    expect(new Set(layout.placements.map(p => p.role))).toEqual(new Set(["tower", "boom"]));
    expect(layout.curtain).toBeUndefined();
  });
});
