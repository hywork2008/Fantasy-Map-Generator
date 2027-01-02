import { describe, expect, it } from "vitest";
import { JAPAN_ISLANDS_REGION } from "@/data/earthRegions";
import { getSecondRainSeason } from "./precipitation-generator";
import {
  generateAnnualPrecipitation,
  getPrecipitationWindDirections,
  type PrecipitationModelInput
} from "./precipitationModel";

function generate(precipitationPercent: number, winds: readonly number[] = [90, 90, 90, 90, 90, 90]) {
  const cellsX = 6;
  const cellsY = 6;
  const cellCount = cellsX * cellsY;
  const input: PrecipitationModelInput = {
    cellsX,
    cellsY,
    elevations: new Uint8Array(cellCount).fill(30),
    temperatures: new Int8Array(cellCount).fill(22),
    latN: 5,
    latS: -5,
    latT: 10,
    winds,
    resolutionModifier: 1,
    precipitationPercent
  };
  return generateAnnualPrecipitation(input);
}

describe("generateAnnualPrecipitation", () => {
  it("makes every identical land cell at least as wet when global moisture increases", () => {
    const standard = generate(100).precipitation;
    const veryWet = generate(450).precipitation;

    for (let cellId = 0; cellId < standard.length; cellId++) {
      expect(veryWet[cellId]).toBeGreaterThanOrEqual(standard[cellId]);
    }
  });

  it("saturates converging high-moisture paths instead of wrapping them into dry values", () => {
    const veryWet = generate(2000, [120, 120, 120, 120, 120, 120]).precipitation;

    expect(Array.from(veryWet).every(value => value >= 0 && value <= 255)).toBe(true);
    expect(Array.from(veryWet)).toContain(255);
    expect(Array.from(veryWet).filter(value => value < 20)).toHaveLength(0);
  });

  it("preserves rain-shadow variation while retaining the requested wind annotations", () => {
    const cellsX = 7;
    const cellsY = 5;
    const elevations = new Uint8Array(cellsX * cellsY).fill(30);
    for (let row = 0; row < cellsY; row++) elevations[row * cellsX + 3] = 90;
    const result = generateAnnualPrecipitation({
      cellsX,
      cellsY,
      elevations,
      temperatures: new Int8Array(cellsX * cellsY).fill(20),
      latN: 5,
      latS: -5,
      latT: 10,
      winds: [90, 90, 90, 90, 90, 90],
      resolutionModifier: 1,
      precipitationPercent: 100
    });

    expect(result.windDirections.westerly).toHaveLength(cellsY);
    expect(result.windDirections.easterly).toHaveLength(0);
    expect(result.precipitation[2]).toBeGreaterThan(result.precipitation[5]);
  });
});

describe("rain where the wind comes ashore", () => {
  it("falls by the same rule as on the land behind", () => {
    const cellsX = 12;
    const cellsY = 4;
    const { precipitation } = generateAnnualPrecipitation({
      cellsX,
      cellsY,
      elevations: Array.from({ length: cellsX * cellsY }, (_, i) => (i % cellsX < 4 ? 10 : 25)),
      temperatures: new Int8Array(cellsX * cellsY).fill(10),
      latN: 45,
      latS: 35,
      latT: 10,
      winds: [90, 90, 90, 90, 90, 90],
      resolutionModifier: 1,
      precipitationPercent: 100
    });
    const [shore, inland] = [precipitation[4], precipitation[5]];
    expect(inland).toBeGreaterThan(0);
    expect(shore).toBeGreaterThanOrEqual(inland);
    expect(shore).toBeLessThan(inland * 1.25);
  });
});

