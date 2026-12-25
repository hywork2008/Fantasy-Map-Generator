import { simulationContext } from "@/context/simulationContext";
import { TECHNOLOGY_PATHS, type TechnologyPath } from "@/data/technologyPaths";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";

/** The live map's own course of technology, where its region has one (docs/plan/technology-path-japan.md §4.1). */
export function getTechnologyPath(year: number): TechnologyPath | undefined {
  const path = TECHNOLOGY_PATHS[getEconomyRegionProfile()];
  return path && year < path.until ? path : undefined;
}

/** Whether the map's region has its own course of technology, so that the period's own tables may run ahead of it. */
export function followsTechnologyPath(year = simulationContext.currentYear): boolean {
  return getTechnologyPath(year) !== undefined;
}
