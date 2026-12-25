/** Places of towns, roads and rivers: mines, bridges, lighthouses, libraries and jetties. */

import { mean } from "d3";
import type { PackedGraph } from "@/types/PackedGraph";
import { getAdjective, P, ra, rn, rw } from "@/utils";
import { Names } from "../names-generator";
import { Routes } from "../routes-generator";
import type { MarkerHost } from "./markerHost";

export function listMines(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.h[i] > 47 && cells.burg[i]);
}

export function addMine(host: MarkerHost, id: string, cell: number) {
  const { pack, populationRate, urbanization, notes } = host.worldContext;
  const { cells } = pack;

  const resources = {
    salt: 5,
    gold: 2,
    silver: 4,
    copper: 2,
    iron: 3,
    lead: 1,
    tin: 1
  };
  const resource = rw(resources);
  const burg = pack.burgs[cells.burg[cell]];
  const name = `${burg.name} — ${resource} mining town`;
  const population = rn(burg.population! * populationRate * urbanization);
  const legend = `${burg.name} is a mining town of ${population} people just nearby the ${resource} mine. This is a narrative marker only; it is not linked to Economy goods, deposits, or production. If the Economy extension is enabled, see its Mineral Deposits map layer for real, production-driving mines.`;
  notes.push({ id, name, legend });
}

export function listBridges(host: MarkerHost, { cells, burgs }: PackedGraph) {
  const meanFlux = mean(cells.fl.filter(fl => fl)) as number;
  return cells.i.filter(
    i =>
      !host.occupied[i] &&
      cells.burg[i] &&
      cells.t[i] !== 1 &&
      burgs[cells.burg[i]].population! > 20 &&
      cells.r[i] &&
      cells.fl[i] > meanFlux
  );
}

export function addBridge(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const burg = pack.burgs[cells.burg[cell]];
  const river = pack.rivers.find(r => r.i === pack.cells.r[cell]);
  const riverName = river ? `${river.name} ${river.type}` : "river";
  const name = river && P(0.2) ? `${river.name} Bridge` : `${burg.name} Bridge`;
  const weightedAdjectives = {
    stone: 10,
    wooden: 1,
    lengthy: 2,
    formidable: 2,
    rickety: 1,
    beaten: 1,
    weathered: 1
  };
  const barriers = [
    "its collapse during the flood",
    "being rumoured to attract trolls",
    "the drying up of local trade",
    "banditry infested the area",
    "the old waypoints crumbled"
  ];
  const legend = P(0.7)
    ? `A ${rw(weightedAdjectives)} bridge spans over the ${riverName} near ${burg.name}.`
    : `An old crossing of the ${riverName}, rarely used since ${ra(barriers)}.`;

  notes.push({ id, name, legend });
}

export function listLighthouses(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(
    i => !host.occupied[i] && cells.harbor[i] > 6 && cells.c[i].some(c => cells.h[c] < 20 && Routes.isConnected(c))
  );
}

export function addLighthouse(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const proper = cells.burg[cell] ? pack.burgs[cells.burg[cell]].name! : Names.getCulture(cells.culture[cell]);
  notes.push({
    id,
    name: `${getAdjective(proper)} Lighthouse`,
    legend: `A lighthouse to serve as a beacon for ships in the open sea.`
  });
}

export function listLibraries(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.culture[i] && cells.burg[i] && cells.pop[i] > 10);
}

export function addLibrary(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells } = pack;

  const type = rw({ Library: 3, Archive: 1, Collection: 1 });
  const name = `${Names.getCulture(cells.culture[cell])} ${type}`;
  const legend = "A vast collection of knowledge, including many rare and ancient tomes.";

  notes.push({ id, name, legend });
}

export function listCanoes(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(i => !host.occupied[i] && cells.r[i]);
}

export function addCanoe(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const river = pack.rivers.find(r => r.i === pack.cells.r[cell]);

  const name = `Minor Jetty`;
  const riverName = river ? `${river.name} ${river.type}` : "river";
  const legend = `A small location along the ${riverName} to launch boats from sits here, along with a weary looking owner, willing to sell passage along the river.`;
  notes.push({ id, name, legend });
}
