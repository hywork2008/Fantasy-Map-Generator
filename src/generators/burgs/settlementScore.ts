import type { WorldContext } from "@/context/worldContext";
import { getRaceById } from "@/data/races";
import type { Burg } from "@/types/models";
import { getSettlementBaseSize } from "../settlementSuitability";

export function getSettlementScore(world: WorldContext, cellId: number, legacyScore: number): number {
  const { pack, grid } = world;
  const culture = pack.cultures[pack.cells.culture[cellId]];
  const race = getRaceById(pack.races, culture?.race);
  // Specialized ecologies retain their established terrain ranking.
  if (race?.key && race.key !== "human") return legacyScore;
  return getSettlementBaseSize(pack.cells, cellId, grid.cells.temp, grid.cells.prec, pack.features);
}

/**
 * The people a town is sited for before roads and the final population exist: the same estimate
 * the river search reserves (settlement score / 5, × 1.5 for a capital), scaled to people.
 * Harbour-model maps record it (`burg.sitePopulation`).
 */
export function provisionalPopulation(world: WorldContext, burg: Burg): number {
  const { cells } = world.pack;
  const base = cells.capacity ? getSettlementScore(world, burg.cell, cells.s?.[burg.cell] ?? 0) / 5 : 0;
  const population = (burg.population ?? base * (burg.capital ? 1.5 : 1)) * world.populationRate * world.urbanization;
  return Number.isFinite(population) ? population : 50;
}
