import { describe, expect, it } from "vitest";
import { HISTORICAL_PERIODS } from "@/types/historicalPeriod";
import {
  GLACIS_POLICY_BY_PERIOD,
  type GlacisField,
  type GlacisOutwork,
  gapToLines,
  glacisClearanceMeters,
  glacisPolicyForPeriod,
  MIN_GLACIS_METERS,
  polygonClearsGlacis,
  polygonClearsOutworks,
  standardGlacisMeters
} from "./defenseClearance";

function square(x: number, y: number, half: number): [number, number][] {
  return [
    [x - half, y - half],
    [x + half, y - half],
    [x + half, y + half],
    [x - half, y + half]
  ];
}

const wall: GlacisField = {
  active: true,
  walls: [
    [
      [0, 0],
      [0, 100]
    ]
  ],
  bands: [
    {
      points: [
        [0, 50],
        [200, 50]
      ],
      clearance: 25,
      gateVertexId: "gate"
    }
  ],
  outworks: []
};

const barbican: GlacisOutwork = {
  gateId: "gate",
  gateVertexId: "gate",
  lines: [
    [
      [0, 40],
      [28, 40],
      [28, 46]
    ],
    [
      [28, 54],
      [28, 60],
      [0, 60]
    ],
    [
      [30, 42],
      [36, 42],
      [36, 48],
      [30, 48],
      [30, 42]
    ],
    [
      [30, 52],
      [36, 52],
      [36, 58],
      [30, 58],
      [30, 52]
    ]
  ],
  reachMeters: 36,
  clearance: 25
};

describe("defense clearance", () => {
  it("measures a plain gate from the curtain", () => {
    expect(polygonClearsGlacis(square(10, 50, 4), wall)).toBe(false);
    expect(polygonClearsGlacis(square(40, 50, 4), wall)).toBe(true);
    expect(gapToLines(square(40, 50, 4), wall.walls)).toBeCloseTo(36);
  });

  it("rejects a lot that completely encloses a defense line", () => {
    const enclosingLot = square(0, 50, 80);
    expect(gapToLines(enclosingLot, wall.walls)).toBe(0);
    expect(polygonClearsGlacis(enclosingLot, wall)).toBe(false);
  });

  it("measures a barbican gate from the outer face", () => {
    const field: GlacisField = { ...wall, outworks: [barbican] };
    // 40 m from the curtain is still inside 25 m of the front towers.
    expect(polygonClearsGlacis(square(40, 50, 3), field)).toBe(false);
    expect(polygonClearsOutworks(square(40, 50, 3), [barbican])).toBe(false);
    // The front towers stand at x = 36. A 4 m square centred at 70 clears them by 30 m.
    expect(polygonClearsGlacis(square(70, 50, 4), field)).toBe(true);
  });

  it("keeps a frontier profile when the outwork faces an enemy", () => {
    const frontier: GlacisOutwork = { ...barbican, clearance: 70 };
    const field: GlacisField = {
      ...wall,
      bands: [
        {
          points: [
            [0, 50],
            [200, 50]
          ],
          clearance: 70,
          gateVertexId: "gate"
        }
      ],
      outworks: [frontier]
    };
    expect(polygonClearsGlacis(square(90, 50, 4), field)).toBe(false);
    expect(polygonClearsGlacis(square(120, 50, 4), field)).toBe(true);
  });

  it("does not pull an open town into a glacis", () => {
    expect(polygonClearsGlacis(square(5, 50, 2), { ...wall, active: false })).toBe(true);
  });

  it("defines period-scaled glacis policies for every historical period", () => {
    for (const period of HISTORICAL_PERIODS) {
      const policy = GLACIS_POLICY_BY_PERIOD[period];
      expect(policy.standard).toBeGreaterThanOrEqual(MIN_GLACIS_METERS);
      expect(policy.rural).toBeGreaterThanOrEqual(policy.standard);
      expect(policy.frontier).toBeGreaterThanOrEqual(policy.rural);
      expect(policy.jitter).toBeGreaterThan(0);
    }
    expect(glacisPolicyForPeriod("earlyMedieval").standard).toBeLessThan(
      glacisPolicyForPeriod("highMedieval").standard
    );
    expect(glacisPolicyForPeriod("highMedieval").standard).toBeLessThan(glacisPolicyForPeriod("lateMedieval").standard);
    expect(glacisPolicyForPeriod("lateMedieval").standard).toBeLessThan(
      glacisPolicyForPeriod("ageOfExploration").standard
    );
    expect(glacisPolicyForPeriod("ageOfExploration").standard).toBeLessThan(
      glacisPolicyForPeriod("maritimeEra").standard
    );
    expect(glacisPolicyForPeriod("preIndustrialEra").standard).toBeGreaterThan(
      glacisPolicyForPeriod("steamEra").standard
    );
    expect(glacisPolicyForPeriod("steamEra").standard).toBeGreaterThanOrEqual(
      glacisPolicyForPeriod("industrialChemistryEra").standard
    );
  });

  it("defaults unset periods to late medieval baselines and applies deterministic bounded jitter", () => {
    expect(glacisClearanceMeters("standard")).toBe(25);
    expect(glacisClearanceMeters("rural")).toBe(30);
    expect(glacisClearanceMeters("frontier")).toBe(70);
    expect(standardGlacisMeters("earlyMedieval")).toBe(10);

    const policy = GLACIS_POLICY_BY_PERIOD.lateMedieval;
    const samples = Array.from({ length: 20 }, (_, i) =>
      glacisClearanceMeters("standard", "lateMedieval", { seed: `seed-${i}` })
    );
    expect(glacisClearanceMeters("standard", "lateMedieval", { seed: "seed-3" })).toBe(samples[3]);
    expect(new Set(samples).size).toBeGreaterThan(1);
    for (const value of samples) {
      expect(value).toBeGreaterThanOrEqual(Math.max(MIN_GLACIS_METERS, policy.standard * (1 - policy.jitter) - 0.1));
      expect(value).toBeLessThanOrEqual(policy.standard * (1 + policy.jitter) + 0.1);
    }

    const perApproach = Array.from({ length: 12 }, (_, i) =>
      glacisClearanceMeters("standard", "highMedieval", { seed: "same-city", approachKey: `gate-${i}` })
    );
    expect(new Set(perApproach).size).toBeGreaterThan(1);
    for (const value of perApproach) expect(value).toBeGreaterThanOrEqual(MIN_GLACIS_METERS);
  });
});
