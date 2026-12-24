/**
 * The people of an Earth region with a table of its own (EarthRegion `people`; docs/plan/population-japan.md §4):
 * the carrying capacity of each area is scaled so that the map starts with the table's country people, and the
 * towns so that the big ones hold their share. Everything here does nothing on any other map.
 */
import type { WorldContext } from "@/context/worldContext";
import type { EarthRegionArea, EarthRegionPeople } from "@/data/earthRegions";
import type { Burg } from "@/types/models";
import { isInsideRing } from "./earthRegionRaster";
import { getShownEarthRegion } from "./earthRegionWindow";
import { estimateCellFoodProduction } from "./estimatedFoodProduction";
import { INITIAL_POPULATION_FRACTION_OF_K } from "./initialPopulationCohorts";
import { calculateSubsistence } from "./subsistenceCapacity";

/** The fields cap some cells below their share, so the areas are fitted in rounds; one short of land stays short. */
const FIT_ROUNDS = 40;
const FIT_TOLERANCE = 0.005;
/** An area whose people rise by less than this in a round, though still short of the table, has no fields left. */
const FIT_LEAST_RISE = 0.001;
const RADIANS_PER_DEGREE = Math.PI / 180;

function getLonLat(world: Readonly<WorldContext>, cellId: number): readonly [number, number] {
  const [x, y] = world.pack.cells.p[cellId];
  const { lonW = 0, lonT = 0, latN = 0, latT = 0 } = world.mapCoordinates;
  return [lonW + (x / world.graphWidth) * lonT, latN - (y / world.graphHeight) * latT];
}

export function getEarthRegionPeople(world: Readonly<WorldContext>): EarthRegionPeople | undefined {
  return getShownEarthRegion(world)?.people;
}

/** Squared distance in degrees of latitude. */
function getDistance2([lon, lat]: readonly [number, number], [x, y]: readonly [number, number]): number {
  const eastward = (x - lon) * Math.cos(lat * RADIANS_PER_DEGREE);
  const northward = y - lat;
  return eastward * eastward + northward * northward;
}

/** The area of the nearest place. */
export function findArea(people: EarthRegionPeople, lon: number, lat: number): EarthRegionArea {
  let nearest = people.areas[0];
  let least = Number.POSITIVE_INFINITY;
  for (const area of people.areas)
    for (const place of area.places) {
      const distance = getDistance2([lon, lat], place);
      if (distance < least) {
        least = distance;
        nearest = area;
      }
    }
  return nearest;
}

export function getCellArea(world: Readonly<WorldContext>, cellId: number): EarthRegionArea | undefined {
  const people = getEarthRegionPeople(world);
  return people && findArea(people, ...getLonLat(world, cellId));
}

/** The land cell nearest each of the places, each cell once. */
export function findNearestLandCells(
  world: Readonly<WorldContext>,
  places: readonly (readonly [number, number])[]
): number[] {
  const { cells } = world.pack;
  const nearest = places.map(place => {
    let best = -1;
    let least = Number.POSITIVE_INFINITY;
    for (const cellId of cells.i) {
      if (cells.h[cellId] < 20) continue;
      const distance = getDistance2(getLonLat(world, cellId), place);
      if (distance < least) {
        least = distance;
        best = cellId;
      }
    }
    return best;
  });
  return [...new Set(nearest.filter(cellId => cellId >= 0))];
}

/** Whether towns may stand in the cell: not in the areas the region's table leaves without any. */
export function allowsTowns(world: Readonly<WorldContext>, cellId: number): boolean {
  return !getCellArea(world, cellId)?.townless;
}

/** Whether the cell was still marsh in the region's period, whatever today's terrain grows there. */
export function isUndrainedLand(world: Readonly<WorldContext>, cellId: number): boolean {
  const rings = getShownEarthRegion(world)?.undrainedLand;
  if (!rings) return false;
  const [lon, lat] = getLonLat(world, cellId);
  return rings.some(ring => isInsideRing(ring, lon, lat));
}

/**
 * Scales `cells.capacity` area by area until the country people a standard start settles (60% of what the land
 * feeds) are the table's, less those who live in its towns. Within an area people follow the terrain score, less where the fields yield under the
 * area's mean: hill farms that give half the harvest hold half the people.
 */
