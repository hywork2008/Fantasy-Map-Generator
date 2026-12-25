import type { WorldContext } from "@/context/worldContext";
import { isForestBiome, isNomadicBiome } from "@/data/biomeCatalog";
import type { Burg } from "@/types/models";
import { P } from "@/utils";
import { COA } from "../emblem/generator";

export function getBurgType(world: WorldContext, cellId: number, port?: number) {
  const { pack } = world;
  const { cells, features } = pack;

  if (port) return "Naval";

  const haven = cells.haven[cellId];
  if (haven !== undefined && features[cells.f[haven]].type === "lake") return "Lake";

  if (cells.h[cellId] > 60) return "Highland";

  if (cells.r[cellId] && cells.fl[cellId] >= 100) return "River";

  const biome = cells.biomeCode[cellId];
  const population = cells.pop[cellId];
  const { biomesData } = world;
  if (!cells.burg[cellId] || population <= 5) {
    if (population < 5 && isNomadicBiome(biomesData, biome)) return "Nomadic";
    if (isForestBiome(biomesData, biome)) return "Hunting";
  }

  return "Generic";
}

export function defineEmblem(world: WorldContext, burg: Burg) {
  const { pack } = world;
  burg.type = getBurgType(world, burg.cell, burg.port);

  const state = pack.states[burg.state as number];
  const stateCOA = state.coa;

  let kinship = 0.25;
  if (burg.capital) kinship += 0.1;
  else if (burg.port) kinship -= 0.1;
  if (burg.culture !== state.culture) kinship -= 0.25;

  const type = burg.capital && P(0.2) ? "Capital" : burg.type === "Generic" ? "City" : burg.type;
  burg.coa = COA.generate(stateCOA, kinship, null, type);
  burg.coa.shield = COA.getShield(burg.culture!, burg.state!);
}
