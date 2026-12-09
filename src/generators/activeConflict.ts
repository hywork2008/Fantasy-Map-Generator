import { type StrategicGoal, simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import type { ConflictAutonomy } from "@/types/WorldState";
import { normalizeConflictAutonomy } from "@/utils/conflictAutonomy";

type ConflictAuthorization = { origin?: unknown };
type ConflictAuthorizationsByState = Record<string, Record<string, ConflictAuthorization>>;

function conflictAutonomy(): ConflictAutonomy {
  return normalizeConflictAutonomy(worldContext.options.conflictAutonomy);
}

/** Calibration peace: no state is at war, whatever its saved diplomacy says. */
export function isPeaceMode(): boolean {
  return conflictAutonomy() === "peace";
}

function hasPlayerAuthorization(stateId: number): boolean {
  const nobility = simulationContext.extensions.nobility;
  if (typeof nobility !== "object" || nobility === null || Array.isArray(nobility)) return false;

  const authorizations = (nobility as Record<string, unknown>).conflictAuthorizationsByState;
  if (typeof authorizations !== "object" || authorizations === null || Array.isArray(authorizations)) return false;

  const byState = authorizations as ConflictAuthorizationsByState;
  if (Object.values(byState[String(stateId)] ?? {}).some(authorization => authorization?.origin === "player")) {
    return true;
  }

  return Object.values(byState).some(againstState => againstState[String(stateId)]?.origin === "player");
}

/**
 * A committed goal (tension 100) whose attacker has troops on it: a living regiment tagged to the
 * target (arrived, besieging or fighting there) or marching to the target town. A ruler who has
 * committed but sent no one is not yet at war (docs/plan/war-status-review.md §13).
 */
function isGoalUnderWay(attackerId: number, goal: StrategicGoal): boolean {
  if (goal.tension < 100) return false;
  const targetCell = worldContext.pack?.burgs?.[goal.targetBurg]?.cell;
  const regiments = worldContext.pack?.states?.[attackerId]?.military ?? [];
  return regiments.some(
    regiment =>
      regiment.a > 0 &&
      (regiment.goalTargetBurg === goal.targetBurg ||
        (targetCell !== undefined && regiment.destinationCell === targetCell))
  );
}

function hasCommittedStrategicGoal(stateId: number): boolean {
  if ((simulationContext.strategicGoals[stateId] ?? []).some(goal => isGoalUnderWay(stateId, goal))) return true;

  return Object.entries(simulationContext.strategicGoals).some(([attackerId, goals]) =>
    goals.some(goal => goal.targetState === stateId && isGoalUnderWay(Number(attackerId), goal))
  );
}

/**
 * Whether a state is participating in a conflict that is actually progressing.
 *
 * Player-directed maps require a persisted player authorization. Autonomous maps require a
 * committed strategic goal with troops on it (`isGoalUnderWay`); a historical `diplomacy: "Enemy"`
 * relation alone is never enough.
 */
export function isStateInActiveConflict(stateId: number): boolean {
  if (!Number.isInteger(stateId) || stateId <= 0 || isPeaceMode()) return false;
  return conflictAutonomy() === "playerDirected" ? hasPlayerAuthorization(stateId) : hasCommittedStrategicGoal(stateId);
}
