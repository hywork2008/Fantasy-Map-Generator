import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  OCEAN_CURRENT_CLIMATE_EFFECTS,
  type OceanCurrentClimateEffect,
  oceanCurrentClimateTableHash
} from "./oceanCurrentClimate";
import {
  decodeOceanCurrentClimateRaster,
  encodeOceanCurrentClimateRaster,
  sampleOceanCurrentClimateRaster
} from "./oceanCurrentClimateRaster";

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

describe("baked ocean current climate raster", () => {
  const bytes = new Uint8Array(readFileSync(path.resolve(process.cwd(), "public/climate/ocean-current-anomaly.bin")));
  const raster = decodeOceanCurrentClimateRaster(bytes);

  it("was baked from the current effect table", () => {
    // Re-bake with `npx tsx scripts/bakeOceanCurrentClimate.mts` after editing OCEAN_CURRENT_CLIMATE_EFFECTS.
    expect(raster.tableHash).toBe(oceanCurrentClimateTableHash());
    expect(raster.width * raster.deg).toBe(360);
    expect(raster.height * raster.deg).toBe(180);
  });

  it("round-trips through the encoder", () => {
    expect(encodeOceanCurrentClimateRaster(raster)).toEqual(bytes);
  });

  it("warms Britain and cools the Benguela coast", () => {
    expect(sampleOceanCurrentClimateRaster(raster, "annual", -0.13, 51.51)).toBeGreaterThan(4);
    expect(sampleOceanCurrentClimateRaster(raster, "amplitude", -0.13, 51.51)).toBeLessThan(0);
    expect(sampleOceanCurrentClimateRaster(raster, "annual", 14.51, -22.96)).toBeLessThan(-2);
    expect(sampleOceanCurrentClimateRaster(raster, "annual", 100, -80)).toBe(0);
  });
});
