import { quadtree } from "d3-quadtree";
import { simulationContext } from "@/context/simulationContext";
import { type WorldContext, worldContext } from "@/context/worldContext";
import { bindSimulationBurg } from "@/runtime/simulationBurgState";
import { updateBurgWaterAccess } from "@/services/burgWaterAccess";
import { findCell } from "@/services/worldCellLookup";
import { simulationView } from "@/simulation/viewPort";
import type { Burg, Route } from "@/types/models";
import { rn } from "@/utils";
import type { Emblem } from "../emblem/generator";
import { Names } from "../names-generator";
import { Routes } from "../routes-generator";
import { defineEmblem } from "./burgEmblem";
import { computeStrategicContext, defineFeatures } from "./burgFeatures";
import { defineGroup } from "./burgGroups";
import { applyDemographics, definePopulation } from "./burgPopulation";
import type { PlacementWork } from "./placementWork";
import { developPort } from "./portPromotion";
import { pickTownCells } from "./townCells";

export interface AddBurgOptions {
  routeStateId?: number;
  allowExternalRouteFallback?: boolean;
  developPort?: boolean;
  /**
   * False when the burg's cell is already on the route network: the road search would only lay a duplicate
   * leg to the next cell of the road it stands on (a mining town on its mine's supply trail). Default true.
   */
  connectRoute?: boolean;
}

export function addBurg(
  work: PlacementWork,
  [x, y]: [number, number],
  addOptions: AddBurgOptions = {}
): { burgId: number; newRoute?: Route } {
  const { pack, options } = work.worldContext;
  const { cells } = pack;

  const burgId = pack.burgs.length;
  const cellId = findCell(x, y);
  const culture = cells.culture[cellId as number];
  const name = Names.getCulture(culture);
  const state = cells.state[cellId as number];
  const feature = cells.f[cellId as number];

  const burg: Burg = {
    cell: cellId as number,
    x,
    y,
    i: burgId,
    state,
    culture,
    name,
    feature,
    capital: 0,
    port: 0,
    security: 50,
    sanitation: 50,
    medicalCare: 50,
    // Every post-generation Burg (frontier incorporation's overseas beachheads,
    // rural settlement promotion, interactive placement) is founded at whatever
    // year the live simulation clock currently reads.
    foundedSource: "observed",
    foundedYear: simulationContext.currentYear
  };
  definePopulation(work.worldContext, burg);
  defineEmblem(work.worldContext, burg);
  simulationView.burgAdded(burgId, burg.coa as Emblem, x, y);
  defineFeatures(work.worldContext, burg, computeStrategicContext(pack, options.year ?? 0));

  const populations = pack.burgs
    .filter(b => b.i && !b.removed)
    .map(b => b.population as number)
    .sort((a: number, b: number) => a - b); // ascending
  defineGroup(work.worldContext, burg, populations);
  applyDemographics(burg);

  pack.burgs.push(burg);
  // Interactive and simulation-created burgs arrive after the generation
  // pipeline has bound existing burgs, so project this one immediately.
  if (work.worldContext === worldContext) bindSimulationBurg(burg, burgId, simulationContext);
  cells.burg[cellId as number] = burgId;

  if (addOptions.developPort) developPort(work, burg);
  updateBurgWaterAccess(burg, pack);

  // A new Burg joins the existing network immediately. Frontier outposts and
  // rural settlements do not call this method, so they stay route-free.
  const connectRoute = addOptions.connectRoute !== false;
  const seaRoute =
    addOptions.routeStateId === undefined || !burg.port
      ? undefined
      : Routes.connectPort(cellId as number, addOptions.routeStateId);
  const stateRoute =
    !connectRoute || seaRoute || Routes.hasSeaRoute(cellId as number) || addOptions.routeStateId === undefined
      ? undefined
      : Routes.connectFrontier(cellId as number, addOptions.routeStateId);
  const newRoute =
    seaRoute ??
    stateRoute ??
    (connectRoute && (addOptions.routeStateId === undefined || addOptions.allowExternalRouteFallback)
      ? Routes.connect(cellId as number)
      : undefined);
  // A river-only port also charts its lane downstream, beside its land road.
  if (!seaRoute && burg.port && !pack.cells.haven[cellId as number]) Routes.connectRiverPort(cellId as number);

  return { burgId, newRoute };
}

export function removeBurg(world: WorldContext, burgId: number) {
  const { pack, notes } = world;
  const burg = pack.burgs[burgId];
  if (!burg)
    return simulationView.tip({ key: "messages.burgsGenerator.burgNotFound", values: { id: burgId } }, false, "error");

  pack.cells.burg[burg.cell] = 0;
  burg.removed = true;

  const noteId = notes.findIndex(note => note.id === `burg${burgId}`);
  if (noteId !== -1) notes.splice(noteId, 1);

  if (burg.coa) {
    delete burg.coa;
  }

  simulationView.burgRemoved(burg.i!);
}

/**
 * Regenerates non-locked, non-capital burgs within `cellIds` (e.g. one state or province):
 * removes them, places the same number of new burgs among the scope's free populated cells,
 * and rescales the new burgs' population so the scope's total urban population is preserved.
 * Capitals are left untouched — relocating them has much larger ripple effects (diplomacy,
 * state label anchor) than a plain town.
 */
export function regenerateInScope(
  work: PlacementWork,
  cellIds: Iterable<number>
): {
  addedBurgIds: number[];
  removedBurgIds: number[];
} {
  const { pack } = work.worldContext;
  const { cells } = pack;
  const scope = new Set(cellIds);

  const targetBurgs = pack.burgs.filter(b => b.i && !b.removed && !b.lock && !b.capital && scope.has(b.cell));
  if (!targetBurgs.length) return { addedBurgIds: [], removedBurgIds: [] };

  const oldUrbanTotal = targetBurgs.reduce((sum, b) => sum + (b.population ?? 0), 0);
  const removedBurgIds = targetBurgs.map(b => b.i as number);
  for (const burgId of removedBurgIds) removeBurg(work.worldContext, burgId);

  const candidateCells = Array.from(scope).filter(i => cells.s[i] > 0 && cells.culture[i] && !cells.burg[i]);
  const burgsQuadtree = quadtree<[number, number]>(
    pack.burgs.filter(b => b.i && !b.removed).map(b => [b.x, b.y] as [number, number])
  );
  const placedCells = pickTownCells(work.worldContext, candidateCells, removedBurgIds.length, burgsQuadtree);

  const addedBurgIds = placedCells.map(cell => addBurg(work, cells.p[cell]).burgId);

  const rawSum = addedBurgIds.reduce((sum, id) => sum + (pack.burgs[id].population ?? 0), 0);
  if (rawSum > 0) {
    const scale = oldUrbanTotal / rawSum;
    for (const id of addedBurgIds) pack.burgs[id].population = rn((pack.burgs[id].population ?? 0) * scale, 3);
  }

  return { addedBurgIds, removedBurgIds };
}
