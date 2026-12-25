import { worldContext } from "@/context/worldContext";
import type { TechnologySignals } from "../../technologyTypes";
import { isTechnologyAtLeast } from "../stageQueries";
import { IRON_TOOLS_TECHNOLOGY_ID } from "../traditionStartStages";

/** The bordering states of each state that use iron tools (TechnologySignals.ironToolsNeighbours). */
export function countIronToolsNeighbours(map: Map<number, TechnologySignals>): void {
  const states = worldContext.pack?.states ?? [];
  for (const [stateId, signals] of map) {
    const state = states[stateId];
    for (const neighbour of state?.neighbors ?? []) {
      const other = states[neighbour];
      if (!other?.i || other.removed) continue;
      if (isTechnologyAtLeast(IRON_TOOLS_TECHNOLOGY_ID, other.i, "adopted")) signals.ironToolsNeighbours += 1;
    }
  }
}
