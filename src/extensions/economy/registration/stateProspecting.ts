import { simEvents } from "@/simulation/events";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { getWorldContext } from "../economyContext";
import { MineOperations } from "../generators/mineOperations";

/**
 * The Economy extension owns the hidden deposit list. It exposes discoveries to
 * the host only as survey events, so Frontier can prefer the resulting route
 * without learning every undiscovered deposit on the map.
 */
export function runStateProspecting(api: SimulationExtensionAPI, random: () => number): number {
  const world = getWorldContext();
  const { states } = world.pack;
  const frontierMode = world.options.initialSettlementPattern === "frontier";
  const frontier = api.simulationContext.frontier;
  const statesById = new Map((states ?? []).filter(state => state?.i).map(state => [state.i, state]));
  let discoveries = 0;
  for (const state of states ?? []) {
    if (!state?.i || state.removed) continue;
    // In Frontier mode, surveying is an expedition's reconnaissance phase,
    // not an independent annual map reveal. One unresolved mineral objective
    // or one active colony absorbs the State's expeditionary capacity until it
    // is incorporated or abandoned.
    if (frontierMode && !canStateStartFrontierSurvey(frontier, state.i)) continue;
    const rulerId = getStateRulerId(state);
    const geography = rulerId === undefined ? 0 : api.getEffectiveSkill(rulerId, "geography.physical");
    const engineering = rulerId === undefined ? 0 : api.getEffectiveSkill(rulerId, "engineering.mining");
    const rivalExpertise = Math.max(
      0,
      ...(state.neighbors ?? []).map(neighborId => {
        const neighbor = statesById.get(neighborId);
        const neighborRulerId = neighbor ? getStateRulerId(neighbor) : undefined;
        if (neighborRulerId === undefined) return 0;
        return (
          (api.getEffectiveSkill(neighborRulerId, "geography.physical") +
            api.getEffectiveSkill(neighborRulerId, "engineering.mining")) /
          2
        );
      })
    );
    const result = MineOperations.prospectForState({
      stateId: state.i,
      geography,
      engineering,
      surveyAdvantage: (geography + engineering) / 2 - rivalExpertise,
      random
    });
    if (!result.discovered || result.cellId === undefined || result.commodity === undefined) continue;
    discoveries++;
    // A find in the State's own land needs no expedition or claim (docs/plan/iron-supply.md §4 option A).
    if (frontierMode && !world.pack.cells.state?.[result.cellId]) {
      simEvents.dispatchEvent(
        new CustomEvent("fmg:frontier-resource-discovered", {
          detail: {
            stateId: state.i,
            cellId: result.cellId,
            commodity: result.commodity,
            discoveredYear: api.simulationContext.currentYear
          }
        })
      );
    }
  }
  return discoveries;
}

function canStateStartFrontierSurvey(
  frontier: SimulationExtensionAPI["simulationContext"]["frontier"],
  stateId: number
): boolean {
  const hasActiveProject = Object.values(frontier.projects).some(project => project.stateId === stateId);
  if (hasActiveProject) return false;
  return !Object.values(frontier.resourceClaimsByCell).some(
    claim => claim.stateId === stateId && claim.status !== "secured"
  );
}

function getStateRulerId(state: unknown): number | undefined {
  if (!state || typeof state !== "object") return undefined;
  const rulerId = (state as Record<string, unknown>).rulerId;
  return typeof rulerId === "number" && Number.isInteger(rulerId) && rulerId > 0 ? rulerId : undefined;
}
