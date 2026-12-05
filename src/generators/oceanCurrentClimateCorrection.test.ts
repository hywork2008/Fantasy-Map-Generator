import { afterEach, describe, expect, it } from "vitest";
import { BRITAIN_REGION } from "../data/earthRegions";
import type { OceanCurrentClimateRaster } from "../data/oceanCurrentClimateRaster";
import {
  computeOceanCurrentAnnualOffset,
  getOceanCurrentClimateStatus,
  isOceanCurrentClimateAnchored,
  listOceanCurrentEffectsNearWindow,
  loadOceanCurrentClimateRaster,
  normalizeOceanCurrentClimate,
  type OceanCurrentClimateWorld,
  setOceanCurrentClimateRasterForTests,
  summarizeOceanCurrentClimate
} from "./oceanCurrentClimateCorrection";

const BRITAIN_WINDOW = {
  latN: BRITAIN_REGION.north,
  latS: BRITAIN_REGION.south,
  latT: BRITAIN_REGION.north - BRITAIN_REGION.south,
  lonW: BRITAIN_REGION.west,
  lonE: BRITAIN_REGION.east,
  lonT: BRITAIN_REGION.east - BRITAIN_REGION.west
};

/** 1° raster whose annual anomaly is the cell's longitude (°C), so sampling position is visible. */
function longitudeRaster(): OceanCurrentClimateRaster {
  const width = 360;
  const height = 180;
  const annual = new Int16Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) annual[y * width + x] = (x - 180 + 0.5) * 100;
  return {
    width,
    height,
    west: -180,
    north: 90,
    deg: 1,
    tableHash: "0".repeat(64),
    annual,
    amplitude: new Int16Array(width * height)
  };
}

function world(oceanCurrentClimate: unknown, coords = BRITAIN_WINDOW): OceanCurrentClimateWorld {
  return {
    options: { oceanCurrentClimate },
    mapCoordinates: coords,
    graphWidth: 100,
    graphHeight: 100,
    grid: {
      points: [
        [0, 50],
        [50, 50],
        [100, 50]
      ]
    }
  };
}

afterEach(() => setOceanCurrentClimateRasterForTests(undefined));