export function fitCapacityToRegionPeople(world: WorldContext): void {
  const people = getEarthRegionPeople(world);
  if (!people) return;
  const { cells } = world.pack;
  const cellsByArea = new Map<EarthRegionArea, number[]>(people.areas.map(area => [area, []]));
  for (const cellId of cells.i)
    if (cells.capacity[cellId] > 0) cellsByArea.get(findArea(people, ...getLonLat(world, cellId)))!.push(cellId);

  const { yieldKgPerHa } = estimateCellFoodProduction(world);
  for (const ids of cellsByArea.values()) {
    const total = ids.reduce((sum, id) => sum + cells.capacity[id], 0);
    const mean = ids.reduce((sum, id) => sum + cells.capacity[id] * yieldKgPerHa[id], 0) / total;
    if (mean > 0) for (const id of ids) cells.capacity[id] *= Math.min(1, yieldKgPerHa[id] / mean);
  }

  const rate = Math.max(1, world.populationRate || 1);
  const lastSettled = new Map<EarthRegionArea, number>();
  for (let round = 0; round < FIT_ROUNDS; round++) {
    const { subsistenceCapacity } = calculateSubsistence(world);
    let widest = 0;
    for (const [area, ids] of cellsByArea) {
      const settled = ids.reduce((sum, id) => sum + subsistenceCapacity[id], 0) * INITIAL_POPULATION_FRACTION_OF_K;
      if (!(settled > 0)) continue;
      const factor = (area.people * people.countryShare) / rate / settled;
      // More capacity would feed nobody there, and the towns, sized by the fields' share of it, would shrink to nothing.
      if (factor - 1 > FIT_TOLERANCE && settled < (lastSettled.get(area) ?? 0) * (1 + FIT_LEAST_RISE)) {
        cellsByArea.delete(area);
        continue;
      }
      lastSettled.set(area, settled);
      widest = Math.max(widest, Math.abs(factor - 1));
      for (const id of ids) cells.capacity[id] *= factor;
    }
    if (widest <= FIT_TOLERANCE) return;
  }
}

/**
 * How many more people the table gives each area than its terrain score alone would (population-japan.md §6.2). Read
 * from the score itself, so it stays the same once the capacity has been fitted.
 */
function getAreaWeights(world: Readonly<WorldContext>, people: EarthRegionPeople): Map<string, number> {
  const { cells } = world.pack;
  const scores = new Map<string, number>();
  for (const cellId of cells.i) {
    if (!(cells.s[cellId] > 0)) continue;
    const { name } = findArea(people, ...getLonLat(world, cellId));
    scores.set(name, (scores.get(name) ?? 0) + cells.s[cellId] * cells.area[cellId]);
  }
  return new Map(people.areas.map(area => [area.name, area.people / (scores.get(area.name) || area.people)]));
}

/**
 * Scales the towns' people: the town nearest the largest one's place to its own figure, and the others by their area's
 * weight (a town grows out of the country around it) and one factor for all that brings the big towns together to their
 * share of the region's people. `resize` stores a town's new population.
 */
export function fitTownsToRegionPeople(world: Readonly<WorldContext>, resize: (burg: Burg, factor: number) => void) {
  const people = getEarthRegionPeople(world);
  if (!people) return;
  const { from, share, largest } = people.bigTowns;
  const perPoint = Math.max(1, world.populationRate || 1) * Math.max(0, world.urbanization ?? 1);
  const towns = world.pack.burgs.filter(burg => burg?.i && !burg.removed && !burg.lock && (burg.population ?? 0) > 0);
  if (!towns.length || !(perPoint > 0)) return;
  const weights = getAreaWeights(world, people);
  const size = (burg: Burg) => (burg.population ?? 0) * perPoint;
  const weighted = new Map(towns.map(burg => [burg, size(burg) * weights.get(getCellArea(world, burg.cell)!.name)!]));
  const first = towns.reduce((best, burg) =>
    getDistance2(getLonLat(world, burg.cell), largest.place) < getDistance2(getLonLat(world, best.cell), largest.place)
      ? burg
      : best
  );

  const others = towns.filter(burg => burg !== first);
  const wanted = people.areas.reduce((sum, area) => sum + area.people, 0) * share - largest.people;
  // No other town outgrows the largest one.
  const grown = (burg: Burg, factor: number) => Math.min(weighted.get(burg)! * factor, largest.people);
  const inBigTowns = (factor: number) =>
    others.reduce((sum, burg) => sum + (grown(burg, factor) >= from ? grown(burg, factor) : 0), 0);
  let low = 0;
  let high = from / Math.max(...weighted.values());
  while (inBigTowns(high) < wanted && others.some(burg => grown(burg, high) < largest.people)) high *= 2;
  for (let step = 0; step < 40; step++) {
    const middle = (low + high) / 2;
    if (inBigTowns(middle) < wanted) low = middle;
    else high = middle;
  }
  resize(first, largest.people / size(first));
  for (const burg of others) resize(burg, grown(burg, high) / size(burg));
}
