import type { WorldContext } from "@/context/worldContext";
import { getRaceById } from "@/data/races";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Burg } from "@/types/models";
import { gauss, rn } from "@/utils";
import { buildBurgDemographics } from "../burgDemographics";
import { Routes } from "../routes-generator";
import { getCellSubsistenceCapacity } from "../subsistenceCapacity";

export function definePopulation(world: WorldContext, burg: Burg) {
  const { pack } = world;
  const cellId = burg.cell;
  let population = pack.cells.s[cellId] / 5;
  const terrainCapacity = pack.cells.capacity[cellId] ?? 0;
  const localFoodCapacity = getCellSubsistenceCapacity(pack.cells, cellId);
  // Cities begin as service centres of their local rural base. Trade can raise
  // their effective capacity later, but a food-poor cell must not start dense.
  if (terrainCapacity > 0) population *= localFoodCapacity / terrainCapacity;
  if (burg.capital) population *= 1.5;
  const connectivityRate = Routes.getConnectivityRate(cellId);
  if (connectivityRate) population *= connectivityRate;
  const culture = pack.cultures[burg.culture ?? 0];
  if (getRaceById(pack.races, culture?.race)?.key === "giant") {
    // The source cell has an elevated strategic score to guarantee a Giant capital; it must
    // not turn that score into human-scale population.
    population = Math.min(population, Math.max(localFoodCapacity, 0.01));
  }
  population *= gauss(1, 1, 0.25, 4, 5); // randomize
  population += (((burg.i as number) % 100) - (cellId % 100)) / 1000; // unround
  const capacity = rn(Math.max(population, 0.01), 3);

  const initialPopulationSaturation = generationRequestStore.getState().initialPopulationSaturation / 100;
  burg.population = rn(capacity * initialPopulationSaturation, 3);
  // Group is usually assigned later in defineGroup(); apply default shares first, then
  // applyDemographics() after the group is known so fort/monastery/etc. get the right mix.
  applyDemographics(burg, capacity);
}

/**
 * Rebuild age/sex buckets from total population using the burg group's demographic profile.
 * Preserves capacity when already present; pass `capacity` on first population definition.
 */
export function applyDemographics(burg: Burg, capacity?: number): void {
  const population = burg.population ?? 0;
  const resolvedCapacity = capacity ?? burg.demographics?.capacity ?? population;
  const effectiveCapacity = burg.demographics?.effectiveCapacity ?? resolvedCapacity;
  const seedCapacity = burg.demographics?.seedCapacity ?? resolvedCapacity;
  burg.demographics = buildBurgDemographics(population, resolvedCapacity, burg.group, effectiveCapacity, seedCapacity);
}
