import { quadtree } from "d3-quadtree";
import type { AppServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { activeLabOptions } from "@/debug/riverPortLab/labOptions";
import { mapSetting } from "@/simulation/mapOptions";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Burg } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import { ERROR } from "@/utils/debug";
import { isCapitalOnlyPolityRealm } from "@/utils/initialPolityScope";
import { allowsTowns } from "../earthRegionPeople";
import { seedGiantHighlandOikoumene } from "../giantHighlandOikoumene";
import type { InitialBurgs } from "./initialBurgs";
import { generateCapitals } from "./initialCapitals";
import { generateTowns } from "./initialTowns";
import { ensureGiantSourceCapital, ensureLichCapitals } from "./mandatoryCapitals";

/**
 * Founds the towns of a new map into `pack.burgs`. Returns the list only when no cell can hold a town and it
 * stays empty.
 */
export function foundInitialBurgs(
  world: WorldContext,
  viewContext: Readonly<ViewContext>,
  appServices: AppServices,
  pack: PackedGraph
): Burg[] | undefined {
  const { cells } = pack;

  const burgs: Burg[] = [0 as unknown as Burg]; // burgs[0] is a sentinel 0, array is 1-indexed
  cells.burg = new Uint16Array(cells.i.length);
  const giantHighlandOikoumene = seedGiantHighlandOikoumene(
    world,
    mapSetting("culturesSet", world),
    generationRequestStore.getState().initialPopulationSaturation / 100
  );

  // The Settlement Foundation owns non-standard Burg candidates. Standard
  // maps remain the legacy adapter, including their all-suitable-cell pool.
  const preservesLegacyCandidates = world.options.initialSettlementPattern === "standard";
  const plannedNodes = preservesLegacyCandidates ? [] : (pack.settlementFoundation?.nodes ?? []);
  const plannedNodeByCell = new Map(plannedNodes.map(node => [node.cell, node]));
  const populatedCells = cells.i.filter(
    i =>
      cells.culture[i] &&
      allowsTowns(world, i) &&
      (plannedNodeByCell.has(i) || cells.pop[i] > 0 || (preservesLegacyCandidates && cells.s[i] > 0))
  );
  if (!populatedCells.length) {
    ERROR && console.error("There is no populated cells with culture assigned. Cannot generate states");
    pack.burgs = burgs;
    return burgs;
  }

  const dwarfHoldEntranceCells = new Set(
    (pack.subterraneanDomains ?? []).filter(domain => domain.kind === "dwarfHold").flatMap(domain => domain.entrances)
  );
  const found: InitialBurgs = {
    world,
    viewContext,
    appServices,
    pack,
    burgs,
    quadtree: quadtree(),
    populatedCells,
    plannedNodes,
    preservesLegacyCandidates,
    dwarfHoldEntranceCells
  };

  generateCapitals(found);
  ensureGiantSourceCapital(found, giantHighlandOikoumene);
  ensureLichCapitals(found);
  const capitalOnly = isCapitalOnlyPolityRealm(world.options.initialPolityRealmSize) && !preservesLegacyCandidates;
  // River-Port Lab sites are placed even in a capital-only realm; ordinary towns are not.
  if (!capitalOnly || activeLabOptions()) generateTowns(found, capitalOnly);

  for (const burg of found.burgs) {
    if (!burg.i) continue;
    // Civic-condition simulation has not started yet; every new settlement begins neutral.
    burg.security = 50;
    burg.sanitation = 50;
    burg.waterSecurity = 50;
    // The live simulation clock does not exist yet at this point in generation
    // (initSimulationClock() runs after core generation); the world's declared
    // starting year is the correct "founded" date for every initial Burg.
    burg.foundedYear = world.options.year ?? 0;
    burg.foundedSource = "initial";
  }

  pack.burgs = found.burgs;
  return undefined;
}
