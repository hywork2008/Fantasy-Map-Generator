import { describe, expect, it } from "vitest";
import { EUROPE_REGION } from "@/data/earthRegions";
import type { PolygonRings } from "@/types/geoJsonImport";
import { getCoordinates } from "@/utils/commonUtils";
import { earthRegionGeoref, georefMapToLonLat } from "@/utils/localTerrainGeoref";
import { mapPointToLonLat } from "./earthRegionRaster";
import {
  createGeoJsonProjection,
  defaultCoordinateMode,
  distanceToPart,
  geoBounds,
  isInsidePart,
  partCenter,
  projectParts
} from "./geoJsonProjection";

const size = { graphWidth: 1000, graphHeight: 1044 };
const georef = earthRegionGeoref(EUROPE_REGION, size.graphWidth, size.graphHeight)!;
const mapCoordinates = { lonW: -20, lonT: 40, latN: 60, latT: 30 };
const square = (x: number, y: number, side: number): [number, number][] => [
  [x, y],
  [x + side, y],
  [x + side, y + side],
  [x, y + side],
  [x, y]
];

describe("createGeoJsonProjection", () => {
  it("puts degrees where the region's terrain was sampled, even if the climate window moved", () => {
    const projection = createGeoJsonProjection("earth-region", { ...size, georef, mapCoordinates })!;
    for (const point of [
      [0, 0],
      [412.5, 633.1],
      [1000, 1044]
    ] as const) {
      const { lon, lat } = georefMapToLonLat(georef, ...point);
      const sampled = mapPointToLonLat(EUROPE_REGION, size.graphWidth, size.graphHeight, ...point);
      expect(sampled.lon).toBeCloseTo(lon, 9);
      expect(sampled.lat).toBeCloseTo(lat, 9);
      const [x, y] = projection.toMap(lon, lat);
      expect(x).toBeCloseTo(point[0], 6);
      expect(y).toBeCloseTo(point[1], 6);
    }
    expect(projection.kmPerPixel).toBeCloseTo((37.5 * 110.57) / 1044, 6);
  });

  it("reverses the coordinates of the GeoJSON exports", () => {
    const projection = createGeoJsonProjection("map-coordinates", { ...size, mapCoordinates })!;
    for (const [x, y] of [
      [0, 0],
      [333.3, 871.2]
    ]) {
      const [lon, lat] = getCoordinates(x, y, mapCoordinates, size.graphWidth, size.graphHeight, 4);
      const [backX, backY] = projection.toMap(lon, lat);
      // The exports round to 4 decimals, about 0.001 px here.
      expect(Math.hypot(backX - x, backY - y)).toBeLessThan(0.01);
    }
  });

  it("fits a file into the map without stretching it", () => {
    const bounds = geoBounds([
      [0, 50],
      [10, 60]
    ]);
    const target = { x: 100, y: 200, width: 400, height: 800 };
    const projection = createGeoJsonProjection("fit-bounds", size, { bounds, target })!;
    const [west, north] = projection.toMap(0, 60);
    const [east, south] = projection.toMap(10, 50);
    expect(west).toBeCloseTo(100, 6);
    expect(east).toBeCloseTo(500, 6);
    expect((north + south) / 2).toBeCloseTo(600, 6);
    // Ten degrees of longitude at 55 N against ten of latitude, in kilometres.
    expect((east - west) / (south - north)).toBeCloseTo((111.32 * Math.cos((55 * Math.PI) / 180)) / 110.57, 6);
    expect(projection.kmPerPixel).toBeCloseTo(1105.7 / (south - north), 6);
  });

  it("chooses the mode the map allows and refuses one it does not", () => {
    expect(defaultCoordinateMode({ ...size, georef, mapCoordinates })).toBe("earth-region");
    expect(defaultCoordinateMode({ ...size, mapCoordinates })).toBe("map-coordinates");
    expect(defaultCoordinateMode({ ...size, mapCoordinates: { lonW: 1 } })).toBe("fit-bounds");
    expect(createGeoJsonProjection("earth-region", size)).toBeNull();
    expect(createGeoJsonProjection("map-coordinates", size)).toBeNull();
    expect(createGeoJsonProjection("fit-bounds", size, { bounds: geoBounds([]) })).toBeNull();
  });
});

describe("projected parts", () => {
  const plain = {
    mode: "fit-bounds",
    kmPerPixel: 1,
    toMap: (x: number, y: number): [number, number] => [x, y]
  } as const;

  it("leaves the holes out of the inside and of the area", () => {
    const polygon: PolygonRings = [square(0, 0, 10), square(4, 4, 2)];
    const [part] = projectParts([polygon], plain);
    expect(part.netArea).toBe(96);
    expect(isInsidePart(part, 2, 2)).toBe(true);
    expect(isInsidePart(part, 5, 5)).toBe(false);
    expect(isInsidePart(part, 11, 5)).toBe(false);
    expect(partCenter(part)).toEqual([5, 5]);
    expect(distanceToPart(part, 13, 14)).toBe(5);
  });

  it("splits a multipolygon and drops an outline without area", () => {
    const line: [number, number][] = [
      [0, 0],
      [5, 5],
      [0, 0]
    ];
    expect(projectParts([[square(0, 0, 2)], [line], [square(5, 5, 1)]], plain).map(part => part.netArea)).toEqual([
      4, 1
    ]);
  });
});