describe("moisture lost per cell", () => {
  /** Rain on the first and the eighth land cell of a flat coast under a west wind. */
  const coastAndInland = (latT: number, resolutionModifier = 1) => {
    const cellsX = 14;
    const cellsY = 10;
    const { precipitation } = generateAnnualPrecipitation({
      cellsX,
      cellsY,
      elevations: Array.from({ length: cellsX * cellsY }, (_, i) => (i % cellsX < 4 ? 10 : 25)),
      temperatures: new Int8Array(cellsX * cellsY).fill(10),
      latN: 45,
      latS: 45 - latT,
      latT,
      winds: [90, 90, 90, 90, 90, 90],
      resolutionModifier,
      precipitationPercent: 100
    });
    return [precipitation[4], precipitation[11]];
  };

  it("spreads the rain over more cells where cells are smaller than on an ordinary map", () => {
    const [coast, inland] = coastAndInland(3.5); // 39 km cells
    const [smallCoast, smallInland] = coastAndInland(1); // 11 km cells
    expect(smallCoast).toBeLessThan(coast);
    expect(smallCoast / smallInland).toBeLessThan(coast / inland);
  });

  it("leaves maps of larger cells as they are, and does not count a dense grid twice", () => {
    expect(coastAndInland(10)).toEqual(coastAndInland(3.5));
    // Four times the cells on the same area: half the cell size, the modifier's own √2.
    expect(coastAndInland(1.75, Math.SQRT2)).toEqual(coastAndInland(3.5, Math.SQRT2));
  });
});

describe("rain far from the sea", () => {
  /** A flat continent 70 cells (2,700 km) deep under a west wind. */
  const cellsX = 74;
  const cellsY = 4;
  const rain = (regionalMoisture?: number) =>
    generateAnnualPrecipitation({
      cellsX,
      cellsY,
      elevations: Array.from({ length: cellsX * cellsY }, (_, i) => (i % cellsX < 4 ? 10 : 25)),
      temperatures: new Int8Array(cellsX * cellsY).fill(10),
      latN: 45.7,
      latS: 44.3,
      latT: 1.4,
      winds: [90, 90, 90, 90, 90, 90],
      regionalMoisture,
      resolutionModifier: 1,
      precipitationPercent: 100
    }).precipitation;

  it("thins out inland but never stops, as the land gives moisture back", () => {
    const row = rain();
    expect(row[60]).toBeGreaterThanOrEqual(2);
    expect(row[60]).toBeLessThan(row[4]);
  });

  it("does not pour the wind's whole moisture on the cell below a high range or at the map's edge", () => {
    const flat = rain();
    const withRange = generateAnnualPrecipitation({
      cellsX,
      cellsY,
      elevations: Array.from({ length: cellsX * cellsY }, (_, i) =>
        i % cellsX < 4 ? 10 : i % cellsX === 20 ? 95 : 25
      ),
      temperatures: new Int8Array(cellsX * cellsY).fill(10),
      latN: 45.7,
      latS: 44.3,
      latT: 1.4,
      winds: [90, 90, 90, 90, 90, 90],
      resolutionModifier: 1,
      precipitationPercent: 100
    }).precipitation;
    expect(withRange[19]).toBeGreaterThan(flat[19]);
    expect(withRange[19]).toBeLessThanOrEqual(40);
    // The summit gets rain of its own, and the land behind less than without the range.
    expect(withRange[20]).toBeGreaterThan(0);
    const behind = (row: Uint8Array) => row.slice(21, 41).reduce((sum, value) => sum + value, 0);
    expect(behind(withRange)).toBeGreaterThan(0);
    expect(behind(withRange)).toBeLessThan(behind(flat));
    // The last row, where nothing lies past the edge.
    const last = cellsX * cellsY - 1;
    expect(flat[last]).toBeLessThanOrEqual(flat[last - 1]);
  });

  it("falls on frozen summits too", () => {
    const summit = { elevation: 95, temperature: -8 };
    const { precipitation } = generateAnnualPrecipitation({
      cellsX,
      cellsY,
      elevations: Array.from({ length: cellsX * cellsY }, (_, i) =>
        i % cellsX < 4 ? 10 : i % cellsX === 20 ? summit.elevation : 25
      ),
      temperatures: Array.from({ length: cellsX * cellsY }, (_, i) => (i % cellsX === 20 ? summit.temperature : 10)),
      latN: 45.7,
      latS: 44.3,
      latT: 1.4,
      winds: [90, 90, 90, 90, 90, 90],
      resolutionModifier: 1,
      precipitationPercent: 100
    });
    expect(precipitation[20]).toBeGreaterThan(0);
  });

  it("grows with the region's own moisture", () => {
    expect(rain(1)).toEqual(rain());
    expect(rain(1.4)[4]).toBeGreaterThan(rain()[4]);
  });
});

