/** Events that draw a crowd: circuses, jousts, fairs and dances. */

import { worldContext } from "@/context/worldContext";
import type { PackedGraph } from "@/types/PackedGraph";
import { ra } from "@/utils";
import { Routes } from "../routes-generator";
import type { MarkerHost } from "./markerHost";

const SOCIAL_EVENTS = [
  "gala",
  "dance",
  "performance",
  "ball",
  "soiree",
  "jamboree",
  "exhibition",
  "carnival",
  "festival",
  "jubilee",
  "celebration",
  "gathering",
  "fete"
];

const SOCIAL_GUESTS = [
  "great and the good",
  "nobility",
  "local elders",
  "foreign dignitaries",
  "spiritual leaders",
  "suspected revolutionaries"
];

export function listCircuses(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.culture[i] && cells.h[i] >= 20 && Routes.isConnected(i));
}

export function addCircus(id: string) {
  const adjectives = [
    "Fantastical",
    "Wondrous",
    "Incomprehensible",
    "Magical",
    "Extraordinary",
    "Unmissable",
    "World-famous",
    "Breathtaking"
  ];

  const adjective = ra(adjectives);
  const name = `Travelling ${adjective} Circus`;
  const legend = `Roll up, roll up, this ${adjective.toLowerCase()} circus is here for a limited time only.`;
  worldContext.notes.push({ id, name, legend });
}

export function listJousts(host: MarkerHost, { cells, burgs }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.burg[i] && burgs[cells.burg[i]].population! > 20);
}

export function addJoust(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells, burgs } = pack;
  const types = ["Joust", "Competition", "Melee", "Tournament", "Contest"];
  const virtues = ["cunning", "might", "speed", "the greats", "acumen", "brutality"];

  if (!cells.burg[cell]) return;
  const burgName = burgs[cells.burg[cell]].name;
  const type = ra(types);
  const virtue = ra(virtues);

  const name = `${burgName} ${type}`;
  const legend = `Warriors from around the land gather for a ${type.toLowerCase()} of ${virtue} in ${burgName}, with fame, fortune and favour on offer to the victor.`;
  notes.push({ id, name, legend });
}

export function listFairs(host: MarkerHost, { cells, burgs }: PackedGraph) {
  return cells.i.filter(
    i =>
      !host.occupied[i] &&
      cells.burg[i] &&
      burgs[cells.burg[i]].population! < 20 &&
      burgs[cells.burg[i]].population! > 5
  );
}

export function addFair(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells, burgs } = pack;
  if (!cells.burg[cell]) return;

  const burgName = burgs[cells.burg[cell]].name;
  const type = "Fair";

  const name = `${burgName} ${type}`;
  const legend = `A fair is being held in ${burgName}, with all manner of local and foreign goods and services on offer.`;
  notes.push({ id, name, legend });
}

export function listDances(host: MarkerHost, { cells, burgs }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.burg[i] && burgs[cells.burg[i]].population! > 15);
}

export function addDances(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells, burgs } = pack;
  const burgName = burgs[cells.burg[cell]].name;
  const socialType = ra(SOCIAL_EVENTS);

  const name = `${burgName} ${socialType}`;
  const legend = `A ${socialType} has been organised at ${burgName} as a chance to gather the ${ra(
    SOCIAL_GUESTS
  )} of the area together to be merry, make alliances and scheme around the crisis.`;
  notes.push({ id, name, legend });
}
