/** Sacred mountains, forests, pineries and palm groves. */

import { getBiomeCode, getBiomeKey } from "@/data/biomeCatalog";
import { getFriendlyHeight } from "@/services/heightFormat";
import type { PackedGraph } from "@/types/PackedGraph";
import { Names } from "../names-generator";
import { Routes } from "../routes-generator";
import type { MarkerHost } from "./markerHost";

// Sacred mountains spawn on lonely mountains
export function listSacredMountains(host: MarkerHost, { cells }: PackedGraph) {
  return cells.i.filter(
    i =>
      !host.occupied[i] &&
      cells.h[i] >= 70 &&
      cells.c[i].some(c => cells.culture[c]) &&
      cells.c[i].every(c => cells.h[c] < 60)
  );
}

export function addSacredMountain(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells, religions } = pack;

  const culture = cells.c[cell].map(c => cells.culture[c]).find(c => c)!;
  const religion = cells.religion[cell];
  const name = `${Names.getCulture(culture)} Mountain`;
  const height = getFriendlyHeight(cells.p[cell]);
  const legend = `A sacred mountain of ${religions[religion].name}. Height: ${height}.`;
  notes.push({ id, name, legend });
}

// Sacred forests spawn on temperate deciduous / temperate rain forests
export function listSacredForests(host: MarkerHost, { cells }: PackedGraph) {
  const { biomesData } = host.worldContext;
  return cells.i.filter(i => {
    if (host.occupied[i] || !cells.culture[i] || !cells.religion[i]) return false;
    const key = getBiomeKey(biomesData, cells.biomeCode[i]);
    return key === "temperateDeciduousForest" || key === "temperateRainforest";
  });
}

export function addSacredForest(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells, religions } = pack;

  const culture = cells.culture[cell];
  const religion = cells.religion[cell];
  const name = `${Names.getCulture(culture)} Forest`;
  const legend = `A forest sacred to local ${religions[religion].name}.`;
  notes.push({ id, name, legend });
}

// Sacred pineries spawn on boreal forests
export function listSacredPineries(host: MarkerHost, { cells }: PackedGraph) {
  const { biomesData } = host.worldContext;
  const taiga = getBiomeCode(biomesData, "taiga");
  return cells.i.filter(
    i => !host.occupied[i] && cells.culture[i] && cells.religion[i] && cells.biomeCode[i] === taiga
  );
}

export function addSacredPinery(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells, religions } = pack;

  const culture = cells.culture[cell];
  const religion = cells.religion[cell];
  const name = `${Names.getCulture(culture)} Pinery`;
  const legend = `A pinery sacred to local ${religions[religion].name}.`;
  notes.push({ id, name, legend });
}

// Sacred palm groves spawn on oasises
export function listSacredPalmGroves(host: MarkerHost, { cells }: PackedGraph) {
  const { biomesData } = host.worldContext;
  const hotDesert = getBiomeCode(biomesData, "hotDesert");
  return cells.i.filter(
    i =>
      !host.occupied[i] &&
      cells.culture[i] &&
      cells.religion[i] &&
      cells.biomeCode[i] === hotDesert &&
      cells.pop[i] > 1 &&
      Routes.isConnected(i)
  );
}

export function addSacredPalmGrove(host: MarkerHost, id: string, cell: number) {
  const { pack, notes } = host.worldContext;
  const { cells, religions } = pack;

  const culture = cells.culture[cell];
  const religion = cells.religion[cell];
  const name = `${Names.getCulture(culture)} Palm Grove`;
  const legend = `A palm grove sacred to local ${religions[religion].name}.`;
  notes.push({ id, name, legend });
}
