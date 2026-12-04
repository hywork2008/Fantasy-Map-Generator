import { describe, expect, it } from "vitest";
import {
  OCEAN_CURRENT_CLIMATE_EFFECTS,
  type OceanCurrentClimateEffect,
  oceanCurrentClimateTableHash
} from "./oceanCurrentClimate";

describe("ocean current climate effects", () => {
  it("keeps every effect well-formed", () => {
    const ids = OCEAN_CURRENT_CLIMATE_EFFECTS.map(effect => effect.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const effect of OCEAN_CURRENT_CLIMATE_EFFECTS) {
      expect(effect.path.length, effect.id).toBeGreaterThanOrEqual(2);
      for (const vertex of effect.path) {
        expect(Math.abs(vertex.lon), effect.id).toBeLessThanOrEqual(180);
        expect(Math.abs(vertex.lat), effect.id).toBeLessThanOrEqual(90);
        // Fits the Int16 0.01 °C raster with room for strength 1.5.
        expect(Math.abs(vertex.annualC) * 1.5, effect.id).toBeLessThan(327);
        expect(Number.isFinite(vertex.amplitudeC), effect.id).toBe(true);
        if (effect.kind === "cold") expect(vertex.annualC, effect.id).toBeLessThanOrEqual(0);
        else expect(vertex.annualC, effect.id).toBeGreaterThanOrEqual(0);
      }
      expect(effect.seaHalfWidthKm, effect.id).toBeGreaterThan(0);
      expect(effect.inlandReachKm, effect.id).toBeGreaterThan(0);
      expect(effect.barrierM === undefined, effect.id).toBe(effect.barrierFactor === undefined);
      if (effect.barrierFactor !== undefined) {
        expect(effect.barrierFactor, effect.id).toBeGreaterThan(0);
        expect(effect.barrierFactor, effect.id).toBeLessThanOrEqual(1);
      }
      expect(effect.sources.length, effect.id).toBeGreaterThan(0);
    }
  });

  it("hashes the table by content, not by key order", () => {
    const hash = oceanCurrentClimateTableHash();
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const reordered = OCEAN_CURRENT_CLIMATE_EFFECTS.map(
      ({ sources, confidence, ...rest }) => ({ confidence, sources, ...rest }) as OceanCurrentClimateEffect
    );
    expect(oceanCurrentClimateTableHash(reordered)).toBe(hash);
    const [first, ...rest] = OCEAN_CURRENT_CLIMATE_EFFECTS;
    const edited = [{ ...first, inlandReachKm: first.inlandReachKm + 1 }, ...rest];
    expect(oceanCurrentClimateTableHash(edited)).not.toBe(hash);
  });
});
