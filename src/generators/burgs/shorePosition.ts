import type { WorldContext } from "@/context/worldContext";
import { reservationRadiusMeters, sitedShoreTown } from "@/services/harbourSiting";
import { drawnShorePortPosition, pinnedShorePortPosition } from "@/services/portShorePosition";
import { mapSetting } from "@/simulation/mapOptions";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Burg } from "@/types/models";
import { rn } from "@/utils";
import { mapUnitMeters } from "@/utils/mapUnitMeters";
import type { Point } from "../voronoi";
import type { PlacementWork } from "./placementWork";
import { provisionalPopulation } from "./settlementScore";

/**
 * Keep a newly founded harbour town this many map units inland of the voronoi
 * shore. The SVG coastline is a smoothed path inside the raw cell edge; a
 * 95% slide puts the icon in the drawn sea on small isles, while leaving the
 * town at the centre of a large river cell that only nicks the ocean stretches
 * the port/searoute to a distant coastal neighbour.
 */
const MIN_PORT_INLAND_GAP = 2;

function getSharedEdgeMidpoint(world: WorldContext, cell1: number, cell2: number): Point | null {
  const { cells, vertices } = world.pack;
  const commonVertices = cells.v[cell1].filter((vertex: number) => vertices.c[vertex].some((c: number) => c === cell2));
  if (commonVertices.length < 2) return null;
  const [x1, y1] = vertices.p[commonVertices[0]];
  const [x2, y2] = vertices.p[commonVertices[1]];
  if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) return null;
  return [(x1 + x2) / 2, (y1 + y2) / 2];
}

export function distanceFromCenterToHavenEdge(world: WorldContext, cellId: number): number {
  const { cells } = world.pack;
  const haven = cells.haven[cellId];
  if (!haven) return 0;
  const edge = getSharedEdgeMidpoint(world, cellId, haven);
  if (!edge) return 0;
  const [x, y] = cells.p[cellId];
  return Math.hypot(x - edge[0], y - edge[1]);
}

/** Sit a harbour on the coast the map draws, a fixed distance inland
 * (Options → Generation → Harbour placement). */
function drawnShorePosition(work: PlacementWork, cellId: number, haven: number, edge: Point): Point | null {
  const world = work.worldContext;
  const mode = world.options.portCoastPlacement;
  if (!mode) return null; // maps generated before the option keep the legacy slide
  const metersPerMapUnit = mapUnitMeters(world.distanceScale, mapSetting("distanceUnit", world));
  if (!(metersPerMapUnit > 0)) return null;
  if (mode === "pinned") return pinnedShorePortPosition(world.pack.cells.p[cellId] as Point, edge, metersPerMapUnit);
  // The module is a singleton: drop shapes from a previous map or feature set.
  if (work.shoreShapesFeatures !== world.pack.features) {
    work.shoreShapes.clear();
    work.shoreShapesFeatures = world.pack.features;
  }
  return drawnShorePortPosition(world, cellId, haven, edge, metersPerMapUnit, work.shoreShapes);
}

export function getCloseToEdgePoint(work: PlacementWork, cell1: number, cell2: number): [number, number] {
  const { cells } = work.worldContext.pack;
  const [x0, y0] = cells.p[cell1];
  const edge = getSharedEdgeMidpoint(work.worldContext, cell1, cell2);
  if (!edge) return [x0, y0];
  const drawn = drawnShorePosition(work, cell1, cell2, edge);
  if (drawn) return drawn;
  return [rn(x0 + 0.95 * (edge[0] - x0), 2), rn(y0 + 0.95 * (edge[1] - y0), 2)];
}

/**
 * Sit the town on land, just inland of the haven edge. Used for overseas
 * harbour foundations: cell-centre is wrong on a large river cell that only
 * nicks the ocean, and the legacy 95% slide is wrong on a tiny isle.
 */
export function getCoastalBurgPosition(work: PlacementWork, cellId: number, haven: number): Point {
  const { cells } = work.worldContext.pack;
  const [x0, y0] = cells.p[cellId];
  const edge = getSharedEdgeMidpoint(work.worldContext, cellId, haven);
  if (!edge) return [x0, y0];
  const drawn = drawnShorePosition(work, cellId, haven, edge);
  if (drawn) return drawn;
  const dx = edge[0] - x0;
  const dy = edge[1] - y0;
  const dist = Math.hypot(dx, dy);
  if (dist <= MIN_PORT_INLAND_GAP) return [x0, y0];
  const t = (dist - MIN_PORT_INLAND_GAP) / dist;
  return [rn(x0 + t * dx, 2), rn(y0 + t * dy, 2)];
}

/** Harbour model (H3): a sea or lake harbour town sited for its reserved radius (harbourSiting). */
export function sitedHarbourTown(work: PlacementWork, burg: Burg, haven: number): Point | null {
  const world = work.worldContext;
  const { pack } = world;
  const edge = getSharedEdgeMidpoint(work.worldContext, burg.cell, haven);
  const metersPerMapUnit = mapUnitMeters(world.distanceScale, mapSetting("distanceUnit", world));
  if (!edge || !(metersPerMapUnit > 0)) return null;
  const people = provisionalPopulation(work.worldContext, burg);
  const radius = reservationRadiusMeters(
    pack,
    burg,
    people,
    generationRequestStore.getState().initialPopulationSaturation
  );
  if (work.shoreShapesFeatures !== pack.features) {
    work.shoreShapes.clear();
    work.shoreShapesFeatures = pack.features;
  }
  const sited = sitedShoreTown(world, burg.cell, haven, edge, radius, metersPerMapUnit, work.shoreShapes);
  if (!sited) return null;
  burg.siteRadiusMeters = radius;
  burg.sitePopulation = people;
  return sited.point;
}