describe("second rain season", () => {
  /** A 12 × 6 island behind a ridge on its western side, so a west wind leaves the east dry. */
  const cellsX = 12;
  const cellsY = 6;
  const elevations = Array.from({ length: cellsX * cellsY }, (_, i) => {
    const x = i % cellsX;
    return x < 2 || x > 9 ? 10 : x === 3 ? 90 : 25;
  });
  const input = {
    cellsX,
    cellsY,
    elevations,
    temperatures: elevations.map(() => 15),
    latN: 45,
    latS: 35,
    latT: 10,
    winds: [90, 90, 90, 90, 90, 90],
    resolutionModifier: 1,
    precipitationPercent: 100
  };
  const east = [270, 270, 270, 270, 270, 270];
  const leeCell = 8 + 2 * cellsX;

  it("wets the lee side in proportion to the season's share", () => {
    const rain = (share: number) =>
      generateAnnualPrecipitation({ ...input, secondSeason: { winds: east, share } }).precipitation;
    const west = generateAnnualPrecipitation(input).precipitation;
    const easterly = generateAnnualPrecipitation({ ...input, winds: east }).precipitation;
    expect(rain(0)).toEqual(west);
    expect(rain(1)).toEqual(easterly);
    expect(rain(0.5)[leeCell]).toBeGreaterThan(west[leeCell]);
    expect(Math.abs(rain(0.5)[leeCell] - (west[leeCell] + easterly[leeCell]) / 2)).toBeLessThanOrEqual(1);
  });

  it("reports the wind sources of both seasons, as the renderer reads them", () => {
    const secondSeason = { winds: east, share: 0.5 };
    const { windDirections } = generateAnnualPrecipitation({ ...input, secondSeason });
    expect(windDirections.westerly).toHaveLength(cellsY);
    expect(windDirections.easterly).toHaveLength(cellsY);
    expect(getPrecipitationWindDirections({ ...input, cellCount: elevations.length, secondSeason })).toEqual(
      windDirections
    );
  });

  it("applies only on an Earth-region map with two seasons that still shows the region's window", () => {
    const { north: latN, south: latS, west: lonW, east: lonE } = JAPAN_ISLANDS_REGION;
    const window = { latN, latS, lonW, lonE };
    const world = (id: string | undefined, mapCoordinates = window) => ({
      options: { earthRegion: id ? { id } : undefined, winds: input.winds },
      mapCoordinates
    });
    expect(getSecondRainSeason(world("japan-islands"))).toEqual({ winds: east, share: 0.3 });
    expect(getSecondRainSeason(world("japan-islands", { ...window, latN: 60, latS: 43.3 }))).toBeUndefined();
    expect(getSecondRainSeason(world("japan"))).toBeUndefined();
    expect(getSecondRainSeason(world(undefined))).toBeUndefined();
  });
});

describe("getPrecipitationWindDirections", () => {
  it("matches the wind directions of the model run, so the renderer can draw them alone", () => {
    for (const winds of [
      [90, 90, 90, 90, 90, 90],
      [225, 45, 225, 315, 135, 315],
      [0, 180, 270, 45, 300, 120]
    ]) {
      expect(getPrecipitationWindDirections({ cellCount: 36, cellsX: 6, cellsY: 6, latN: 5, latT: 10, winds })).toEqual(
        generate(100, winds).windDirections
      );
    }
  });
});