describe("ocean current climate correction", () => {
  it("reads missing or malformed options as off and clamps the strength", () => {
    expect(normalizeOceanCurrentClimate(undefined)).toEqual({ mode: "off", strength: 1 });
    expect(normalizeOceanCurrentClimate({ mode: "auto", strength: 9, region: "britain" })).toEqual({
      mode: "auto",
      strength: 1.5,
      region: "britain"
    });
    expect(normalizeOceanCurrentClimate({ mode: "auto", region: "continents" })).toEqual({ mode: "auto", strength: 1 });
  });

  it("is anchored only on the region's own unmoved, unscoped window", () => {
    expect(isOceanCurrentClimateAnchored("britain", BRITAIN_WINDOW)).toBe(true);
    expect(isOceanCurrentClimateAnchored("britain", { ...BRITAIN_WINDOW, latN: 62, latS: 49.3 })).toBe(false);
    // A Province-scope window around the same centre is much narrower.
    expect(isOceanCurrentClimateAnchored("britain", { latN: 56, latS: 54.7, lonW: -5, lonE: -3.5 })).toBe(false);
    expect(isOceanCurrentClimateAnchored(undefined, BRITAIN_WINDOW)).toBe(false);
  });

  it("explains why the correction is inactive", () => {
    setOceanCurrentClimateRasterForTests(longitudeRaster());
    const auto = { mode: "auto", strength: 1, region: "britain" };
    expect(getOceanCurrentClimateStatus({ oceanCurrentClimate: auto }, BRITAIN_WINDOW)).toEqual({
      active: true,
      source: "raster"
    });
    expect(getOceanCurrentClimateStatus({}, BRITAIN_WINDOW)).toEqual({ active: false, reason: "off" });
    expect(getOceanCurrentClimateStatus({ oceanCurrentClimate: { mode: "auto" } }, BRITAIN_WINDOW)).toEqual({
      active: false,
      reason: "needs-beta-gyre"
    });
    expect(
      getOceanCurrentClimateStatus({ oceanCurrentClimate: auto }, { ...BRITAIN_WINDOW, latN: 40, latS: 27.3 })
    ).toEqual({ active: false, reason: "moved" });
    // "earth" samples wherever the map was moved.
    expect(
      getOceanCurrentClimateStatus({ oceanCurrentClimate: { mode: "earth" } }, { ...BRITAIN_WINDOW, latN: 40 })
    ).toEqual({ active: true, source: "raster" });
    setOceanCurrentClimateRasterForTests(null);
    expect(getOceanCurrentClimateStatus({ oceanCurrentClimate: auto }, BRITAIN_WINDOW)).toEqual({
      active: false,
      reason: "raster-unavailable"
    });
  });

  it("uses the simulated anomaly off the Earth templates when the currents have western intensification", () => {
    setOceanCurrentClimateRasterForTests(longitudeRaster());
    const auto = { mode: "auto", strength: 1, region: "britain" };
    const moved = { ...BRITAIN_WINDOW, latN: 40, latS: 27.3 };
    const gyre = { oceanCurrentDynamics: "beta-gyre" };
    // An anchored Earth template keeps the raster even with beta-gyre currents.
    expect(getOceanCurrentClimateStatus({ oceanCurrentClimate: auto, ...gyre }, BRITAIN_WINDOW)).toEqual({
      active: true,
      source: "raster"
    });
    expect(getOceanCurrentClimateStatus({ oceanCurrentClimate: auto, ...gyre }, moved)).toEqual({
      active: true,
      source: "simulated"
    });
    expect(getOceanCurrentClimateStatus({ oceanCurrentClimate: { mode: "auto" }, ...gyre }, moved)).toEqual({
      active: true,
      source: "simulated"
    });
    // "simulated" runs on wind-drag currents too, and needs no raster.
    setOceanCurrentClimateRasterForTests(null);
    expect(getOceanCurrentClimateStatus({ oceanCurrentClimate: { mode: "simulated" } }, BRITAIN_WINDOW)).toEqual({
      active: true,
      source: "simulated"
    });
  });

  it("samples each cell at its map longitude and applies the strength", () => {
    setOceanCurrentClimateRasterForTests(longitudeRaster());
    const offset = computeOceanCurrentAnnualOffset(world({ mode: "auto", strength: 0.5, region: "britain" }));
    // x = 0, 50, 100 → lon −11.5, −4.25, 3.0; the raster value is the longitude, halved.
    expect(Array.from(offset ?? [])).toEqual([
      expect.closeTo(-5.75, 1),
      expect.closeTo(-2.125, 1),
      expect.closeTo(1.5, 1)
    ]);
    expect(computeOceanCurrentAnnualOffset(world({ mode: "off" }))).toBeNull();
  });

  it("summarizes the nearby currents and the mean offset over land for the World Configurator", () => {
    const near = listOceanCurrentEffectsNearWindow(BRITAIN_WINDOW).map(effect => effect.id);
    expect(near[0]).toBe("north-atlantic-drift");
    expect(near).not.toContain("kuroshio");

    setOceanCurrentClimateRasterForTests(longitudeRaster());
    const base = world({ mode: "auto", strength: 1, region: "britain" });
    // Only the first and last cells are land: lon −11.5 and 3.0 → mean −4.25.
    const summary = summarizeOceanCurrentClimate({ ...base, grid: { ...base.grid, cells: { h: [30, 10, 30] } } });
    expect(summary.status.active).toBe(true);
    expect(summary.effectIds[0]).toBe("north-atlantic-drift");
    expect(summary.landMeanC).toBeCloseTo(-4.25, 1);
    expect(summary.landPeakC).toBeCloseTo(-11.5, 1);
    expect(summary.simulatedOnWindDrag).toBe(false);
    expect(summarizeOceanCurrentClimate(world({ mode: "off" }))).toEqual({
      status: { active: false, reason: "off" },
      effectIds: [],
      landMeanC: null,
      landPeakC: null,
      simulatedOnWindDrag: false
    });
  });

  it("loads the baked raster from public/climate under Node (load path of the simulation host)", async () => {
    setOceanCurrentClimateRasterForTests(undefined);
    expect(await loadOceanCurrentClimateRaster()).not.toBeNull();
  });
});
