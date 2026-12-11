import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import type { ConflictAutonomy } from "@/types/WorldState";
import { normalizeConflictAutonomy } from "@/utils/conflictAutonomy";

type ConflictAuthorization = { origin?: unknown; noticeRemainingDays?: unknown };
type ConflictAuthorizationsByState = Record<string, Record<string, ConflictAuthorization>>;

const ACTIVE_CONFLICT_ORIGINS = new Set([
  "player",
  "marshal_usurpation",
  "lord_declared",
  "lord_unauthorized",
  "lord_defense"
]);

function isAuthorizationActive(authorization: ConflictAuthorization | undefined): boolean {
  if (
    !authorization ||
    typeof authorization.origin !== "string" ||
    !ACTIVE_CONFLICT_ORIGINS.has(authorization.origin)
  ) {
    return false;
  }
  if (typeof authorization.noticeRemainingDays === "number" && authorization.noticeRemainingDays > 0) {
    return false;
  }
  return true;
}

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
  if (Object.values(byState[String(stateId)] ?? {}).some(authorization => isAuthorizationActive(authorization))) {
    return true;
  }

  return Object.values(byState).some(againstState => isAuthorizationActive(againstState[String(stateId)]));
}

function hasCommittedStrategicGoal(stateId: number): boolean {
  if ((simulationContext.strategicGoals[stateId] ?? []).some(goal => goal.tension >= 100)) return true;

  return Object.values(simulationContext.strategicGoals).some(goals =>
    goals.some(goal => goal.tension >= 100 && goal.targetState === stateId)
  );
}

/**
 * Whether a state is participating in a conflict that is actually progressing.
 *
 * Player-directed maps require a persisted player authorization. Autonomous maps require a
 * committed strategic goal; a historical `diplomacy: "Enemy"` relation alone is never enough.
 */
export function isStateInActiveConflict(stateId: number): boolean {
  if (!Number.isInteger(stateId) || stateId <= 0 || isPeaceMode()) return false;
  return conflictAutonomy() === "playerDirected" ? hasPlayerAuthorization(stateId) : hasCommittedStrategicGoal(stateId);
}
