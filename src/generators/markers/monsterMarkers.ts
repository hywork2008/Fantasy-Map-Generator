/** Monsters of lakes, seas and hills. */

import { worldContext } from "@/context/worldContext";
import { mapSetting } from "@/simulation/mapOptions";
import type { PackedGraph } from "@/types/PackedGraph";
import { gauss, ra } from "@/utils";
import { Names } from "../names-generator";
import { Routes } from "../routes-generator";
import type { MarkerHost } from "./markerHost";

const TALE_TELLERS = [
  "Locals",
  "Elders",
  "Inscriptions",
  "Tipplers",
  "Legends",
  "Whispers",
  "Rumors",
  "Journeying folk",
  "Tales"
];

const MONSTER_ADJECTIVES = [
  "great",
  "big",
  "huge",
  "prime",
  "golden",
  "proud",
  "lucky",
  "fat",
  "giant",
  "hungry",
  "magical",
  "superior",
  "terrifying",
  "horrifying",
  "feared"
];

const MONSTER_SPECIES = [
  "Ogre",
  "Troll",
  "Cyclops",
  "Giant",
  "Monster",
  "Beast",
  "Dragon",
  "Undead",
  "Ghoul",
  "Vampire",
  "Hag",
  "Banshee",
  "Bearded Devil",
  "Roc",
  "Hydra",
  "Warg"
];

const MONSTER_HABITS = [
  "steals cattle at night",
  "prefers eating children",
  "doesn't mind human flesh",
  "keeps the region at bay",
  "eats kids whole",
  "abducts young women",
  "terrorizes the region",
  "harasses travelers in the area",
  "snatches people from homes",
  "attacks anyone who dares to approach its lair",
  "attacks unsuspecting victims"
];

export function listLakeMonsters(host: MarkerHost, { features }: PackedGraph) {
  return features
    .filter(feature => feature.type === "lake" && feature.group === "freshwater" && !host.occupied[feature.firstCell])
    .map(feature => feature.firstCell);
}

export function addLakeMonster(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const lake = pack.features[pack.cells.f[cell]];

  // Check that the feature is a lake in case the user clicked on a wrong
  // square
  if (lake.type !== "lake") return;

  const name = `${lake.name} Monster`;
  const length = gauss(10, 5, 5, 100);
  const legend = `${ra(TALE_TELLERS)} say a relic monster of ${length} ${mapSetting("heightUnit", host.worldContext)} long inhabits ${
    lake.name
  } Lake. Truth or lie, folks are afraid to fish in the lake.`;
  notes.push({ id, name, legend });
}

export function listSeaMonsters(host: MarkerHost, { cells, features }: PackedGraph) {
  return cells.i.filter(
    i => !host.occupied[i] && cells.h[i] < 20 && Routes.isConnected(i) && features[cells.f[i]].type === "ocean"
  );
}

export function addSeaMonster(host: MarkerHost, id: string) {
  const name = `${Names.getCultureShort(host.worldContext, host.viewContext, host.appServices, 0)} Monster`;
  const length = gauss(25, 10, 10, 100);
  const legend = `Old sailors tell stories of a gigantic sea monster inhabiting these dangerous waters. Rumors say it can be ${length} ${mapSetting("heightUnit", host.worldContext)} long.`;
  worldContext.notes.push({ id, name, legend });
}

export function listHillMonsters(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] >= 50 && cells.pop[i]);
}

export function addHillMonster(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const monster = ra(MONSTER_SPECIES);
  const toponym = Names.getCulture(cells.culture[cell]);
  const name = `${toponym} ${monster}`;
  const legend = `${ra(TALE_TELLERS)} speak of a ${ra(MONSTER_ADJECTIVES)} ${monster} who inhabits ${toponym} hills and ${ra(
    MONSTER_HABITS
  )}.`;
  notes.push({ id, name, legend });
}
