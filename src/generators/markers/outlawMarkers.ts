/** Brigands on the roads and pirates on the sea routes. */

import { worldContext } from "@/context/worldContext";
import { isDesertBiome, isForestBiome, isNomadicBiome, isWetlandBiome } from "@/data/biomeCatalog";
import type { PackedGraph } from "@/types/PackedGraph";
import { ra, rw } from "@/utils";
import { Names } from "../names-generator";
import { Routes } from "../routes-generator";
import type { MarkerHost } from "./markerHost";

const GANG_ANIMALS = [
  "Apes",
  "Badgers",
  "Bears",
  "Beavers",
  "Bisons",
  "Boars",
  "Cats",
  "Crows",
  "Dogs",
  "Foxes",
  "Hares",
  "Hawks",
  "Hyenas",
  "Jackals",
  "Jaguars",
  "Leopards",
  "Lions",
  "Owls",
  "Panthers",
  "Rats",
  "Ravens",
  "Rooks",
  "Scorpions",
  "Sharks",
  "Snakes",
  "Spiders",
  "Tigers",
  "Wolfs",
  "Wolverines",
  "Falcons"
];

const GANG_TYPES = { brigands: 4, bandits: 3, robbers: 1, highwaymen: 1 };

export function listBrigands(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.culture[i] && Routes.hasRoad(i));
}

export function addBrigands(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const culture = cells.culture[cell];
  const locality = getGangLocality(host, cells.biomeCode[cell], cells.h[cell]);

  const name = `${Names.getCulture(culture)} ${ra(GANG_ANIMALS)}`;
  const legend = `A gang of ${locality} ${rw(GANG_TYPES)}.`;
  notes.push({ id, name, legend });
}

// Pirates spawn on sea routes
export function listPirates(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] < 20 && Routes.isConnected(i));
}

export function addPirates(id: string) {
  const name = "Pirates";
  const legend = "Pirate ships have been spotted in these waters.";
  worldContext.notes.push({ id, name, legend });
}

function getGangLocality(host: MarkerHost, biome: number, height: number) {
  const { biomesData } = host.worldContext;
  if (height >= 70) return "highlander";
  if (isDesertBiome(biomesData, biome)) return "desert";
  if (isNomadicBiome(biomesData, biome) && !isDesertBiome(biomesData, biome)) return "mounted";
  if (isForestBiome(biomesData, biome)) return "forest";
  if (isWetlandBiome(biomesData, biome)) return "swamp";
  return "angry";
}
