import { COARSE_STREET_CELL_METERS, COARSE_STREET_WIDTH_METERS } from "@/city-editor/generators/organicBlocks";
import type { Face } from "@/city-editor/types/document";
import { groundFall } from "./ground";
import type { PerimeterPlanContext } from "./types";

/** What CE's own street-block generators take of a plan's context. */
export const ceParameters = (context: PerimeterPlanContext) => ({
  coverage: 0.9,
  occupancy: 1,
  lotArea: 80,
  laneWidth: context.laneWidthMeters,
  orientation: 0
});
export const ceContext = (context: PerimeterPlanContext) => ({
  hub: context.hub,
  extentMeters: context.extentMeters,
  walls: context.walls,
  // Skeleton blocks are far coarser than a CE mesh cell, so CE's coarse-mesh street blocks apply.
  streetCellMeters: COARSE_STREET_CELL_METERS,
  streetWidthMeters: COARSE_STREET_WIDTH_METERS,
  noSliverCuts: true,
  ...(context.blockScale ? { blockScale: context.blockScale } : {}),
  ...(context.compactV2 ? { compactV2: context.compactV2 } : {}),
  ...(context.subdivided ? { subdivided: context.subdivided } : {}),
  ...(context.ground ? { fall: groundFall(context.ground) } : {})
});

export const districtFace = (id: string): Face => ({
  id,
  boundary: [],
  properties: { elevation: 1, water: "land", ward: "craftsmen", buildable: true, locked: false }
});
