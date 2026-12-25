/** Natural sights: volcanoes, springs, waterfalls, migrations, mirages and caves. */

import { worldContext } from "@/context/worldContext";
import { getBiomeCode, getBiomeKey } from "@/data/biomeCatalog";
import { getFriendlyHeight } from "@/services/heightFormat";
import type { PackedGraph } from "@/types/PackedGraph";
import { convertTemperature, gauss, getAdjective, P, ra, rw } from "@/utils";
import { Names } from "../names-generator";
import type { MarkerHost } from "./markerHost";

const MIGRATING_ANIMALS = [
  "Antelopes",
  "Apes",
  "Badgers",
  "Bears",
  "Beavers",
  "Bisons",
  "Boars",
  "Buffalo",
  "Cats",
  "Cranes",
  "Crocodiles",
  "Crows",
  "Deer",
  "Dogs",
  "Eagles",
  "Elk",
  "Foxes",
  "Goats",
  "Geese",
  "Hares",
  "Hawks",
  "Herons",
  "Horses",
  "Hyenas",
  "Ibises",
  "Jackals",
  "Jaguars",
  "Larks",
  "Leopards",
  "Lions",
  "Mantises",
  "Martens",
  "Mooses",
  "Mules",
  "Owls",
  "Panthers",
  "Rats",
  "Ravens",
  "Rooks",
  "Scorpions",
  "Sharks",
  "Sheep",
  "Snakes",
  "Spiders",
  "Tigers",
  "Wolves",
  "Wolverines",
  "Camels",
  "Falcons",
  "Hounds",
  "Oxen"
];

export function listVolcanoes(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] >= 70);
}

export function addVolcano(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const proper = Names.getCulture(cells.culture[cell]);
  const name = P(0.3) ? `Mount ${proper}` : P(0.7) ? `${proper} Volcano` : proper;
  const status = P(0.6) ? "Dormant" : P(0.4) ? "Active" : "Erupting";
  notes.push({
    id,
    name,
    legend: `${status} volcano. Height: ${getFriendlyHeight(cells.p[cell])}.`
  });
}

export function listHotSprings(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] > 50 && cells.culture[i]);
}

export function addHotSpring(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const proper = Names.getCulture(cells.culture[cell]);
  const temp = convertTemperature(gauss(35, 15, 20, 100));
  const name = P(0.3) ? `Hot Springs of ${proper}` : P(0.7) ? `${proper} Hot Springs` : proper;
  const legend = `A geothermal springs with naturally heated water that provide relaxation and medicinal benefits. Average temperature is ${temp}.`;

  notes.push({ id, name, legend });
}

export function listWaterSources(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] > 30 && cells.r[i]);
}

export function addWaterSource(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const type = rw({
    "Healing Spring": 5,
    "Purifying Well": 2,
    "Enchanted Reservoir": 1,
    "Creek of Luck": 1,
    "Fountain of Youth": 1,
    "Wisdom Spring": 1,
    "Spring of Life": 1,
    "Spring of Youth": 1,
    "Healing Stream": 1
  });

  const proper = Names.getCulture(cells.culture[cell]);
  const name = `${proper} ${type}`;
  const legend =
    "This legendary water source is whispered about in ancient tales and believed to possess mystical properties. The spring emanates crystal-clear water, shimmering with an otherworldly iridescence that sparkles even in the dimmest light.";

  notes.push({ id, name, legend });
}

export function listWaterfalls(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(
    i => cells.r[i] && !host.occupied[i] && cells.h[i] >= 50 && cells.c[i].some(c => cells.h[c] < 40 && cells.r[c])
  );
}

export function addWaterfall(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const descriptions = [
    "A gorgeous waterfall flows here.",
    "The rapids of an exceptionally beautiful waterfall.",
    "An impressive waterfall has cut through the land.",
    "The cascades of a stunning waterfall.",
    "A river drops down from a great height forming a wondrous waterfall.",
    "A breathtaking waterfall cuts through the landscape."
  ];

  const proper = cells.burg[cell] ? pack.burgs[cells.burg[cell]].name! : Names.getCulture(cells.culture[cell]);
  notes.push({
    id,
    name: `${getAdjective(proper)} Waterfall`,
    legend: `${ra(descriptions)}`
  });
}

export function listMigrations(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] >= 20 && cells.pop[i] <= 2);
}

export function addMigration(id: string) {
  const animalChoice = ra(MIGRATING_ANIMALS);

  const name = `${animalChoice} migration`;
  const legend = `A huge group of ${animalChoice.toLowerCase()} are migrating, whether part of their annual routine, or something more extraordinary.`;
  worldContext.notes.push({ id, name, legend });
}

export function listMirage(host: MarkerHost, { cells }: PackedGraph) {
  const { biomesData } = host.worldContext;
  const hotDesert = getBiomeCode(biomesData, "hotDesert");
  return cells.i.filter(i => !host.occupied[i] && cells.biomeCode[i] === hotDesert);
}

export function addMirage(id: string) {
  const adjectives = ["Entrancing", "Diaphanous", "Illusory", "Distant", "Peculiar"];

  const mirageAdjective = ra(adjectives);
  const name = `${mirageAdjective} mirage`;
  const legend = `This ${mirageAdjective.toLowerCase()} mirage has been luring travellers out of their way for eons.`;
  worldContext.notes.push({ id, name, legend });
}

export function listCaves(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] >= 50 && cells.pop[i]);
}

export function addCave(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const formations = {
    Cave: 10,
    Cavern: 8,
    Chasm: 6,
    Ravine: 6,
    Fracture: 5,
    Grotto: 4,
    Pit: 4,
    Sinkhole: 2,
    Hole: 2
  };
  const status = {
    "a good spot to hid treasure": 5,
    "the home of strange monsters": 5,
    "totally empty": 4,
    "endlessly deep and unexplored": 4,
    "completely flooded": 2,
    "slowly filling with lava": 1
  };

  let formation = rw(formations);
  const toponym = Names.getCulture(cells.culture[cell]);
  if (getBiomeKey(host.worldContext.biomesData, cells.biomeCode[cell]) === "glacier") {
    formation = `Glacial ${formation}`;
  }
  const name = `${toponym} ${formation}`;
  const legend = `The ${name}. Locals claim that it is ${rw(status)}.`;
  notes.push({ id, name, legend });
}
