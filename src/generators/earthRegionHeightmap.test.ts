import { describe, expect, it } from "vitest";
import { appServices } from "@/context/appServices";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { HeightThreshold } from "@/data/constants";
import { earthRegionAspect, earthRegionFitGraph, KM_PER_DEG_LAT, KM_PER_DEG_LON_EQUATOR } from "@/data/earthConfig";
import {
  ANCIENT_ROME_REGION,
  ARABIA_REGION,
  ATLANTICS_REGION,
  BRITAIN_REGION,
  CARIBBEAN_REGION,
  EAST_ASIA_REGION,
  EUROPE_CENTRAL_REGION,
  EUROPE_REGION,
  INDIAN_OCEAN_REGION,
  JAPAN_ISLANDS_REGION,
  JAPAN_REGION,
  MEDITERRANEAN_SEA_REGION
} from "@/data/earthRegions";
import { setTestSettings } from "@/test-support/settings";
import { loadEarthRaster } from "./earthRegionHeightmap";
import { lonLatToMapPoint, mapPointToLonLat, sampleLand } from "./earthRegionRaster";
import { generateGrid } from "./grid-generator";
import { HeightmapGenerator } from "./heightmap-generator";

const MAX_GRAPH_WIDTH = 960;
const MAX_GRAPH_HEIGHT = 540;
const EAST_ASIA_GRAPH = earthRegionFitGraph(EAST_ASIA_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const JAPAN_GRAPH = earthRegionFitGraph(JAPAN_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const BRITAIN_GRAPH = earthRegionFitGraph(BRITAIN_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const MED_GRAPH = earthRegionFitGraph(MEDITERRANEAN_SEA_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const EUROPE_CENTRAL_GRAPH = earthRegionFitGraph(EUROPE_CENTRAL_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const ATLANTICS_GRAPH = earthRegionFitGraph(ATLANTICS_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const CARIBBEAN_GRAPH = earthRegionFitGraph(CARIBBEAN_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const EUROPE_GRAPH = earthRegionFitGraph(EUROPE_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const INDIAN_OCEAN_GRAPH = earthRegionFitGraph(INDIAN_OCEAN_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const ARABIA_GRAPH = earthRegionFitGraph(ARABIA_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);
const ANCIENT_ROME_GRAPH = earthRegionFitGraph(ANCIENT_ROME_REGION, MAX_GRAPH_WIDTH, MAX_GRAPH_HEIGHT);

const LANDMARKS = {
  kanto: { lon: 139.75, lat: 36.0 },
  nobi: { lon: 136.75, lat: 35.25 },
  osaka: { lon: 135.52, lat: 34.78 },
  hokkaido: { lon: 142.9, lat: 43.5 },
  shikoku: { lon: 133.5, lat: 33.7 },
  kyushu: { lon: 130.8, lat: 32.8 },
  tokyoBay: { lon: 139.95, lat: 35.35 }
};

const CAPES = {
  capeSoya: { lon: 141.94, lat: 45.52 },
  capeSata: { lon: 130.66, lat: 30.99 }
};

function nearestCell(grid: ReturnType<typeof generateGrid>, lon: number, lat: number, heights?: Uint8Array): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(EAST_ASIA_REGION, EAST_ASIA_GRAPH.width, EAST_ASIA_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function landComponentId(heights: Uint8Array, grid: ReturnType<typeof generateGrid>, start: number): number {
  if (heights[start] < HeightThreshold.WATER_MAX_HEIGHT) return -1;
  const seen = new Uint8Array(heights.length);
  const stack = [start];
  seen[start] = 1;
  let min = start;
  while (stack.length) {
    const cell = stack.pop()!;
    if (cell < min) min = cell;
    for (const neighbor of grid.cells.c[cell] ?? []) {
      if (seen[neighbor] || heights[neighbor] < HeightThreshold.WATER_MAX_HEIGHT) continue;
      seen[neighbor] = 1;
      stack.push(neighbor);
    }
  }
  return min;
}

async function generateEastAsia(points = 4) {
  worldContext.graphWidth = EAST_ASIA_GRAPH.width;
  worldContext.graphHeight = EAST_ASIA_GRAPH.height;
  setTestSettings({ points, template: "east-asia", heightExponent: 1.8 });
  const grid = generateGrid("earth-asia-test", EAST_ASIA_GRAPH.width, EAST_ASIA_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

describe("fromEarthRegion east-asia", () => {
  it("keeps Kanto, Nobi and Osaka plains as land", async () => {
    const { grid, heights } = await generateEastAsia(4);
    for (const name of ["kanto", "nobi", "osaka"] as const) {
      const place = LANDMARKS[name];
      const cell = nearestCell(grid, place.lon, place.lat, heights);
      expect(heights[cell], name).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
      const here = mapPointToLonLat(
        EAST_ASIA_REGION,
        EAST_ASIA_GRAPH.width,
        EAST_ASIA_GRAPH.height,
        ...grid.points[cell]
      );
      expect(Math.hypot(here.lon - place.lon, here.lat - place.lat), `${name} too far`).toBeLessThan(0.7);
    }
  }, 20000);

  // EAST_ASIA_REGION intentionally has no `topology.keepStraits` (see the doc comment on
  // EAST_ASIA_REGION in earthRegions.ts): at this bbox's ~2x coarser grid, reusing JAPAN_STRAITS's
  // carve radii forced 90+ km-wide corridors across the Seto Inland Sea and Kanmon, swallowing the
  // real Sanyo coastal plain. Without that forcing, Honshu/Shikoku/Kyushu can fuse into one
  // component here — only Hokkaido (behind the wider, naturally-deep Tsugaru Strait) reliably
  // stays separate. Use JAPAN_REGION when Honshu/Shikoku/Kyushu must render as distinct landmasses.
  it("keeps Hokkaido separate from the Honshu/Shikoku/Kyushu mainland", async () => {
    const { grid, heights } = await generateEastAsia(6);
    const hokkaido = landComponentId(
      heights,
      grid,
      nearestCell(grid, LANDMARKS.hokkaido.lon, LANDMARKS.hokkaido.lat, heights)
    );
    const honshu = landComponentId(heights, grid, nearestCell(grid, LANDMARKS.kanto.lon, LANDMARKS.kanto.lat, heights));
    expect(hokkaido, "hokkaido land").toBeGreaterThanOrEqual(0);
    expect(honshu, "honshu land").toBeGreaterThanOrEqual(0);
    expect(hokkaido !== honshu, `Hokkaido-Honshu ${hokkaido}/${honshu}`).toBe(true);
  }, 20000);
});

async function generateJapan(points = 4) {
  worldContext.graphWidth = JAPAN_GRAPH.width;
  worldContext.graphHeight = JAPAN_GRAPH.height;
  setTestSettings({ points, template: "japan", heightExponent: 1.8 });
  const grid = generateGrid("earth-japan-test", JAPAN_GRAPH.width, JAPAN_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

function nearestJapanCell(
  grid: ReturnType<typeof generateGrid>,
  lon: number,
  lat: number,
  heights?: Uint8Array
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(JAPAN_REGION, JAPAN_GRAPH.width, JAPAN_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

const OFF_FRAME = {
  okinawa: { lon: 127.68, lat: 26.21 }
};

const IN_FRAME = {
  tsushima: { lon: 129.33, lat: 34.38 },
  sado: { lon: 138.37, lat: 38.02 },
  awaji: { lon: 134.83, lat: 34.33 },
  oki: { lon: 133.28, lat: 36.17 }
};

function isInsideJapanBbox(lon: number, lat: number): boolean {
  return lon >= JAPAN_REGION.west && lon <= JAPAN_REGION.east && lat >= JAPAN_REGION.south && lat <= JAPAN_REGION.north;
}

function waterCellsAlong(
  grid: ReturnType<typeof generateGrid>,
  heights: Uint8Array,
  pred: (lon: number, lat: number) => boolean
): { lon: number; lat: number }[] {
  const cells: { lon: number; lat: number }[] = [];
  for (let i = 0; i < grid.points.length; i++) {
    if (heights[i] >= HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(JAPAN_REGION, JAPAN_GRAPH.width, JAPAN_GRAPH.height, x, y);
    if (pred(here.lon, here.lat)) cells.push(here);
  }
  return cells;
}

describe("fromEarthRegion japan", () => {
  it("frames Kyushu in the south-west and Hokkaido in the north-east", () => {
    expect(JAPAN_REGION.west).toBeCloseTo(118.5, 5);
    expect(JAPAN_REGION.south).toBeCloseTo(29.9, 5);
    expect(JAPAN_REGION.east).toBeCloseTo(146.4, 5);
    expect(JAPAN_REGION.north).toBeCloseTo(46.6, 5);
    expect(JAPAN_REGION.north - CAPES.capeSoya.lat).toBeGreaterThan(0.8);
    expect(CAPES.capeSata.lat - JAPAN_REGION.south).toBeGreaterThan(0.8);
    expect(isInsideJapanBbox(LANDMARKS.kyushu.lon, LANDMARKS.kyushu.lat)).toBe(true);
    expect(isInsideJapanBbox(LANDMARKS.hokkaido.lon, LANDMARKS.hokkaido.lat)).toBe(true);
    expect(isInsideJapanBbox(CAPES.capeSoya.lon, CAPES.capeSoya.lat)).toBe(true);
    expect(isInsideJapanBbox(CAPES.capeSata.lon, CAPES.capeSata.lat)).toBe(true);
    expect(isInsideJapanBbox(121.5, 37.0), "Yellow Sea").toBe(true);
    expect(isInsideJapanBbox(OFF_FRAME.okinawa.lon, OFF_FRAME.okinawa.lat)).toBe(false);
    for (const [name, place] of Object.entries(IN_FRAME)) {
      expect(isInsideJapanBbox(place.lon, place.lat), name).toBe(true);
    }
  });

  it("does not stretch Japan to the window aspect", () => {
    const midLat = ((JAPAN_REGION.north + JAPAN_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(JAPAN_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(JAPAN_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(JAPAN_REGION, fitted.width, fitted.height, 137.5, 38.25);
      const east = lonLatToMapPoint(JAPAN_REGION, fitted.width, fitted.height, 138.5, 38.25);
      const north = lonLatToMapPoint(JAPAN_REGION, fitted.width, fitted.height, 137.5, 39.25);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 3);
    }
  });

  it("keeps Kanto as land and the four home islands separate", async () => {
    const { grid, heights } = await generateJapan(6);
    const kanto = nearestJapanCell(grid, LANDMARKS.kanto.lon, LANDMARKS.kanto.lat, heights);
    expect(heights[kanto]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    const here = mapPointToLonLat(JAPAN_REGION, JAPAN_GRAPH.width, JAPAN_GRAPH.height, ...grid.points[kanto]);
    expect(Math.hypot(here.lon - LANDMARKS.kanto.lon, here.lat - LANDMARKS.kanto.lat)).toBeLessThan(0.4);

    const kyushuCell = nearestJapanCell(grid, LANDMARKS.kyushu.lon, LANDMARKS.kyushu.lat, heights);
    const hokkaidoCell = nearestJapanCell(grid, LANDMARKS.hokkaido.lon, LANDMARKS.hokkaido.lat, heights);
    const [kx, ky] = grid.points[kyushuCell];
    const [hx, hy] = grid.points[hokkaidoCell];
    expect(kx, "Kyushu is on the western half").toBeLessThan(JAPAN_GRAPH.width / 2);
    expect(ky, "Kyushu is on the southern half").toBeGreaterThan(JAPAN_GRAPH.height / 2);
    expect(hx, "Hokkaido is on the eastern half").toBeGreaterThan(JAPAN_GRAPH.width / 2);
    expect(hy, "Hokkaido is on the northern half").toBeLessThan(JAPAN_GRAPH.height / 2);

    const hokkaido = landComponentId(heights, grid, hokkaidoCell);
    const honshu = landComponentId(heights, grid, nearestJapanCell(grid, LANDMARKS.kanto.lon, LANDMARKS.kanto.lat));
    const shikoku = landComponentId(
      heights,
      grid,
      nearestJapanCell(grid, LANDMARKS.shikoku.lon, LANDMARKS.shikoku.lat)
    );
    const kyushu = landComponentId(heights, grid, kyushuCell);
    expect(hokkaido, "hokkaido land").toBeGreaterThanOrEqual(0);
    expect(honshu, "honshu land").toBeGreaterThanOrEqual(0);
    expect(shikoku, "shikoku land").toBeGreaterThanOrEqual(0);
    expect(kyushu, "kyushu land").toBeGreaterThanOrEqual(0);
    expect(hokkaido !== honshu, `Hokkaido-Honshu ${hokkaido}/${honshu}`).toBe(true);
    expect(honshu !== shikoku, `Honshu-Shikoku ${honshu}/${shikoku}`).toBe(true);
    expect(honshu !== kyushu, `Honshu-Kyushu ${honshu}/${kyushu}`).toBe(true);
    expect(shikoku !== kyushu, `Shikoku-Kyushu ${shikoku}/${kyushu}`).toBe(true);

    const raster = await loadEarthRaster(JAPAN_REGION);
    for (const [name, place] of Object.entries(IN_FRAME)) {
      expect(sampleLand(raster, place.lon, place.lat), `${name} raster`).toBe(true);
    }
    expect(sampleLand(raster, 129.07, 35.18), "Busan").toBe(true);
    expect(sampleLand(raster, 131.89, 43.12), "Vladivostok").toBe(true);
  }, 20000);

  it("keeps a coastal sea corridor north of Cape Soya and south of Cape Sata", async () => {
    const { grid, heights } = await generateJapan(4);
    const soyaLand = nearestJapanCell(grid, CAPES.capeSoya.lon, CAPES.capeSoya.lat, heights);
    const sataLand = nearestJapanCell(grid, CAPES.capeSata.lon, CAPES.capeSata.lat, heights);
    expect(heights[soyaLand]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    expect(heights[sataLand]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);

    const northSea = waterCellsAlong(
      grid,
      heights,
      (lon, lat) => lat > CAPES.capeSoya.lat + 0.15 && lon > 141.2 && lon < 142.7
    );
    expect(northSea.length, "water north of Cape Soya").toBeGreaterThan(4);
    const northSpan = Math.max(...northSea.map(c => c.lon)) - Math.min(...northSea.map(c => c.lon));
    expect(northSpan, "north-coast passage is not a single pinch cell").toBeGreaterThan(0.5);

    const southSea = waterCellsAlong(
      grid,
      heights,
      (lon, lat) => lat < CAPES.capeSata.lat - 0.15 && lon > 130.2 && lon < 131.2
    );
    expect(southSea.length, "water south of Cape Sata").toBeGreaterThan(4);
    const southSpan = Math.max(...southSea.map(c => c.lon)) - Math.min(...southSea.map(c => c.lon));
    expect(southSpan, "south-coast passage is not a single pinch cell").toBeGreaterThan(0.4);
  }, 20000);
});

describe("japan-islands", () => {
  it("turns the neighbouring countries into sea and leaves the Japanese islands as they are", async () => {
    const islands = await loadEarthRaster(JAPAN_ISLANDS_REGION);
    const theatre = await loadEarthRaster(JAPAN_REGION);
    const neighbours = {
      busan: [129.07, 35.18],
      vladivostok: [131.89, 43.12],
      jeju: [126.55, 33.38],
      ulleungdo: [130.87, 37.5],
      sakhalin: [142.2, 46.5]
    };
    for (const [name, [lon, lat]] of Object.entries(neighbours)) {
      expect(sampleLand(theatre, lon, lat), `${name} in japan`).toBe(true);
      expect(sampleLand(islands, lon, lat), `${name} in japan-islands`).toBe(false);
    }
    const kept = {
      ...Object.fromEntries(Object.entries({ ...LANDMARKS, ...IN_FRAME }).map(([id, p]) => [id, [p.lon, p.lat]])),
      goto: [128.75, 32.7],
      rishiri: [141.24, 45.18],
      kunashiri: [145.9, 44.1]
    };
    for (const [name, [lon, lat]] of Object.entries(kept))
      expect(sampleLand(islands, lon, lat), name).toBe(sampleLand(theatre, lon, lat));
    for (const name of ["tsushima", "oki", "sado", "goto", "rishiri", "kunashiri"])
      expect(sampleLand(islands, kept[name][0], kept[name][1]), name).toBe(true);
  }, 20000);
});

const BRITAIN_LANDMARKS = {
  london: { lon: -0.12, lat: 51.51 },
  manchester: { lon: -2.24, lat: 53.48 },
  dublin: { lon: -6.26, lat: 53.35 },
  cork: { lon: -8.47, lat: 51.9 },
  edinburgh: { lon: -3.19, lat: 55.95 },
  shetland: { lon: -1.27, lat: 60.38 },
  landsEnd: { lon: -5.72, lat: 50.07 },
  dover: { lon: 1.32, lat: 51.13 }
};

const BRITAIN_IN_FRAME = {
  man: { lon: -4.5, lat: 54.23 },
  wight: { lon: -1.3, lat: 50.67 },
  anglesey: { lon: -4.38, lat: 53.28 },
  calais: { lon: 1.86, lat: 50.95 }
};

async function generateBritain(points = 4, request: { precreatedVolcanism?: boolean } = {}) {
  worldContext.graphWidth = BRITAIN_GRAPH.width;
  worldContext.graphHeight = BRITAIN_GRAPH.height;
  setTestSettings({ points, template: "britain", heightExponent: 1.8 });
  const grid = generateGrid("earth-britain-test", BRITAIN_GRAPH.width, BRITAIN_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid, request);
  return { grid, heights };
}

function nearestBritainCell(
  grid: ReturnType<typeof generateGrid>,
  lon: number,
  lat: number,
  heights?: Uint8Array
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(BRITAIN_REGION, BRITAIN_GRAPH.width, BRITAIN_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function britainWaterAlong(
  grid: ReturnType<typeof generateGrid>,
  heights: Uint8Array,
  pred: (lon: number, lat: number) => boolean
): { lon: number; lat: number }[] {
  const cells: { lon: number; lat: number }[] = [];
  for (let i = 0; i < grid.points.length; i++) {
    if (heights[i] >= HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(BRITAIN_REGION, BRITAIN_GRAPH.width, BRITAIN_GRAPH.height, x, y);
    if (pred(here.lon, here.lat)) cells.push(here);
  }
  return cells;
}

function isInsideBritainBbox(lon: number, lat: number): boolean {
  return (
    lon >= BRITAIN_REGION.west &&
    lon <= BRITAIN_REGION.east &&
    lat >= BRITAIN_REGION.south &&
    lat <= BRITAIN_REGION.north
  );
}

describe("fromEarthRegion britain", () => {
  it("frames western Ireland in the south-west and Shetland in the north-east", () => {
    expect(BRITAIN_REGION.west).toBeCloseTo(-11.5, 5);
    expect(BRITAIN_REGION.east).toBeCloseTo(3.0, 5);
    expect(BRITAIN_REGION.south).toBeCloseTo(49.0, 5);
    expect(BRITAIN_REGION.north).toBeCloseTo(61.7, 5);
    expect(BRITAIN_REGION.north - BRITAIN_LANDMARKS.shetland.lat).toBeGreaterThan(0.8);
    expect(BRITAIN_LANDMARKS.landsEnd.lat - BRITAIN_REGION.south).toBeGreaterThan(0.8);
    expect(BRITAIN_REGION.east - BRITAIN_LANDMARKS.dover.lon).toBeGreaterThan(1);
    expect(isInsideBritainBbox(BRITAIN_LANDMARKS.cork.lon, BRITAIN_LANDMARKS.cork.lat)).toBe(true);
    expect(isInsideBritainBbox(BRITAIN_LANDMARKS.shetland.lon, BRITAIN_LANDMARKS.shetland.lat)).toBe(true);
    expect(isInsideBritainBbox(-19, 64.8), "Iceland").toBe(false);
    for (const [name, place] of Object.entries(BRITAIN_IN_FRAME)) {
      expect(isInsideBritainBbox(place.lon, place.lat), name).toBe(true);
    }
  });

  it("does not stretch Britain to the window aspect", () => {
    const midLat = ((BRITAIN_REGION.north + BRITAIN_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(BRITAIN_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(BRITAIN_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(BRITAIN_REGION, fitted.width, fitted.height, -4.25, 55.35);
      const east = lonLatToMapPoint(BRITAIN_REGION, fitted.width, fitted.height, -3.25, 55.35);
      const north = lonLatToMapPoint(BRITAIN_REGION, fitted.width, fitted.height, -4.25, 56.35);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 3);
    }
  });

  it("keeps London as land and Ireland separate from Great Britain", async () => {
    const { grid, heights } = await generateBritain(6);
    const london = nearestBritainCell(grid, BRITAIN_LANDMARKS.london.lon, BRITAIN_LANDMARKS.london.lat, heights);
    expect(heights[london]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    const here = mapPointToLonLat(BRITAIN_REGION, BRITAIN_GRAPH.width, BRITAIN_GRAPH.height, ...grid.points[london]);
    expect(Math.hypot(here.lon - BRITAIN_LANDMARKS.london.lon, here.lat - BRITAIN_LANDMARKS.london.lat)).toBeLessThan(
      0.4
    );

    const ireland = landComponentId(
      heights,
      grid,
      nearestBritainCell(grid, BRITAIN_LANDMARKS.dublin.lon, BRITAIN_LANDMARKS.dublin.lat, heights)
    );
    const britain = landComponentId(heights, grid, london);
    const france = landComponentId(
      heights,
      grid,
      nearestBritainCell(grid, BRITAIN_IN_FRAME.calais.lon, BRITAIN_IN_FRAME.calais.lat, heights)
    );
    expect(ireland, "ireland land").toBeGreaterThanOrEqual(0);
    expect(britain, "britain land").toBeGreaterThanOrEqual(0);
    expect(france, "calais land").toBeGreaterThanOrEqual(0);
    expect(ireland !== britain, `Ireland-Britain ${ireland}/${britain}`).toBe(true);
    expect(britain !== france, `Britain-France ${britain}/${france}`).toBe(true);

    const raster = await loadEarthRaster(BRITAIN_REGION);
    for (const [name, place] of Object.entries(BRITAIN_IN_FRAME)) {
      expect(sampleLand(raster, place.lon, place.lat), `${name} raster`).toBe(true);
    }
    expect(sampleLand(raster, BRITAIN_LANDMARKS.shetland.lon, BRITAIN_LANDMARKS.shetland.lat), "Shetland").toBe(true);
  }, 20000);

  it("places a volcano only when Volcanism chance is set explicitly (locked)", async () => {
    // The settings model passes a locked Volcanism chance as `precreatedVolcanism` (fixedGenerationValues()).
    try {
      setTestSettings({ volcanismChance: 100 });
      const unlocked = await generateBritain(4);
      expect(unlocked.grid.volcanoes ?? []).toEqual([]);
      expect(unlocked.grid.cells.volcanic?.some(v => v > 0) ?? false).toBe(false);

      const locked = await generateBritain(4, { precreatedVolcanism: true });
      expect(locked.grid.volcanoes).toHaveLength(1);
      const { peakCell } = locked.grid.volcanoes![0];
      expect(locked.heights[peakCell]).toBe(HeightThreshold.WATER_MAX_HEIGHT - 1);
      // Only the crater cell differs from the unlocked heights.
      const changed = locked.heights.reduce((n, h, i) => n + (h !== unlocked.heights[i] ? 1 : 0), 0);
      expect(changed).toBe(1);
    } finally {
      setTestSettings({ volcanismChance: 30 });
    }
  }, 20000);

  it("keeps a coastal sea corridor through the Strait of Dover", async () => {
    const { grid, heights } = await generateBritain(4);
    const doverLand = nearestBritainCell(grid, BRITAIN_LANDMARKS.dover.lon, BRITAIN_LANDMARKS.dover.lat, heights);
    expect(heights[doverLand]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);

    const channel = britainWaterAlong(
      grid,
      heights,
      (lon, lat) => lon > 1.15 && lon < 1.85 && lat > 50.85 && lat < 51.2
    );
    expect(channel.length, "water in the Strait of Dover").toBeGreaterThan(3);
    const span = Math.max(...channel.map(c => c.lat)) - Math.min(...channel.map(c => c.lat));
    expect(span, "Dover passage is not a single pinch cell").toBeGreaterThan(0.15);
  }, 20000);
});

const MED_LANDMARKS = {
  gibraltar: { lon: -5.35, lat: 36.14 },
  cadiz: { lon: -6.29, lat: 36.53 },
  venice: { lon: 12.34, lat: 45.44 },
  tunis: { lon: 10.18, lat: 36.81 },
  alexandria: { lon: 29.92, lat: 31.2 },
  palermo: { lon: 13.36, lat: 38.12 },
  cagliari: { lon: 9.11, lat: 39.22 },
  ajaccio: { lon: 8.74, lat: 41.93 },
  nicosia: { lon: 33.38, lat: 35.17 }
};

const MED_IN_FRAME = {
  sicily: { lon: 13.36, lat: 38.12 },
  sardinia: { lon: 9.11, lat: 39.22 },
  corsica: { lon: 8.74, lat: 41.93 },
  crete: { lon: 24.9, lat: 35.2 },
  cyprus: { lon: 33.38, lat: 35.17 },
  mallorca: { lon: 2.65, lat: 39.57 },
  malta: { lon: 14.38, lat: 35.9 }
};

async function generateMediterranean(points = 4) {
  worldContext.graphWidth = MED_GRAPH.width;
  worldContext.graphHeight = MED_GRAPH.height;
  setTestSettings({ points, template: "mediterranean-sea", heightExponent: 1.8 });
  const grid = generateGrid("earth-med-test", MED_GRAPH.width, MED_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

function nearestMedCell(grid: ReturnType<typeof generateGrid>, lon: number, lat: number, heights?: Uint8Array): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(MEDITERRANEAN_SEA_REGION, MED_GRAPH.width, MED_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function medWaterAlong(
  grid: ReturnType<typeof generateGrid>,
  heights: Uint8Array,
  pred: (lon: number, lat: number) => boolean
): { lon: number; lat: number }[] {
  const cells: { lon: number; lat: number }[] = [];
  for (let i = 0; i < grid.points.length; i++) {
    if (heights[i] >= HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(MEDITERRANEAN_SEA_REGION, MED_GRAPH.width, MED_GRAPH.height, x, y);
    if (pred(here.lon, here.lat)) cells.push(here);
  }
  return cells;
}

function isInsideMedBbox(lon: number, lat: number): boolean {
  return (
    lon >= MEDITERRANEAN_SEA_REGION.west &&
    lon <= MEDITERRANEAN_SEA_REGION.east &&
    lat >= MEDITERRANEAN_SEA_REGION.south &&
    lat <= MEDITERRANEAN_SEA_REGION.north
  );
}

describe("fromEarthRegion mediterranean-sea", () => {
  it("frames Gibraltar in the west and the Levant in the east", () => {
    expect(MEDITERRANEAN_SEA_REGION.west).toBeCloseTo(-7, 5);
    expect(MEDITERRANEAN_SEA_REGION.east).toBeCloseTo(36.8, 5);
    expect(MEDITERRANEAN_SEA_REGION.south).toBeCloseTo(29.8, 5);
    expect(MEDITERRANEAN_SEA_REGION.north).toBeCloseTo(46.2, 5);
    expect(MED_LANDMARKS.gibraltar.lon - MEDITERRANEAN_SEA_REGION.west).toBeGreaterThan(1);
    expect(MEDITERRANEAN_SEA_REGION.east - MED_LANDMARKS.nicosia.lon).toBeGreaterThan(2);
    expect(MEDITERRANEAN_SEA_REGION.north - MED_LANDMARKS.venice.lat).toBeGreaterThan(0.5);
    expect(MED_LANDMARKS.alexandria.lat - MEDITERRANEAN_SEA_REGION.south).toBeGreaterThan(1);
    expect(isInsideMedBbox(MED_LANDMARKS.cadiz.lon, MED_LANDMARKS.cadiz.lat)).toBe(true);
    expect(isInsideMedBbox(-9.14, 38.72), "Lisbon").toBe(false);
    expect(isInsideMedBbox(32.9, 24.09), "Aswan").toBe(false);
    for (const [name, place] of Object.entries(MED_IN_FRAME)) {
      expect(isInsideMedBbox(place.lon, place.lat), name).toBe(true);
    }
  });

  it("does not stretch the Mediterranean to the window aspect", () => {
    const midLat = ((MEDITERRANEAN_SEA_REGION.north + MEDITERRANEAN_SEA_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(MEDITERRANEAN_SEA_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(MEDITERRANEAN_SEA_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(MEDITERRANEAN_SEA_REGION, fitted.width, fitted.height, 14.9, 38);
      const east = lonLatToMapPoint(MEDITERRANEAN_SEA_REGION, fitted.width, fitted.height, 15.9, 38);
      const north = lonLatToMapPoint(MEDITERRANEAN_SEA_REGION, fitted.width, fitted.height, 14.9, 39);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 2);
    }
  });

  it("keeps Venice as land and Sicily, Sardinia and Corsica separate", async () => {
    const { grid, heights } = await generateMediterranean(6);
    const venice = nearestMedCell(grid, MED_LANDMARKS.venice.lon, MED_LANDMARKS.venice.lat, heights);
    expect(heights[venice]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    const here = mapPointToLonLat(MEDITERRANEAN_SEA_REGION, MED_GRAPH.width, MED_GRAPH.height, ...grid.points[venice]);
    expect(Math.hypot(here.lon - MED_LANDMARKS.venice.lon, here.lat - MED_LANDMARKS.venice.lat)).toBeLessThan(0.5);

    const italy = landComponentId(heights, grid, venice);
    const sicily = landComponentId(
      heights,
      grid,
      nearestMedCell(grid, MED_LANDMARKS.palermo.lon, MED_LANDMARKS.palermo.lat, heights)
    );
    const sardinia = landComponentId(
      heights,
      grid,
      nearestMedCell(grid, MED_LANDMARKS.cagliari.lon, MED_LANDMARKS.cagliari.lat, heights)
    );
    const corsica = landComponentId(
      heights,
      grid,
      nearestMedCell(grid, MED_LANDMARKS.ajaccio.lon, MED_LANDMARKS.ajaccio.lat, heights)
    );
    expect(italy, "italy land").toBeGreaterThanOrEqual(0);
    expect(sicily, "sicily land").toBeGreaterThanOrEqual(0);
    expect(sardinia, "sardinia land").toBeGreaterThanOrEqual(0);
    expect(corsica, "corsica land").toBeGreaterThanOrEqual(0);
    expect(italy !== sicily, `Italy-Sicily ${italy}/${sicily}`).toBe(true);
    expect(sardinia !== corsica, `Sardinia-Corsica ${sardinia}/${corsica}`).toBe(true);

    const raster = await loadEarthRaster(MEDITERRANEAN_SEA_REGION);
    for (const [name, place] of Object.entries(MED_IN_FRAME)) {
      expect(sampleLand(raster, place.lon, place.lat), `${name} raster`).toBe(true);
    }
  }, 20000);

  it("keeps a sea corridor through the Strait of Gibraltar", async () => {
    const { grid, heights } = await generateMediterranean(4);
    const gibraltarLand = nearestMedCell(grid, MED_LANDMARKS.gibraltar.lon, MED_LANDMARKS.gibraltar.lat, heights);
    expect(heights[gibraltarLand]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);

    const strait = medWaterAlong(grid, heights, (lon, lat) => lon > -5.9 && lon < -5.1 && lat > 35.8 && lat < 36.2);
    expect(strait.length, "water in the Strait of Gibraltar").toBeGreaterThan(2);
    const span = Math.max(...strait.map(c => c.lon)) - Math.min(...strait.map(c => c.lon));
    expect(span, "Gibraltar passage is not a single pinch cell").toBeGreaterThan(0.2);
  }, 20000);
});

const EUROPE_CENTRAL_LANDMARKS = {
  paris: { lon: 2.35, lat: 48.86 },
  amsterdam: { lon: 4.9, lat: 52.37 },
  brussels: { lon: 4.35, lat: 50.85 },
  cologne: { lon: 6.96, lat: 50.94 },
  lyon: { lon: 4.84, lat: 45.76 },
  hamburg: { lon: 10.0, lat: 53.55 },
  berlin: { lon: 13.41, lat: 52.52 },
  london: { lon: -0.12, lat: 51.51 },
  dover: { lon: 1.32, lat: 51.13 }
};

const EUROPE_CENTRAL_IN_FRAME = {
  essen: { lon: 7.01, lat: 51.45 },
  antwerp: { lon: 4.4, lat: 51.22 },
  frankfurt: { lon: 8.68, lat: 50.11 },
  leipzig: { lon: 12.37, lat: 51.34 }
};

async function generateEuropeCentral(points = 4) {
  worldContext.graphWidth = EUROPE_CENTRAL_GRAPH.width;
  worldContext.graphHeight = EUROPE_CENTRAL_GRAPH.height;
  setTestSettings({ points, template: "europe-central", heightExponent: 1.8 });
  const grid = generateGrid("earth-europe-central-test", EUROPE_CENTRAL_GRAPH.width, EUROPE_CENTRAL_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

function nearestEuropeCentralCell(
  grid: ReturnType<typeof generateGrid>,
  lon: number,
  lat: number,
  heights?: Uint8Array
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(EUROPE_CENTRAL_REGION, EUROPE_CENTRAL_GRAPH.width, EUROPE_CENTRAL_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function europeCentralWaterAlong(
  grid: ReturnType<typeof generateGrid>,
  heights: Uint8Array,
  pred: (lon: number, lat: number) => boolean
): { lon: number; lat: number }[] {
  const cells: { lon: number; lat: number }[] = [];
  for (let i = 0; i < grid.points.length; i++) {
    if (heights[i] >= HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(EUROPE_CENTRAL_REGION, EUROPE_CENTRAL_GRAPH.width, EUROPE_CENTRAL_GRAPH.height, x, y);
    if (pred(here.lon, here.lat)) cells.push(here);
  }
  return cells;
}

function isInsideEuropeCentralBbox(lon: number, lat: number): boolean {
  return (
    lon >= EUROPE_CENTRAL_REGION.west &&
    lon <= EUROPE_CENTRAL_REGION.east &&
    lat >= EUROPE_CENTRAL_REGION.south &&
    lat <= EUROPE_CENTRAL_REGION.north
  );
}

describe("fromEarthRegion europe-central", () => {
  it("frames the Channel and Low Countries in the north-west and Saxony in the east", () => {
    expect(EUROPE_CENTRAL_REGION.west).toBeCloseTo(-1.8, 5);
    expect(EUROPE_CENTRAL_REGION.east).toBeCloseTo(14.8, 5);
    expect(EUROPE_CENTRAL_REGION.south).toBeCloseTo(45.5, 5);
    expect(EUROPE_CENTRAL_REGION.north).toBeCloseTo(54.3, 5);
    expect(isInsideEuropeCentralBbox(EUROPE_CENTRAL_LANDMARKS.paris.lon, EUROPE_CENTRAL_LANDMARKS.paris.lat)).toBe(
      true
    );
    expect(isInsideEuropeCentralBbox(EUROPE_CENTRAL_LANDMARKS.lyon.lon, EUROPE_CENTRAL_LANDMARKS.lyon.lat)).toBe(true);
    expect(isInsideEuropeCentralBbox(EUROPE_CENTRAL_LANDMARKS.hamburg.lon, EUROPE_CENTRAL_LANDMARKS.hamburg.lat)).toBe(
      true
    );
    expect(isInsideEuropeCentralBbox(EUROPE_CENTRAL_LANDMARKS.berlin.lon, EUROPE_CENTRAL_LANDMARKS.berlin.lat)).toBe(
      true
    );
    expect(isInsideEuropeCentralBbox(EUROPE_CENTRAL_LANDMARKS.london.lon, EUROPE_CENTRAL_LANDMARKS.london.lat)).toBe(
      true
    );
    expect(isInsideEuropeCentralBbox(16.37, 48.21), "Vienna").toBe(false);
    expect(isInsideEuropeCentralBbox(12.57, 55.68), "Copenhagen").toBe(false);
    expect(isInsideEuropeCentralBbox(9.19, 45.46), "Milan").toBe(false);
    for (const [name, place] of Object.entries(EUROPE_CENTRAL_IN_FRAME)) {
      expect(isInsideEuropeCentralBbox(place.lon, place.lat), name).toBe(true);
    }
  });

  it("does not stretch Central Europe to the window aspect", () => {
    const midLat = ((EUROPE_CENTRAL_REGION.north + EUROPE_CENTRAL_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(EUROPE_CENTRAL_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(EUROPE_CENTRAL_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(EUROPE_CENTRAL_REGION, fitted.width, fitted.height, 6.5, 49.8);
      const east = lonLatToMapPoint(EUROPE_CENTRAL_REGION, fitted.width, fitted.height, 7.5, 49.8);
      const north = lonLatToMapPoint(EUROPE_CENTRAL_REGION, fitted.width, fitted.height, 6.5, 50.8);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 2);
    }
  });

  it("keeps Paris as land and Britain separate from the continent", async () => {
    const { grid, heights } = await generateEuropeCentral(6);
    const paris = nearestEuropeCentralCell(
      grid,
      EUROPE_CENTRAL_LANDMARKS.paris.lon,
      EUROPE_CENTRAL_LANDMARKS.paris.lat,
      heights
    );
    expect(heights[paris]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    const here = mapPointToLonLat(
      EUROPE_CENTRAL_REGION,
      EUROPE_CENTRAL_GRAPH.width,
      EUROPE_CENTRAL_GRAPH.height,
      ...grid.points[paris]
    );
    expect(
      Math.hypot(here.lon - EUROPE_CENTRAL_LANDMARKS.paris.lon, here.lat - EUROPE_CENTRAL_LANDMARKS.paris.lat)
    ).toBeLessThan(0.4);

    const continent = landComponentId(heights, grid, paris);
    const britain = landComponentId(
      heights,
      grid,
      nearestEuropeCentralCell(grid, EUROPE_CENTRAL_LANDMARKS.london.lon, EUROPE_CENTRAL_LANDMARKS.london.lat, heights)
    );
    expect(continent, "continent land").toBeGreaterThanOrEqual(0);
    expect(britain, "london land").toBeGreaterThanOrEqual(0);
    expect(continent !== britain, `Continent-Britain ${continent}/${britain}`).toBe(true);

    const raster = await loadEarthRaster(EUROPE_CENTRAL_REGION);
    for (const [name, place] of Object.entries(EUROPE_CENTRAL_IN_FRAME)) {
      expect(sampleLand(raster, place.lon, place.lat), `${name} raster`).toBe(true);
    }
    expect(
      sampleLand(raster, EUROPE_CENTRAL_LANDMARKS.cologne.lon, EUROPE_CENTRAL_LANDMARKS.cologne.lat),
      "Cologne"
    ).toBe(true);
  }, 20000);

  it("keeps a sea corridor through the Strait of Dover", async () => {
    const { grid, heights } = await generateEuropeCentral(4);
    const doverLand = nearestEuropeCentralCell(
      grid,
      EUROPE_CENTRAL_LANDMARKS.dover.lon,
      EUROPE_CENTRAL_LANDMARKS.dover.lat,
      heights
    );
    expect(heights[doverLand]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);

    const channel = europeCentralWaterAlong(
      grid,
      heights,
      (lon, lat) => lon > 1.15 && lon < 1.85 && lat > 50.85 && lat < 51.2
    );
    expect(channel.length, "water in the Strait of Dover").toBeGreaterThan(3);
    const span = Math.max(...channel.map(c => c.lat)) - Math.min(...channel.map(c => c.lat));
    expect(span, "Dover passage is not a single pinch cell").toBeGreaterThan(0.15);
  }, 20000);
});

const ATLANTICS_LANDMARKS = {
  newYork: { lon: -74.0, lat: 40.71 },
  chicago: { lon: -87.63, lat: 41.88 },
  miami: { lon: -80.27, lat: 25.78 },
  hudsonBay: { lon: -80.0, lat: 60.0 },
  london: { lon: -0.12, lat: 51.51 },
  paris: { lon: 2.35, lat: 48.86 },
  rome: { lon: 12.5, lat: 41.9 },
  lisbon: { lon: -9.14, lat: 38.72 },
  cairo: { lon: 31.24, lat: 30.04 },
  manaus: { lon: -60.02, lat: -3.12 }
};

const ATLANTICS_IN_FRAME = {
  iceland: { lon: -19.0, lat: 64.8 },
  ireland: { lon: -8.0, lat: 53.4 },
  sicily: { lon: 14.0, lat: 37.5 },
  florida: { lon: -81.7, lat: 28.0 },
  azores: { lon: -25.5, lat: 37.75 }
};

async function generateAtlantics(points = 4) {
  worldContext.graphWidth = ATLANTICS_GRAPH.width;
  worldContext.graphHeight = ATLANTICS_GRAPH.height;
  setTestSettings({ points, template: "atlantics", heightExponent: 1.8 });
  const grid = generateGrid("earth-atlantics-test", ATLANTICS_GRAPH.width, ATLANTICS_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

function nearestAtlanticsCell(
  grid: ReturnType<typeof generateGrid>,
  lon: number,
  lat: number,
  heights?: Uint8Array
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(ATLANTICS_REGION, ATLANTICS_GRAPH.width, ATLANTICS_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function atlanticsWaterAlong(
  grid: ReturnType<typeof generateGrid>,
  heights: Uint8Array,
  pred: (lon: number, lat: number) => boolean
): { lon: number; lat: number }[] {
  const cells: { lon: number; lat: number }[] = [];
  for (let i = 0; i < grid.points.length; i++) {
    if (heights[i] >= HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(ATLANTICS_REGION, ATLANTICS_GRAPH.width, ATLANTICS_GRAPH.height, x, y);
    if (pred(here.lon, here.lat)) cells.push(here);
  }
  return cells;
}

function isInsideAtlanticsBbox(lon: number, lat: number): boolean {
  return (
    lon >= ATLANTICS_REGION.west &&
    lon <= ATLANTICS_REGION.east &&
    lat >= ATLANTICS_REGION.south &&
    lat <= ATLANTICS_REGION.north
  );
}

describe("fromEarthRegion atlantics", () => {
  it("keeps North America and Europe as complete recognizable continents", () => {
    expect(ATLANTICS_REGION.west).toBeCloseTo(-108, 5);
    expect(ATLANTICS_REGION.east).toBeCloseTo(44, 5);
    expect(ATLANTICS_REGION.south).toBeCloseTo(-8, 5);
    expect(ATLANTICS_REGION.north).toBeCloseTo(68, 5);
    expect(isInsideAtlanticsBbox(ATLANTICS_LANDMARKS.newYork.lon, ATLANTICS_LANDMARKS.newYork.lat)).toBe(true);
    expect(isInsideAtlanticsBbox(ATLANTICS_LANDMARKS.chicago.lon, ATLANTICS_LANDMARKS.chicago.lat)).toBe(true);
    expect(isInsideAtlanticsBbox(ATLANTICS_LANDMARKS.miami.lon, ATLANTICS_LANDMARKS.miami.lat)).toBe(true);
    expect(isInsideAtlanticsBbox(ATLANTICS_LANDMARKS.hudsonBay.lon, ATLANTICS_LANDMARKS.hudsonBay.lat)).toBe(true);
    expect(isInsideAtlanticsBbox(ATLANTICS_LANDMARKS.london.lon, ATLANTICS_LANDMARKS.london.lat)).toBe(true);
    expect(isInsideAtlanticsBbox(ATLANTICS_LANDMARKS.paris.lon, ATLANTICS_LANDMARKS.paris.lat)).toBe(true);
    expect(isInsideAtlanticsBbox(ATLANTICS_LANDMARKS.rome.lon, ATLANTICS_LANDMARKS.rome.lat)).toBe(true);
    expect(isInsideAtlanticsBbox(ATLANTICS_LANDMARKS.cairo.lon, ATLANTICS_LANDMARKS.cairo.lat)).toBe(true);
    expect(isInsideAtlanticsBbox(ATLANTICS_LANDMARKS.manaus.lon, ATLANTICS_LANDMARKS.manaus.lat)).toBe(true);
    expect(isInsideAtlanticsBbox(-118.24, 34.05), "Los Angeles").toBe(false);
    expect(isInsideAtlanticsBbox(18.42, -33.92), "Cape Town").toBe(false);
    expect(isInsideAtlanticsBbox(139.69, 35.69), "Tokyo").toBe(false);
    for (const [name, place] of Object.entries(ATLANTICS_IN_FRAME)) {
      expect(isInsideAtlanticsBbox(place.lon, place.lat), name).toBe(true);
    }
  });

  it("does not stretch the Atlantic to the window aspect", () => {
    const midLat = ((ATLANTICS_REGION.north + ATLANTICS_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(ATLANTICS_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(ATLANTICS_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(ATLANTICS_REGION, fitted.width, fitted.height, -32, 30);
      const east = lonLatToMapPoint(ATLANTICS_REGION, fitted.width, fitted.height, -31, 30);
      const north = lonLatToMapPoint(ATLANTICS_REGION, fitted.width, fitted.height, -32, 31);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 2);
    }
  });

  it("keeps New York and London as land on separate continents", async () => {
    const { grid, heights } = await generateAtlantics(6);
    const newYork = nearestAtlanticsCell(
      grid,
      ATLANTICS_LANDMARKS.newYork.lon,
      ATLANTICS_LANDMARKS.newYork.lat,
      heights
    );
    const london = nearestAtlanticsCell(grid, ATLANTICS_LANDMARKS.london.lon, ATLANTICS_LANDMARKS.london.lat, heights);
    expect(heights[newYork]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    expect(heights[london]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    const here = mapPointToLonLat(
      ATLANTICS_REGION,
      ATLANTICS_GRAPH.width,
      ATLANTICS_GRAPH.height,
      ...grid.points[newYork]
    );
    expect(
      Math.hypot(here.lon - ATLANTICS_LANDMARKS.newYork.lon, here.lat - ATLANTICS_LANDMARKS.newYork.lat)
    ).toBeLessThan(1.2);

    const america = landComponentId(heights, grid, newYork);
    const europe = landComponentId(heights, grid, london);
    expect(america, "america land").toBeGreaterThanOrEqual(0);
    expect(europe, "europe land").toBeGreaterThanOrEqual(0);
    expect(america !== europe, `America-Europe ${america}/${europe}`).toBe(true);

    const raster = await loadEarthRaster(ATLANTICS_REGION);
    for (const [name, place] of Object.entries(ATLANTICS_IN_FRAME)) {
      expect(sampleLand(raster, place.lon, place.lat), `${name} raster`).toBe(true);
    }
  }, 20000);

  it("has open ocean between North America and Europe", async () => {
    const { grid, heights } = await generateAtlantics(4);
    const midAtlantic = atlanticsWaterAlong(
      grid,
      heights,
      (lon, lat) => lon > -45 && lon < -20 && lat > 35 && lat < 50
    );
    expect(midAtlantic.length, "mid-Atlantic water").toBeGreaterThan(10);
  }, 20000);
});

const CARIBBEAN_LANDMARKS = {
  losAngeles: { lon: -118.24, lat: 34.05 },
  belem: { lon: -48.5, lat: -1.46 },
  mexicoCity: { lon: -99.13, lat: 19.43 },
  havana: { lon: -82.38, lat: 23.13 },
  panama: { lon: -79.52, lat: 8.98 },
  miami: { lon: -80.27, lat: 25.78 }
};

const CARIBBEAN_IN_FRAME = {
  cuba: { lon: -79.0, lat: 22.0 },
  jamaica: { lon: -77.3, lat: 18.15 },
  hispaniola: { lon: -70.7, lat: 19.0 },
  yucatan: { lon: -89.0, lat: 20.5 }
};

async function generateCaribbean(points = 4) {
  worldContext.graphWidth = CARIBBEAN_GRAPH.width;
  worldContext.graphHeight = CARIBBEAN_GRAPH.height;
  setTestSettings({ points, template: "caribbean", heightExponent: 1.8 });
  const grid = generateGrid("earth-caribbean-test", CARIBBEAN_GRAPH.width, CARIBBEAN_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

function nearestCaribbeanCell(
  grid: ReturnType<typeof generateGrid>,
  lon: number,
  lat: number,
  heights?: Uint8Array
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(CARIBBEAN_REGION, CARIBBEAN_GRAPH.width, CARIBBEAN_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function isInsideCaribbeanBbox(lon: number, lat: number): boolean {
  return (
    lon >= CARIBBEAN_REGION.west &&
    lon <= CARIBBEAN_REGION.east &&
    lat >= CARIBBEAN_REGION.south &&
    lat <= CARIBBEAN_REGION.north
  );
}

describe("fromEarthRegion caribbean", () => {
  it("frames Los Angeles at the upper-left and Belém at the lower-right", () => {
    expect(CARIBBEAN_REGION.west).toBeCloseTo(-119.3, 5);
    expect(CARIBBEAN_REGION.east).toBeCloseTo(-47.5, 5);
    expect(CARIBBEAN_REGION.south).toBeCloseTo(-2.4, 5);
    expect(CARIBBEAN_REGION.north).toBeCloseTo(34.9, 5);
    expect(isInsideCaribbeanBbox(CARIBBEAN_LANDMARKS.losAngeles.lon, CARIBBEAN_LANDMARKS.losAngeles.lat)).toBe(true);
    expect(isInsideCaribbeanBbox(CARIBBEAN_LANDMARKS.belem.lon, CARIBBEAN_LANDMARKS.belem.lat)).toBe(true);
    expect(CARIBBEAN_LANDMARKS.losAngeles.lon - CARIBBEAN_REGION.west).toBeLessThan(2);
    expect(CARIBBEAN_REGION.north - CARIBBEAN_LANDMARKS.losAngeles.lat).toBeLessThan(1.2);
    expect(CARIBBEAN_REGION.east - CARIBBEAN_LANDMARKS.belem.lon).toBeLessThan(2);
    expect(CARIBBEAN_LANDMARKS.belem.lat - CARIBBEAN_REGION.south).toBeLessThan(1.2);
    expect(isInsideCaribbeanBbox(-122.42, 37.77), "San Francisco").toBe(false);
    expect(isInsideCaribbeanBbox(-43.17, -22.9), "Rio").toBe(false);
    expect(isInsideCaribbeanBbox(-74.0, 40.71), "New York").toBe(false);
    for (const [name, place] of Object.entries(CARIBBEAN_IN_FRAME)) {
      expect(isInsideCaribbeanBbox(place.lon, place.lat), name).toBe(true);
    }
  });

  it("does not stretch the Caribbean to the window aspect", () => {
    const midLat = ((CARIBBEAN_REGION.north + CARIBBEAN_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(CARIBBEAN_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(CARIBBEAN_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(CARIBBEAN_REGION, fitted.width, fitted.height, -83.4, 16.25);
      const east = lonLatToMapPoint(CARIBBEAN_REGION, fitted.width, fitted.height, -82.4, 16.25);
      const north = lonLatToMapPoint(CARIBBEAN_REGION, fitted.width, fitted.height, -83.4, 17.25);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 2);
    }
  });

  it("keeps Los Angeles and Belém as land and Cuba separate from the mainland", async () => {
    const { grid, heights } = await generateCaribbean(6);
    const la = nearestCaribbeanCell(
      grid,
      CARIBBEAN_LANDMARKS.losAngeles.lon,
      CARIBBEAN_LANDMARKS.losAngeles.lat,
      heights
    );
    const belem = nearestCaribbeanCell(grid, CARIBBEAN_LANDMARKS.belem.lon, CARIBBEAN_LANDMARKS.belem.lat, heights);
    expect(heights[la]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    expect(heights[belem]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    const laHere = mapPointToLonLat(
      CARIBBEAN_REGION,
      CARIBBEAN_GRAPH.width,
      CARIBBEAN_GRAPH.height,
      ...grid.points[la]
    );
    expect(
      Math.hypot(laHere.lon - CARIBBEAN_LANDMARKS.losAngeles.lon, laHere.lat - CARIBBEAN_LANDMARKS.losAngeles.lat)
    ).toBeLessThan(0.6);

    const [lax, lay] = grid.points[la];
    const [bx, by] = grid.points[belem];
    expect(lax, "Los Angeles is on the western half").toBeLessThan(CARIBBEAN_GRAPH.width / 2);
    expect(lay, "Los Angeles is on the northern half").toBeLessThan(CARIBBEAN_GRAPH.height / 2);
    expect(bx, "Belém is on the eastern half").toBeGreaterThan(CARIBBEAN_GRAPH.width / 2);
    expect(by, "Belém is on the southern half").toBeGreaterThan(CARIBBEAN_GRAPH.height / 2);

    const mainland = landComponentId(heights, grid, la);
    const cuba = landComponentId(
      heights,
      grid,
      nearestCaribbeanCell(grid, CARIBBEAN_LANDMARKS.havana.lon, CARIBBEAN_LANDMARKS.havana.lat, heights)
    );
    expect(mainland, "mainland land").toBeGreaterThanOrEqual(0);
    expect(cuba, "cuba land").toBeGreaterThanOrEqual(0);
    expect(mainland !== cuba, `Mainland-Cuba ${mainland}/${cuba}`).toBe(true);

    const raster = await loadEarthRaster(CARIBBEAN_REGION);
    for (const [name, place] of Object.entries(CARIBBEAN_IN_FRAME)) {
      expect(sampleLand(raster, place.lon, place.lat), `${name} raster`).toBe(true);
    }
  }, 20000);
});

const EUROPE_LANDMARKS = {
  dublin: { lon: -6.26, lat: 53.35 },
  lisbon: { lon: -9.14, lat: 38.72 },
  helsinki: { lon: 24.94, lat: 60.17 },
  nicosia: { lon: 33.38, lat: 35.17 },
  tbilisi: { lon: 44.79, lat: 41.72 },
  kyiv: { lon: 30.52, lat: 50.45 },
  rome: { lon: 12.5, lat: 41.9 },
  paris: { lon: 2.35, lat: 48.86 },
  stockholm: { lon: 18.07, lat: 59.33 },
  ankara: { lon: 32.86, lat: 39.93 }
};

const EUROPE_IN_FRAME = {
  ireland: { lon: -8.0, lat: 53.4 },
  sicily: { lon: 14.0, lat: 37.5 },
  crete: { lon: 24.9, lat: 35.2 },
  cyprus: { lon: 33.38, lat: 35.17 },
  malta: { lon: 14.38, lat: 35.9 }
};

async function generateEurope(points = 4) {
  worldContext.graphWidth = EUROPE_GRAPH.width;
  worldContext.graphHeight = EUROPE_GRAPH.height;
  setTestSettings({ points, template: "europe", heightExponent: 1.8 });
  const grid = generateGrid("earth-europe-test", EUROPE_GRAPH.width, EUROPE_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

function nearestEuropeCell(
  grid: ReturnType<typeof generateGrid>,
  lon: number,
  lat: number,
  heights?: Uint8Array
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(EUROPE_REGION, EUROPE_GRAPH.width, EUROPE_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function isInsideEuropeBbox(lon: number, lat: number): boolean {
  return (
    lon >= EUROPE_REGION.west && lon <= EUROPE_REGION.east && lat >= EUROPE_REGION.south && lat <= EUROPE_REGION.north
  );
}

describe("fromEarthRegion europe", () => {
  it("includes EU members and candidates from Ireland to Georgia", () => {
    expect(EUROPE_REGION.west).toBeCloseTo(-11.5, 5);
    expect(EUROPE_REGION.east).toBeCloseTo(47.5, 5);
    expect(EUROPE_REGION.south).toBeCloseTo(34, 5);
    expect(EUROPE_REGION.north).toBeCloseTo(71.5, 5);
    for (const [name, place] of Object.entries(EUROPE_LANDMARKS)) {
      expect(isInsideEuropeBbox(place.lon, place.lat), name).toBe(true);
    }
    expect(isInsideEuropeBbox(-21.94, 64.15), "Reykjavik").toBe(false);
    expect(isInsideEuropeBbox(31.24, 30.04), "Cairo").toBe(false);
    expect(isInsideEuropeBbox(-74.0, 40.71), "New York").toBe(false);
  });

  it("does not stretch Europe to the window aspect", () => {
    const midLat = ((EUROPE_REGION.north + EUROPE_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(EUROPE_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(EUROPE_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(EUROPE_REGION, fitted.width, fitted.height, 18, 52.75);
      const east = lonLatToMapPoint(EUROPE_REGION, fitted.width, fitted.height, 19, 52.75);
      const north = lonLatToMapPoint(EUROPE_REGION, fitted.width, fitted.height, 18, 53.75);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 2);
    }
  });

  it("keeps Paris as land and Ireland separate from Great Britain", async () => {
    const { grid, heights } = await generateEurope(6);
    const paris = nearestEuropeCell(grid, EUROPE_LANDMARKS.paris.lon, EUROPE_LANDMARKS.paris.lat, heights);
    expect(heights[paris]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    const here = mapPointToLonLat(EUROPE_REGION, EUROPE_GRAPH.width, EUROPE_GRAPH.height, ...grid.points[paris]);
    expect(Math.hypot(here.lon - EUROPE_LANDMARKS.paris.lon, here.lat - EUROPE_LANDMARKS.paris.lat)).toBeLessThan(0.6);

    const ireland = landComponentId(
      heights,
      grid,
      nearestEuropeCell(grid, EUROPE_LANDMARKS.dublin.lon, EUROPE_LANDMARKS.dublin.lat, heights)
    );
    const britain = landComponentId(heights, grid, nearestEuropeCell(grid, -1.5, 52.5, heights));
    const continent = landComponentId(heights, grid, paris);
    expect(ireland, "ireland land").toBeGreaterThanOrEqual(0);
    expect(britain, "britain land").toBeGreaterThanOrEqual(0);
    expect(continent, "continent land").toBeGreaterThanOrEqual(0);
    expect(ireland !== britain, `Ireland-Britain ${ireland}/${britain}`).toBe(true);
    expect(britain !== continent, `Britain-Continent ${britain}/${continent}`).toBe(true);

    const raster = await loadEarthRaster(EUROPE_REGION);
    for (const [name, place] of Object.entries(EUROPE_IN_FRAME)) {
      expect(sampleLand(raster, place.lon, place.lat), `${name} raster`).toBe(true);
    }
    expect(sampleLand(raster, EUROPE_LANDMARKS.tbilisi.lon, EUROPE_LANDMARKS.tbilisi.lat), "Tbilisi").toBe(true);
    expect(sampleLand(raster, EUROPE_LANDMARKS.nicosia.lon, EUROPE_LANDMARKS.nicosia.lat), "Nicosia").toBe(true);
  }, 20000);
});

const INDIAN_OCEAN_LANDMARKS = {
  dakar: { lon: -17.45, lat: 14.69 },
  pointeDesAlmadies: { lon: -17.53, lat: 14.74 },
  lisbon: { lon: -9.14, lat: 38.72 },
  melbourne: { lon: 144.96, lat: -37.81 },
  wilsonsPromontory: { lon: 146.42, lat: -39.13 },
  capeHowe: { lon: 149.97, lat: -37.5 },
  sydney: { lon: 151.21, lat: -33.87 },
  perth: { lon: 115.86, lat: -31.95 },
  mumbai: { lon: 72.88, lat: 19.08 },
  capeTown: { lon: 18.42, lat: -33.92 },
  jakarta: { lon: 106.85, lat: -6.21 }
};

async function generateIndianOcean(points = 4) {
  worldContext.graphWidth = INDIAN_OCEAN_GRAPH.width;
  worldContext.graphHeight = INDIAN_OCEAN_GRAPH.height;
  setTestSettings({ points, template: "indian-ocean", heightExponent: 1.8 });
  const grid = generateGrid("earth-indian-ocean-test", INDIAN_OCEAN_GRAPH.width, INDIAN_OCEAN_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

function nearestIndianOceanCell(
  grid: ReturnType<typeof generateGrid>,
  lon: number,
  lat: number,
  heights?: Uint8Array
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(INDIAN_OCEAN_REGION, INDIAN_OCEAN_GRAPH.width, INDIAN_OCEAN_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function isInsideIndianOceanBbox(lon: number, lat: number): boolean {
  return (
    lon >= INDIAN_OCEAN_REGION.west &&
    lon <= INDIAN_OCEAN_REGION.east &&
    lat >= INDIAN_OCEAN_REGION.south &&
    lat <= INDIAN_OCEAN_REGION.north
  );
}

describe("fromEarthRegion indian-ocean", () => {
  it("frames Dakar at the west edge and mainland Australia at the lower-right", () => {
    expect(INDIAN_OCEAN_REGION.west).toBeCloseTo(-18.7, 5);
    expect(INDIAN_OCEAN_REGION.east).toBeCloseTo(155.3, 5);
    expect(INDIAN_OCEAN_REGION.south).toBeCloseTo(-40.3, 5);
    expect(INDIAN_OCEAN_REGION.north).toBeCloseTo(39.7, 5);
    expect(isInsideIndianOceanBbox(INDIAN_OCEAN_LANDMARKS.dakar.lon, INDIAN_OCEAN_LANDMARKS.dakar.lat)).toBe(true);
    expect(
      isInsideIndianOceanBbox(
        INDIAN_OCEAN_LANDMARKS.pointeDesAlmadies.lon,
        INDIAN_OCEAN_LANDMARKS.pointeDesAlmadies.lat
      )
    ).toBe(true);
    expect(isInsideIndianOceanBbox(INDIAN_OCEAN_LANDMARKS.lisbon.lon, INDIAN_OCEAN_LANDMARKS.lisbon.lat)).toBe(true);
    expect(isInsideIndianOceanBbox(INDIAN_OCEAN_LANDMARKS.melbourne.lon, INDIAN_OCEAN_LANDMARKS.melbourne.lat)).toBe(
      true
    );
    expect(
      isInsideIndianOceanBbox(
        INDIAN_OCEAN_LANDMARKS.wilsonsPromontory.lon,
        INDIAN_OCEAN_LANDMARKS.wilsonsPromontory.lat
      )
    ).toBe(true);
    expect(isInsideIndianOceanBbox(INDIAN_OCEAN_LANDMARKS.capeHowe.lon, INDIAN_OCEAN_LANDMARKS.capeHowe.lat)).toBe(
      true
    );
    expect(isInsideIndianOceanBbox(INDIAN_OCEAN_LANDMARKS.sydney.lon, INDIAN_OCEAN_LANDMARKS.sydney.lat)).toBe(true);
    expect(INDIAN_OCEAN_LANDMARKS.pointeDesAlmadies.lon - INDIAN_OCEAN_REGION.west).toBeGreaterThan(0.8);
    expect(INDIAN_OCEAN_LANDMARKS.pointeDesAlmadies.lon - INDIAN_OCEAN_REGION.west).toBeLessThan(2);
    expect(INDIAN_OCEAN_LANDMARKS.wilsonsPromontory.lat - INDIAN_OCEAN_REGION.south).toBeGreaterThan(0.8);
    expect(INDIAN_OCEAN_LANDMARKS.wilsonsPromontory.lat - INDIAN_OCEAN_REGION.south).toBeLessThan(2);
    expect(INDIAN_OCEAN_REGION.east - INDIAN_OCEAN_LANDMARKS.sydney.lon).toBeLessThan(5);
    expect(isInsideIndianOceanBbox(147.32, -42.88), "Hobart / Tasmania").toBe(false);
    expect(isInsideIndianOceanBbox(147.0, -41.4), "Launceston / Tasmania").toBe(false);
    expect(isInsideIndianOceanBbox(-23.51, 14.92), "Praia / Cape Verde").toBe(false);
    expect(isInsideIndianOceanBbox(-9.14, 41.15), "Porto").toBe(false);
  });

  it("does not stretch the Indian Ocean to the window aspect", () => {
    const midLat = ((INDIAN_OCEAN_REGION.north + INDIAN_OCEAN_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(INDIAN_OCEAN_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(INDIAN_OCEAN_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(INDIAN_OCEAN_REGION, fitted.width, fitted.height, 72.4, 0);
      const east = lonLatToMapPoint(INDIAN_OCEAN_REGION, fitted.width, fitted.height, 73.4, 0);
      const north = lonLatToMapPoint(INDIAN_OCEAN_REGION, fitted.width, fitted.height, 72.4, 1);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 2);
    }
  });

  it("keeps Lisbon and Melbourne as land on opposite corners", async () => {
    const { grid, heights } = await generateIndianOcean(6);
    const lisbon = nearestIndianOceanCell(
      grid,
      INDIAN_OCEAN_LANDMARKS.lisbon.lon,
      INDIAN_OCEAN_LANDMARKS.lisbon.lat,
      heights
    );
    const melbourne = nearestIndianOceanCell(
      grid,
      INDIAN_OCEAN_LANDMARKS.melbourne.lon,
      INDIAN_OCEAN_LANDMARKS.melbourne.lat,
      heights
    );
    expect(heights[lisbon]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    expect(heights[melbourne]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);

    const [lx, ly] = grid.points[lisbon];
    const [mx, my] = grid.points[melbourne];
    expect(lx, "Lisbon is on the western half").toBeLessThan(INDIAN_OCEAN_GRAPH.width / 2);
    expect(ly, "Lisbon is on the northern half").toBeLessThan(INDIAN_OCEAN_GRAPH.height / 2);
    expect(mx, "Melbourne is on the eastern half").toBeGreaterThan(INDIAN_OCEAN_GRAPH.width / 2);
    expect(my, "Melbourne is on the southern half").toBeGreaterThan(INDIAN_OCEAN_GRAPH.height / 2);

    const iberia = landComponentId(heights, grid, lisbon);
    const australia = landComponentId(heights, grid, melbourne);
    expect(iberia, "iberia land").toBeGreaterThanOrEqual(0);
    expect(australia, "australia land").toBeGreaterThanOrEqual(0);
    expect(iberia !== australia, `Iberia-Australia ${iberia}/${australia}`).toBe(true);

    const raster = await loadEarthRaster(INDIAN_OCEAN_REGION);
    expect(sampleLand(raster, INDIAN_OCEAN_LANDMARKS.sydney.lon, INDIAN_OCEAN_LANDMARKS.sydney.lat), "Sydney").toBe(
      true
    );
    expect(sampleLand(raster, INDIAN_OCEAN_LANDMARKS.perth.lon, INDIAN_OCEAN_LANDMARKS.perth.lat), "Perth").toBe(true);
    expect(sampleLand(raster, INDIAN_OCEAN_LANDMARKS.dakar.lon, INDIAN_OCEAN_LANDMARKS.dakar.lat), "Dakar").toBe(true);
    expect(sampleLand(raster, -17.48, 14.72), "Cap-Vert west land").toBe(true);
    expect(sampleLand(raster, -18.2, 14.74), "ocean west of Dakar").toBe(false);
    expect(
      sampleLand(raster, INDIAN_OCEAN_LANDMARKS.wilsonsPromontory.lon, INDIAN_OCEAN_LANDMARKS.wilsonsPromontory.lat),
      "Wilsons Promontory"
    ).toBe(true);
    expect(sampleLand(raster, 146.42, -39.75), "ocean south of Wilsons Promontory").toBe(false);
    expect(sampleLand(raster, 150.5, -38.2), "ocean SE of Cape Howe").toBe(false);
    expect(sampleLand(raster, 147.32, -42.88), "Hobart raster").toBe(false);
  }, 20000);
});

const ARABIA_LANDMARKS = {
  zagreb: { lon: 15.98, lat: 45.81 },
  savudrija: { lon: 13.49, lat: 45.49 },
  split: { lon: 16.44, lat: 43.51 },
  colombo: { lon: 79.86, lat: 6.93 },
  dondraHead: { lon: 80.59, lat: 5.92 },
  sangamankanda: { lon: 81.88, lat: 7.02 },
  mumbai: { lon: 72.88, lat: 19.08 },
  mecca: { lon: 39.83, lat: 21.42 },
  cairo: { lon: 31.24, lat: 30.04 },
  istanbul: { lon: 28.98, lat: 41.01 },
  baghdad: { lon: 44.37, lat: 33.32 }
};

async function generateArabia(points = 4) {
  worldContext.graphWidth = ARABIA_GRAPH.width;
  worldContext.graphHeight = ARABIA_GRAPH.height;
  setTestSettings({ points, template: "arabia", heightExponent: 1.8 });
  const grid = generateGrid("earth-arabia-test", ARABIA_GRAPH.width, ARABIA_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

function nearestArabiaCell(
  grid: ReturnType<typeof generateGrid>,
  lon: number,
  lat: number,
  heights?: Uint8Array
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(ARABIA_REGION, ARABIA_GRAPH.width, ARABIA_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function isInsideArabiaBbox(lon: number, lat: number): boolean {
  return (
    lon >= ARABIA_REGION.west && lon <= ARABIA_REGION.east && lat >= ARABIA_REGION.south && lat <= ARABIA_REGION.north
  );
}

describe("fromEarthRegion arabia", () => {
  it("frames Croatia at the upper-left and Sri Lanka at the lower-right", () => {
    expect(ARABIA_REGION.west).toBeCloseTo(12.3, 5);
    expect(ARABIA_REGION.east).toBeCloseTo(83.1, 5);
    expect(ARABIA_REGION.south).toBeCloseTo(4.7, 5);
    expect(ARABIA_REGION.north).toBeCloseTo(47.0, 5);
    expect(isInsideArabiaBbox(ARABIA_LANDMARKS.zagreb.lon, ARABIA_LANDMARKS.zagreb.lat)).toBe(true);
    expect(isInsideArabiaBbox(ARABIA_LANDMARKS.savudrija.lon, ARABIA_LANDMARKS.savudrija.lat)).toBe(true);
    expect(isInsideArabiaBbox(ARABIA_LANDMARKS.split.lon, ARABIA_LANDMARKS.split.lat)).toBe(true);
    expect(isInsideArabiaBbox(ARABIA_LANDMARKS.colombo.lon, ARABIA_LANDMARKS.colombo.lat)).toBe(true);
    expect(isInsideArabiaBbox(ARABIA_LANDMARKS.dondraHead.lon, ARABIA_LANDMARKS.dondraHead.lat)).toBe(true);
    expect(isInsideArabiaBbox(ARABIA_LANDMARKS.sangamankanda.lon, ARABIA_LANDMARKS.sangamankanda.lat)).toBe(true);
    expect(ARABIA_LANDMARKS.savudrija.lon - ARABIA_REGION.west).toBeGreaterThan(0.8);
    expect(ARABIA_LANDMARKS.savudrija.lon - ARABIA_REGION.west).toBeLessThan(2);
    expect(ARABIA_LANDMARKS.dondraHead.lat - ARABIA_REGION.south).toBeGreaterThan(0.8);
    expect(ARABIA_LANDMARKS.dondraHead.lat - ARABIA_REGION.south).toBeLessThan(2);
    expect(ARABIA_REGION.east - ARABIA_LANDMARKS.sangamankanda.lon).toBeGreaterThan(0.8);
    expect(ARABIA_REGION.east - ARABIA_LANDMARKS.sangamankanda.lon).toBeLessThan(2);
    expect(isInsideArabiaBbox(16.37, 48.21), "Vienna").toBe(false);
    expect(isInsideArabiaBbox(73.51, 4.18), "Malé").toBe(false);
    expect(isInsideArabiaBbox(88.36, 22.57), "Kolkata").toBe(false);
    expect(isInsideArabiaBbox(2.35, 48.86), "Paris").toBe(false);
  });

  it("does not stretch Arabia to the window aspect", () => {
    const midLat = ((ARABIA_REGION.north + ARABIA_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(ARABIA_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(ARABIA_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(ARABIA_REGION, fitted.width, fitted.height, 45, 25.85);
      const east = lonLatToMapPoint(ARABIA_REGION, fitted.width, fitted.height, 46, 25.85);
      const north = lonLatToMapPoint(ARABIA_REGION, fitted.width, fitted.height, 45, 26.85);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 2);
    }
  });

  it("keeps Zagreb and Colombo as land on opposite corners and Sri Lanka separate", async () => {
    const { grid, heights } = await generateArabia(6);
    const zagreb = nearestArabiaCell(grid, ARABIA_LANDMARKS.zagreb.lon, ARABIA_LANDMARKS.zagreb.lat, heights);
    const colombo = nearestArabiaCell(grid, ARABIA_LANDMARKS.colombo.lon, ARABIA_LANDMARKS.colombo.lat, heights);
    expect(heights[zagreb]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    expect(heights[colombo]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);

    const [zx, zy] = grid.points[zagreb];
    const [cx, cy] = grid.points[colombo];
    expect(zx, "Zagreb is on the western half").toBeLessThan(ARABIA_GRAPH.width / 2);
    expect(zy, "Zagreb is on the northern half").toBeLessThan(ARABIA_GRAPH.height / 2);
    expect(cx, "Colombo is on the eastern half").toBeGreaterThan(ARABIA_GRAPH.width / 2);
    expect(cy, "Colombo is on the southern half").toBeGreaterThan(ARABIA_GRAPH.height / 2);

    const europe = landComponentId(heights, grid, zagreb);
    const sriLanka = landComponentId(heights, grid, colombo);
    const india = landComponentId(
      heights,
      grid,
      nearestArabiaCell(grid, ARABIA_LANDMARKS.mumbai.lon, ARABIA_LANDMARKS.mumbai.lat, heights)
    );
    expect(europe, "europe land").toBeGreaterThanOrEqual(0);
    expect(sriLanka, "sri lanka land").toBeGreaterThanOrEqual(0);
    expect(india, "india land").toBeGreaterThanOrEqual(0);
    expect(europe !== sriLanka, `Europe-SriLanka ${europe}/${sriLanka}`).toBe(true);
    expect(india !== sriLanka, `India-SriLanka ${india}/${sriLanka}`).toBe(true);

    const raster = await loadEarthRaster(ARABIA_REGION);
    expect(sampleLand(raster, ARABIA_LANDMARKS.zagreb.lon, ARABIA_LANDMARKS.zagreb.lat), "Zagreb").toBe(true);
    expect(sampleLand(raster, ARABIA_LANDMARKS.colombo.lon, ARABIA_LANDMARKS.colombo.lat), "Colombo").toBe(true);
    expect(sampleLand(raster, ARABIA_LANDMARKS.mumbai.lon, ARABIA_LANDMARKS.mumbai.lat), "Mumbai").toBe(true);
    expect(sampleLand(raster, ARABIA_LANDMARKS.mecca.lon, ARABIA_LANDMARKS.mecca.lat), "Mecca").toBe(true);
    expect(sampleLand(raster, ARABIA_LANDMARKS.cairo.lon, ARABIA_LANDMARKS.cairo.lat), "Cairo").toBe(true);
    expect(sampleLand(raster, ARABIA_LANDMARKS.istanbul.lon, ARABIA_LANDMARKS.istanbul.lat), "Istanbul").toBe(true);
    expect(sampleLand(raster, ARABIA_LANDMARKS.baghdad.lon, ARABIA_LANDMARKS.baghdad.lat), "Baghdad").toBe(true);
    expect(sampleLand(raster, 80.59, 6.05), "Sri Lanka south land").toBe(true);
    expect(sampleLand(raster, 81.7, 7.4), "Sri Lanka east land").toBe(true);
    expect(sampleLand(raster, 80.59, 5.2), "ocean south of Sri Lanka").toBe(false);
    expect(sampleLand(raster, 82.5, 7.5), "ocean east of Sri Lanka").toBe(false);
  }, 20000);
});

const ROME_LANDMARKS = {
  rome: { lon: 12.5, lat: 41.9 },
  carthage: { lon: 10.32, lat: 36.85 },
  alexandria: { lon: 29.92, lat: 31.2 },
  london: { lon: -0.13, lat: 51.51 },
  gibraltar: { lon: -5.35, lat: 36.14 },
  thebes: { lon: 32.64, lat: 25.72 },
  capeWrath: { lon: -5.0, lat: 58.63 },
  capeStVincent: { lon: -9.0, lat: 37.02 },
  caspianEast: { lon: 54.0, lat: 42.0 },
  sicily: { lon: 14.0, lat: 37.5 }
};

async function generateAncientRome(points = 4) {
  worldContext.graphWidth = ANCIENT_ROME_GRAPH.width;
  worldContext.graphHeight = ANCIENT_ROME_GRAPH.height;
  setTestSettings({ points, template: "ancient-rome", heightExponent: 1.8 });
  const grid = generateGrid("earth-ancient-rome-test", ANCIENT_ROME_GRAPH.width, ANCIENT_ROME_GRAPH.height);
  const heights = await HeightmapGenerator.generate(worldContext, viewContext, appServices, grid);
  return { grid, heights };
}

function nearestRomeCell(
  grid: ReturnType<typeof generateGrid>,
  lon: number,
  lat: number,
  heights?: Uint8Array
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < grid.points.length; i++) {
    if (heights && heights[i] < HeightThreshold.WATER_MAX_HEIGHT) continue;
    const [x, y] = grid.points[i];
    const here = mapPointToLonLat(ANCIENT_ROME_REGION, ANCIENT_ROME_GRAPH.width, ANCIENT_ROME_GRAPH.height, x, y);
    const d = (here.lon - lon) ** 2 + (here.lat - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function isInsideRomeBbox(lon: number, lat: number): boolean {
  return (
    lon >= ANCIENT_ROME_REGION.west &&
    lon <= ANCIENT_ROME_REGION.east &&
    lat >= ANCIENT_ROME_REGION.south &&
    lat <= ANCIENT_ROME_REGION.north
  );
}

describe("fromEarthRegion ancient-rome", () => {
  it("frames the AD 117 empire from Britain to the Caspian", () => {
    expect(ANCIENT_ROME_REGION.west).toBeCloseTo(-11.5, 5);
    expect(ANCIENT_ROME_REGION.east).toBeCloseTo(56, 5);
    expect(ANCIENT_ROME_REGION.south).toBeCloseTo(21.5, 5);
    expect(ANCIENT_ROME_REGION.north).toBeCloseTo(59.5, 5);
    expect(isInsideRomeBbox(ROME_LANDMARKS.rome.lon, ROME_LANDMARKS.rome.lat)).toBe(true);
    expect(isInsideRomeBbox(ROME_LANDMARKS.london.lon, ROME_LANDMARKS.london.lat)).toBe(true);
    expect(isInsideRomeBbox(ROME_LANDMARKS.thebes.lon, ROME_LANDMARKS.thebes.lat)).toBe(true);
    expect(isInsideRomeBbox(ROME_LANDMARKS.caspianEast.lon, ROME_LANDMARKS.caspianEast.lat)).toBe(true);
    expect(isInsideRomeBbox(ROME_LANDMARKS.capeWrath.lon, ROME_LANDMARKS.capeWrath.lat)).toBe(true);
    expect(isInsideRomeBbox(ROME_LANDMARKS.capeStVincent.lon, ROME_LANDMARKS.capeStVincent.lat)).toBe(true);
    expect(ROME_LANDMARKS.capeStVincent.lon - ANCIENT_ROME_REGION.west).toBeGreaterThan(1);
    expect(ANCIENT_ROME_REGION.east - ROME_LANDMARKS.caspianEast.lon).toBeGreaterThan(1);
    expect(ANCIENT_ROME_REGION.north - ROME_LANDMARKS.capeWrath.lat).toBeGreaterThan(0.5);
    expect(ROME_LANDMARKS.thebes.lat - ANCIENT_ROME_REGION.south).toBeGreaterThan(2);
    expect(isInsideRomeBbox(10.75, 59.91), "Oslo").toBe(false);
    expect(isInsideRomeBbox(32.86, 39.93), "Ankara").toBe(true);
  });

  it("does not stretch Ancient Rome to the window aspect", () => {
    const midLat = ((ANCIENT_ROME_REGION.north + ANCIENT_ROME_REGION.south) / 2) * (Math.PI / 180);
    const expected = (KM_PER_DEG_LON_EQUATOR * Math.cos(midLat)) / KM_PER_DEG_LAT;
    const aspect = earthRegionAspect(ANCIENT_ROME_REGION);
    for (const [maxW, maxH] of [
      [960, 540],
      [540, 960],
      [800, 800]
    ] as const) {
      const fitted = earthRegionFitGraph(ANCIENT_ROME_REGION, maxW, maxH);
      expect(fitted.width / fitted.height, `${maxW}x${maxH} aspect`).toBeCloseTo(aspect, 2);
      expect(fitted.width).toBeLessThanOrEqual(maxW);
      expect(fitted.height).toBeLessThanOrEqual(maxH);
      const origin = lonLatToMapPoint(ANCIENT_ROME_REGION, fitted.width, fitted.height, 12.5, 41.9);
      const east = lonLatToMapPoint(ANCIENT_ROME_REGION, fitted.width, fitted.height, 13.5, 41.9);
      const north = lonLatToMapPoint(ANCIENT_ROME_REGION, fitted.width, fitted.height, 12.5, 42.9);
      const dx = Math.hypot(east.x - origin.x, east.y - origin.y);
      const dy = Math.hypot(north.x - origin.x, north.y - origin.y);
      expect(dx / dy, `${maxW}x${maxH}`).toBeCloseTo(expected, 2);
    }
  });

  it("keeps Rome, Britain and Thebes as land and Sicily separate from Italy", async () => {
    const { grid, heights } = await generateAncientRome(6);
    const rome = nearestRomeCell(grid, ROME_LANDMARKS.rome.lon, ROME_LANDMARKS.rome.lat, heights);
    const london = nearestRomeCell(grid, ROME_LANDMARKS.london.lon, ROME_LANDMARKS.london.lat, heights);
    const thebes = nearestRomeCell(grid, ROME_LANDMARKS.thebes.lon, ROME_LANDMARKS.thebes.lat, heights);
    expect(heights[rome]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    expect(heights[london]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);
    expect(heights[thebes]).toBeGreaterThanOrEqual(HeightThreshold.WATER_MAX_HEIGHT);

    const [lx] = grid.points[london];
    const [tx, ty] = grid.points[thebes];
    expect(lx, "Britain is on the western half").toBeLessThan(ANCIENT_ROME_GRAPH.width / 2);
    expect(tx, "Thebes is on the eastern half").toBeGreaterThan(ANCIENT_ROME_GRAPH.width / 2);
    expect(ty, "Thebes is on the southern half").toBeGreaterThan(ANCIENT_ROME_GRAPH.height / 2);

    const italy = landComponentId(heights, grid, rome);
    const sicily = landComponentId(
      heights,
      grid,
      nearestRomeCell(grid, ROME_LANDMARKS.sicily.lon, ROME_LANDMARKS.sicily.lat, heights)
    );
    expect(italy, "italy land").toBeGreaterThanOrEqual(0);
    expect(sicily, "sicily land").toBeGreaterThanOrEqual(0);
    expect(italy !== sicily, `Italy-Sicily ${italy}/${sicily}`).toBe(true);

    const raster = await loadEarthRaster(ANCIENT_ROME_REGION);
    expect(sampleLand(raster, ROME_LANDMARKS.rome.lon, ROME_LANDMARKS.rome.lat), "Rome").toBe(true);
    expect(sampleLand(raster, ROME_LANDMARKS.carthage.lon, ROME_LANDMARKS.carthage.lat), "Carthage").toBe(true);
    expect(sampleLand(raster, ROME_LANDMARKS.alexandria.lon, ROME_LANDMARKS.alexandria.lat), "Alexandria").toBe(true);
    expect(sampleLand(raster, ROME_LANDMARKS.london.lon, ROME_LANDMARKS.london.lat), "London").toBe(true);
    expect(sampleLand(raster, ROME_LANDMARKS.thebes.lon, ROME_LANDMARKS.thebes.lat), "Thebes").toBe(true);
    expect(sampleLand(raster, 14.5, 40.9), "Campania").toBe(true);
    expect(sampleLand(raster, 12.25, 45.5), "Veneto").toBe(true);
    expect(sampleLand(raster, 29.0, 41.05), "Byzantium").toBe(true);
  }, 20000);
});
