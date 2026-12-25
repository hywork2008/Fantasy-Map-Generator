import type { WorldContext } from "@/context/worldContext";
import type { Burg } from "@/types/models";
import { Names } from "../names-generator";
import type { PlacementWork } from "./placementWork";
import { elevationAllowsFormalHarbor } from "./portCandidates";
import { getPortState } from "./portSelection";
import { distanceFromCenterToHavenEdge } from "./shorePosition";

/**
 * Rural `cells.pop` units that make a burg-less state holding count as a
 * settled overseas landmass. Cell Info people = pop × populationRate
 * (default 1000), so 1 unit is about a hamlet.
 */
const MIN_OVERSEAS_RURAL_POP = 1;

/**
 * A state that already holds two or more sea landmasses (continent, island,
 * or isle) needs a sea port on each settled one. Rural population is assigned
 * from habitability before burg placement, and states later flood-fill across
 * water, so a fertile island can be fully owned and populated with zero
 * towns. Those holdings still need a harbour or they stay off the searoute
 * network.
 */
export function ensureStateLandmassPorts(work: PlacementWork): void {
  const { pack } = work.worldContext;
  const { burgs, cells, features } = pack;
  if (!burgs?.length || !cells.i?.length || !features?.length) return;

  const holdings = new Map<string, { stateId: number; landFeatureId: number; pop: number; hasBurg: boolean }>();
  const holdingKey = (stateId: number, landFeatureId: number) => `${stateId}:${landFeatureId}`;
  const addHolding = (stateId: number, landFeatureId: number) => {
    const key = holdingKey(stateId, landFeatureId);
    const existing = holdings.get(key);
    if (existing) return existing;
    const created = { stateId, landFeatureId, pop: 0, hasBurg: false };
    holdings.set(key, created);
    return created;
  };

  for (const cellId of cells.i) {
    if (cells.h[cellId] < 20) continue;
    const stateId = cells.state[cellId];
    if (!stateId) continue;
    const landFeatureId = getSeaLandmassId(work.worldContext, cells.f[cellId]);
    if (landFeatureId === null) continue;
    addHolding(stateId, landFeatureId).pop += cells.pop?.[cellId] ?? 0;
  }

  for (const burg of burgs) {
    if (!burg.i || burg.removed || !burg.state) continue;
    const landFeatureId = getSeaLandmassId(work.worldContext, cells.f[burg.cell]);
    if (landFeatureId === null) continue;
    addHolding(burg.state, landFeatureId).hasBurg = true;
  }

  const landFeaturesByState = new Map<number, Set<number>>();
  for (const holding of holdings.values()) {
    if (!holding.hasBurg && holding.pop < MIN_OVERSEAS_RURAL_POP) continue;
    const owned = landFeaturesByState.get(holding.stateId);
    if (owned) owned.add(holding.landFeatureId);
    else landFeaturesByState.set(holding.stateId, new Set([holding.landFeatureId]));
  }

  for (const [stateId, landFeatures] of landFeaturesByState) {
    if (landFeatures.size < 2) continue;
    for (const landFeatureId of landFeatures) {
      if (stateHasSeaPortCandidate(work.worldContext, stateId, landFeatureId)) continue;
      const cell = pickBestStateHarborCell(work.worldContext, stateId, landFeatureId);
      if (cell === null) continue;
      addGeneratedBurg(work, cell, stateId);
    }
  }
}

function getSeaLandmassId(world: WorldContext, featureId: number): number | null {
  const feature = world.pack.features[featureId];
  if (feature?.type !== "island" || feature.group === "lake_island") return null;
  return feature.i ?? featureId;
}

function isViableSeaHarborCell(world: WorldContext, cellId: number): boolean {
  const { cells, features } = world.pack;
  const haven = cells.haven[cellId];
  if (!haven || !cells.harbor[cellId]) return false;
  const feature = features[cells.f[haven]];
  if (feature?.type !== "ocean" || feature.cells <= 1) return false;
  if (world.grid.cells.temp[cells.g[cellId]] <= 0) return false;
  return elevationAllowsFormalHarbor(world, cellId);
}

function stateHasSeaPortCandidate(world: WorldContext, stateId: number, landFeatureId: number): boolean {
  const { burgs, cells } = world.pack;
  return burgs.some(burg => {
    if (!burg.i || burg.removed || getPortState(world, burg) !== stateId) return false;
    if (cells.f[burg.cell] !== landFeatureId) return false;
    if (burg.lock && burg.port && cells.haven[burg.cell]) {
      const water = world.pack.features[cells.f[cells.haven[burg.cell]]];
      return water?.type === "ocean";
    }
    return isViableSeaHarborCell(world, burg.cell);
  });
}

function pickBestStateHarborCell(world: WorldContext, stateId: number, landFeatureId: number): number | null {
  const { cells } = world.pack;
  let best: number | null = null;
  let bestHarbor = Number.POSITIVE_INFINITY;
  let bestShore = Number.POSITIVE_INFINITY;
  let bestSuitability = Number.NEGATIVE_INFINITY;
  for (const cellId of cells.i) {
    if (cells.state[cellId] !== stateId || cells.f[cellId] !== landFeatureId) continue;
    if (cells.burg[cellId] || cells.h[cellId] < 20) continue;
    if (!isViableSeaHarborCell(world, cellId)) continue;
    const harbor = cells.harbor[cellId];
    const shore = distanceFromCenterToHavenEdge(world, cellId);
    const suitability = cells.s?.[cellId] ?? 0;
    const betterHarbor = harbor < bestHarbor;
    const closerShore = harbor === bestHarbor && shore < bestShore;
    const betterSite = harbor === bestHarbor && shore === bestShore && suitability > bestSuitability;
    const earlierCell =
      harbor === bestHarbor && shore === bestShore && suitability === bestSuitability && cellId < (best ?? cellId);
    if (betterHarbor || closerShore || betterSite || earlierCell) {
      best = cellId;
      bestHarbor = harbor;
      bestShore = shore;
      bestSuitability = suitability;
    }
  }
  return best;
}

function addGeneratedBurg(work: PlacementWork, cell: number, stateId: number): Burg {
  const { pack } = work.worldContext;
  const { cells } = pack;
  const [x, y] = cells.p[cell];
  const burgId = pack.burgs.length;
  const culture = cells.culture[cell] || pack.states[stateId]?.culture || 0;
  const name = Names.getCulture(culture);
  const burg: Burg = {
    cell,
    x,
    y,
    i: burgId,
    state: stateId,
    culture,
    name,
    feature: cells.f[cell],
    capital: 0,
    security: 50,
    sanitation: 50,
    medicalCare: 50,
    stateHistory: [stateId]
  };
  pack.burgs.push(burg);
  cells.burg[cell] = burgId;
  work.landmassPortBurgIds.add(burgId);
  return burg;
}
