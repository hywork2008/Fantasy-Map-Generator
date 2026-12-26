/**
 * Climate zones: groups of neighbouring land cells with similar temperature and precipitation that
 * share one year's harvest weather (docs/plan/harvest-weather-variability.md §4.2). Built
 * deterministically from the map's heights, temperatures and precipitation, so they are not saved:
 * every load rebuilds the same zones.
 */
import { getAnnualPrecipitationProxy } from "./precipitationUnits";

/** Cells above this height stop growth: a high range parts the weather of its two sides. */
export const CLIMATE_ZONE_BARRIER_HEIGHT = 85;
/** Largest distance from a zone's seed cell, km. */
export const CLIMATE_ZONE_RADIUS_KM = 250;
/** Largest annual-mean temperature difference from the seed, °C. */
export const CLIMATE_ZONE_TEMPERATURE_C = 3;
/** Largest precipitation ratio to the seed. */
export const CLIMATE_ZONE_PRECIPITATION_RATIO = 1.4;
/** Zones smaller than this join their most similar neighbour, km². */
export const CLIMATE_ZONE_MIN_AREA_KM2 = 20000;

const LAND_HEIGHT = 20;
const MIN_PRECIPITATION = 0.5;

export interface ClimateZoneInput {
  readonly cells: {
    readonly i: ArrayLike<number>;
    readonly c: readonly (readonly number[])[];
    readonly h: ArrayLike<number>;
    readonly p: readonly (readonly [number, number])[];
    readonly g?: ArrayLike<number>;
    readonly area?: ArrayLike<number>;
  };
  readonly gridCells: {
    readonly temp?: ArrayLike<number>;
    readonly prec?: ArrayLike<number>;
    readonly precHalf?: ArrayLike<number>;
  };
  /** Northern edge latitude and total latitude span of the map, degrees. */
  readonly latN: number;
  readonly latT: number;
  readonly graphHeight: number;
  /** km per map unit. */
  readonly distanceScale: number;
}

export interface ClimateZones {
  /** Zone id per pack cell; -1 for water. Ids run 0..count-1 in order of their first cell. */
  readonly zoneByCell: Int32Array;
  readonly count: number;
  /** Adjacent zones of each zone, ascending. */
  readonly neighbours: readonly (readonly number[])[];
}

