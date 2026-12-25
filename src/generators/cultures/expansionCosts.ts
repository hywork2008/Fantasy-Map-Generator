import { isForestBiome } from "@/data/biomeCatalog";
import type { PackedGraph } from "@/types/PackedGraph";
import type { BiomesData } from "@/types/WorldState";
import { minmax } from "@/utils";

/** What a culture pays to spread into a cell, by the ground and the culture's type. */
export function createExpansionCosts(pack: PackedGraph, biomesData: BiomesData) {
  const { cells, cultures } = pack;

  const getBiomeCost = (c: number, biome: number, type: string) => {
    if (cells.biomeCode[cultures[c].center as number] === biome) return 10; // tiny penalty for native biome
    if (type === "Hunting") return biomesData.cost[biome] * 5; // non-native biome penalty for hunters
    if (type === "Nomadic" && isForestBiome(biomesData, biome)) return biomesData.cost[biome] * 10; // forest tag penalty for nomads
    if (type === "Desert" && isForestBiome(biomesData, biome)) return biomesData.cost[biome] * 6; // forest tag penalty for desert cultures, mirrors Nomadic
    return biomesData.cost[biome] * 2; // general non-native biome penalty
  };

  const getHeightCost = (i: number, h: number, type: string) => {
    const f = pack.features[cells.f[i]],
      a = cells.area[i];
    if (type === "Lake" && f.type === "lake") return 10; // no lake crossing penalty for Lake cultures
    if (type === "Naval" && h < 20) return a * 2; // low sea/lake crossing penalty for Naval cultures
    if (type === "Colonial" && h < 20) return a * 2; // colonial cultures keep sea lanes to the metropole, like Naval
    if (type === "Marsh" && h < 20) return a * 3; // water-adapted delta/polder cultures, slightly above Naval
    if (type === "Nomadic" && h < 20) return a * 50; // giant sea/lake crossing penalty for Nomads
    if (type === "Desert" && h < 20) return a * 20; // arid caravan cultures dislike water crossings, less severely than Nomadic
    if (h < 20) return a * 6; // general sea/lake crossing penalty
    if (type === "Highland" && h < 44) return 3000; // giant penalty for highlanders on lowlands
    if (type === "Highland" && h < 62) return 200; // giant penalty for highlanders on lowhills
    if (type === "Highland") return 0; // no penalty for highlanders on highlands
    if (h >= 67) return 200; // general mountains crossing penalty
    if (h >= 44) return 30; // general hills crossing penalty
    return 0;
  };

  const getRiverCost = (riverId: number, cellId: number, type: string) => {
    if (type === "River") return riverId ? 0 : 100; // penalty for river cultures
    if (type === "Marsh") return riverId ? 0 : 50; // deltas follow river distributaries, but less strictly than River culture
    if (!riverId) return 0; // no penalty for others if there is no river
    return minmax(cells.fl[cellId] / 10, 20, 100); // river penalty from 20 to 100 based on flux
  };

  const getTypeCost = (t: number, type: string) => {
    const isSeaComfortable = type === "Naval" || type === "Colonial" || type === "Marsh";
    if (t === 1) return isSeaComfortable || type === "Lake" ? 0 : type === "Nomadic" ? 60 : 20; // penalty for coastline
    if (t === 2) return type === "Naval" || type === "Nomadic" || type === "Colonial" ? 30 : 0; // low penalty for land level 2
    if (t !== -1) return type === "Naval" || type === "Lake" ? 100 : type === "Colonial" ? 60 : 0; // penalty for mainland
    return 0;
  };

  return { getBiomeCost, getHeightCost, getRiverCost, getTypeCost };
}