export function buildClimateZones(input: ClimateZoneInput): ClimateZones {
  const { cells, gridCells, latN, latT, graphHeight } = input;
  const km = input.distanceScale > 0 ? input.distanceScale : 1;
  const n = cells.i.length;
  const land = (i: number) => (cells.h[i] ?? 0) >= LAND_HEIGHT;
  const passable = (i: number) => land(i) && (cells.h[i] ?? 0) <= CLIMATE_ZONE_BARRIER_HEIGHT;
  const grid = (i: number) => cells.g?.[i] ?? i;
  const temp = new Float64Array(n);
  const prec = new Float64Array(n);
  const tier = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    temp[i] = gridCells.temp?.[grid(i)] ?? 0;
    prec[i] = Math.max(MIN_PRECIPITATION, getAnnualPrecipitationProxy(gridCells, grid(i)) ?? MIN_PRECIPITATION);
    const y = cells.p[i]?.[1] ?? 0;
    const latitude = graphHeight > 0 ? latN - (y / graphHeight) * latT : 0;
    tier[i] = Math.floor(Math.abs(latitude - 89) / 30);
  }
  const area = (i: number) => Math.max(0, cells.area?.[i] ?? 0) * km * km;
  const distance = (a: number, b: number) =>
    Math.hypot((cells.p[a]?.[0] ?? 0) - (cells.p[b]?.[0] ?? 0), (cells.p[a]?.[1] ?? 0) - (cells.p[b]?.[1] ?? 0)) * km;
  const logRatio = Math.log(CLIMATE_ZONE_PRECIPITATION_RATIO);
  const dissimilarity = (a: number, b: number) =>
    Math.abs(temp[a] - temp[b]) / CLIMATE_ZONE_TEMPERATURE_C + Math.abs(Math.log(prec[a] / prec[b])) / logRatio;

  const zone = new Int32Array(n).fill(-1);
  const seeds: number[] = [];
  // 1. Grow from the lowest unassigned passable land cell, always comparing to the seed so a zone's
  // climate cannot drift cell by cell.
  for (let s = 0; s < n; s++) {
    if (!passable(s) || zone[s] >= 0) continue;
    const id = seeds.length;
    seeds.push(s);
    zone[s] = id;
    const queue = [s];
    for (let q = 0; q < queue.length; q++) {
      for (const j of cells.c[queue[q]] ?? []) {
        if (zone[j] >= 0 || !passable(j) || tier[j] !== tier[s]) continue;
        if (Math.abs(temp[j] - temp[s]) > CLIMATE_ZONE_TEMPERATURE_C) continue;
        if (Math.abs(Math.log(prec[j] / prec[s])) > logRatio) continue;
        if (distance(s, j) > CLIMATE_ZONE_RADIUS_KM) continue;
        zone[j] = id;
        queue.push(j);
      }
    }
  }
  // 2. High mountain cells join the adjacent zone whose seed is closest in temperature.
  for (let pass = 0; pass < n; pass++) {
    let changed = false;
    let left = false;
    for (let i = 0; i < n; i++) {
      if (!land(i) || zone[i] >= 0) continue;
      let best = -1;
      for (const j of cells.c[i] ?? []) {
        const z = zone[j];
        if (z < 0) continue;
        if (best < 0 || Math.abs(temp[seeds[z]] - temp[i]) < Math.abs(temp[seeds[best]] - temp[i])) best = z;
      }
      if (best >= 0) {
        zone[i] = best;
        changed = true;
      } else left = true;
    }
    if (!left || !changed) break;
  }
  // Land with no passable land around it at all (a lone peak island) is its own zone.
  for (let i = 0; i < n; i++) {
    if (!land(i) || zone[i] >= 0) continue;
    const id = seeds.length;
    seeds.push(i);
    const queue = [i];
    zone[i] = id;
    for (let q = 0; q < queue.length; q++)
      for (const j of cells.c[queue[q]] ?? [])
        if (land(j) && zone[j] < 0) {
          zone[j] = id;
          queue.push(j);
        }
  }

  // 3. Merge zones under the minimum area into the most similar adjacent zone, smallest first.
  // Isolated small islands stay as they are.
  const members: number[][] = seeds.map(() => []);
  for (let i = 0; i < n; i++) if (zone[i] >= 0) members[zone[i]].push(i);
  const zoneArea = members.map(list => list.reduce((sum, i) => sum + area(i), 0));
  const parent = seeds.map((_, k) => k);
  const root = (k: number): number => {
    while (parent[k] !== k) k = parent[k] = parent[parent[k]];
    return k;
  };
  for (let round = 0; round < 10; round++) {
    const small = seeds
      .map((_, k) => k)
      .filter(k => root(k) === k && zoneArea[k] < CLIMATE_ZONE_MIN_AREA_KM2)
      .sort((a, b) => zoneArea[a] - zoneArea[b] || a - b);
    let merged = false;
    for (const k of small) {
      if (root(k) !== k || zoneArea[k] >= CLIMATE_ZONE_MIN_AREA_KM2) continue;
      const border = new Set<number>();
      for (const i of members[k]) for (const j of cells.c[i] ?? []) if (zone[j] >= 0) border.add(root(zone[j]));
      border.delete(k);
      if (!border.size) continue;
      const target = [...border].sort(
        (a, b) => dissimilarity(seeds[a], seeds[k]) - dissimilarity(seeds[b], seeds[k]) || a - b
      )[0];
      parent[k] = target;
      for (const i of members[k]) zone[i] = target;
      members[target].push(...members[k]);
      members[k] = [];
      zoneArea[target] += zoneArea[k];
      zoneArea[k] = 0;
      merged = true;
    }
    if (!merged) break;
  }

  // Renumber to 0..count-1 in order of first cell.
  const renumber = new Map<number, number>();
  const zoneByCell = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (zone[i] < 0) continue;
    const r = root(zone[i]);
    let id = renumber.get(r);
    if (id === undefined) {
      id = renumber.size;
      renumber.set(r, id);
    }
    zoneByCell[i] = id;
  }
  const adjacency = Array.from({ length: renumber.size }, () => new Set<number>());
  for (let i = 0; i < n; i++) {
    const a = zoneByCell[i];
    if (a < 0) continue;
    for (const j of cells.c[i] ?? []) {
      const b = zoneByCell[j];
      if (b >= 0 && b !== a) adjacency[a].add(b);
    }
  }
  return {
    zoneByCell,
    count: renumber.size,
    neighbours: adjacency.map(set => [...set].sort((a, b) => a - b))
  };
}

const cache = new WeakMap<object, { key: readonly unknown[]; zones: ClimateZones }>();

/**
 * Zones for the current map, rebuilt when the cells, heights, temperatures or precipitation arrays
 * change (a new map, a load, or an edit that replaces them).
 */
export function getClimateZones(input: ClimateZoneInput): ClimateZones {
  const key = [
    input.cells.h,
    input.cells.g,
    input.gridCells.temp,
    input.gridCells.prec,
    input.gridCells.precHalf,
    input.latN,
    input.latT,
    input.graphHeight,
    input.distanceScale
  ];
  const cached = cache.get(input.cells);
  if (cached && cached.key.length === key.length && cached.key.every((value, k) => value === key[k]))
    return cached.zones;
  const zones = buildClimateZones(input);
  cache.set(input.cells, { key, zones });
  return zones;
}
