import {
  historyModeForcesAutonomousConflict,
  isPeaceMode,
  type StrategicGoal,
  simulationContext
} from "@/extensions/hostCore";
import type { ChronicleEvent, ConflictAutonomy } from "@/extensions/hostTypes";
import { normalizeConflictAutonomy } from "@/extensions/hostUtils";
import {
  getConflictAuthorizations,
  getWorldContext,
  hasNobilityContext,
  setConflictAuthorizations
} from "./nobilityContext";
import type { ConflictAuthorization } from "./types";

export interface PlayerConflictIntent {
  attackerStateId: number;
  defenderStateId: number;
}

export type StartPlayerConflictResult =
  | { started: true }
  | { started: false; reason: "invalid-state" | "same-state" | "peace" };

export interface SuspendedConflictSummary {
  goalCount: number;
  statePairs: string[];
}

/** Returns the saved map policy, preserving autonomous behavior for pre-policy maps. */
export function getConflictAutonomy(): ConflictAutonomy {
  return normalizeConflictAutonomy(getWorldContext().options.conflictAutonomy);
}

/**
 * Whether Nobility may create or advance AI-originated interstate conflict this tick.
 *
 * A history-mode run (docs/plan/advance-time-history-mode.md §5.4) answers yes regardless of the
 * map's saved policy: the run exists to produce a record of wars, and a player-directed map would
 * otherwise sit out the entire advance. The saved `conflictAutonomy` option is never rewritten —
 * this override lapses the moment the run's bracket closes.
 */
export function mayAdvanceAutonomousConflict(): boolean {
  if (isPeaceMode()) return false;
  return historyModeForcesAutonomousConflict() || getConflictAutonomy() === "autonomous";
}

/** True when this state pair may fight under the map's current conflict-autonomy policy. */
export function mayAdvanceConflict(attackerStateId: number, defenderStateId: number): boolean {
  if (!hasNobilityContext()) return true;
  if (isPeaceMode()) return false;
  return mayAdvanceAutonomousConflict() || isPlayerConflictAuthorized(attackerStateId, defenderStateId);
}

/** Avoids running the political-AI branch in player-directed mode until the player starts a conflict. */
export function mayAdvanceAnyConflict(): boolean {
  if (mayAdvanceAutonomousConflict()) return true;
  if (isPeaceMode()) return false;
  return getWorldContext().pack.states.some(state => Object.keys(getConflictAuthorizations(state)).length > 0);
}

/**
 * Loop-reduction Phase 1b (docs/plan/advance-time-loop-reduction.md): true when a multi-day
 * fast-forward should skip turn-by-turn conflict resolution (march orders, siege/skirmish
 * resolution, regiment movement) entirely for the days it spans.
 *
 * Only applies under player-directed conflict policy — the player is understood to resolve
 * warfare interactively one day at a time, so a deliberate multi-day advance (Advance
 * Week/Month/Year) means "I am not fighting a war right now." Autonomous-policy maps are never
 * suppressed: the political AI needs continuous daily resolution regardless of how many days a
 * single top-level advance spans, or its wars would silently stall during any fast-forward.
 */
export function shouldSuppressConflictAdvance(isBulkAdvance: boolean): boolean {
  return isBulkAdvance && !mayAdvanceAutonomousConflict();
}

const ACTIVE_CONFLICT_ORIGINS = new Set([
  "player",
  "marshal_usurpation",
  "lord_declared",
  "lord_unauthorized",
  "lord_defense"
]);

function isAuthorizationActive(authorization: ConflictAuthorization | undefined): boolean {
  if (!authorization || !ACTIVE_CONFLICT_ORIGINS.has(authorization.origin)) return false;
  return (authorization.noticeRemainingDays ?? 0) <= 0;
}

export function isPlayerConflictAuthorized(attackerStateId: number, defenderStateId: number): boolean {
  const attacker = getWorldContext().pack.states[attackerStateId];
  return attacker ? isAuthorizationActive(getConflictAuthorizations(attacker)[defenderStateId]) : false;
}

/** Decrements noticeRemainingDays on all pending formal declarations; returns true if any changed. */
export function advanceConflictNoticeDays(deltaDays: number): boolean {
  if (!hasNobilityContext() || !(deltaDays > 0)) return false;
  let changed = false;
  for (const state of getWorldContext().pack.states) {
    if (!state?.i || state.removed) continue;
    const current = getConflictAuthorizations(state);
    let stateChanged = false;
    const next: Record<number, ConflictAuthorization> = {};
    for (const [targetKey, auth] of Object.entries(current)) {
      const targetId = Number(targetKey);
      if (auth.noticeRemainingDays !== undefined && auth.noticeRemainingDays > 0) {
        const remaining = Math.max(0, Math.floor(auth.noticeRemainingDays - deltaDays));
        next[targetId] = { ...auth, noticeRemainingDays: remaining };
        stateChanged = true;
      } else {
        next[targetId] = auth;
      }
    }
    if (stateChanged) {
      setConflictAuthorizations(state, next);
      changed = true;
    }
  }
  return changed;
}

/**
 * Records a user-authorized conflict in both states, then ensures its diplomacy is hostile.
 * The record is part of `State`, so the existing map serializer persists it without a new save slot.
 */
export function startPlayerConflict({
  attackerStateId,
  defenderStateId
}: PlayerConflictIntent): StartPlayerConflictResult {
  if (attackerStateId === defenderStateId) return { started: false, reason: "same-state" };
  if (isPeaceMode()) return { started: false, reason: "peace" };

  const { pack } = getWorldContext();
  const attacker = pack.states[attackerStateId];
  const defender = pack.states[defenderStateId];
  if (!attacker || !defender || attacker.removed || defender.removed || !attacker.i || !defender.i) {
    return { started: false, reason: "invalid-state" };
  }

  const authorization: ConflictAuthorization = {
    origin: "player",
    startedAt: {
      year: simulationContext.currentYear,
      month: simulationContext.currentMonth,
      day: simulationContext.currentDay
    }
  };
  setConflictAuthorizations(attacker, { ...getConflictAuthorizations(attacker), [defenderStateId]: authorization });
  setConflictAuthorizations(defender, { ...getConflictAuthorizations(defender), [attackerStateId]: authorization });
  if (attacker.diplomacy) attacker.diplomacy[defenderStateId] = "Enemy";
  if (defender.diplomacy) defender.diplomacy[attackerStateId] = "Enemy";
  return { started: true };
}

/** Ends a player-approved conflict and removes only its associated pending strategic goals. */
export function endPlayerConflict({ attackerStateId, defenderStateId }: PlayerConflictIntent): void {
  const { pack } = getWorldContext();
  const attacker = pack.states[attackerStateId];
  const defender = pack.states[defenderStateId];
  if (attacker) {
    const authorizations = { ...getConflictAuthorizations(attacker) };
    delete authorizations[defenderStateId];
    setConflictAuthorizations(attacker, authorizations);
  }
  if (defender) {
    const authorizations = { ...getConflictAuthorizations(defender) };
    delete authorizations[attackerStateId];
    setConflictAuthorizations(defender, authorizations);
  }

  discardStrategicGoals(
    (stateId, goal) =>
      (stateId === attackerStateId && goal.targetState === defenderStateId) ||
      (stateId === defenderStateId && goal.targetState === attackerStateId)
  );
}

/** Removes selected goals and the automatic march orders aimed at their target burgs. */
function discardStrategicGoals(shouldDiscard: (stateId: number, goal: StrategicGoal) => boolean): void {
  const { pack } = getWorldContext();
  const goalTargetCellsByState = new Map<number, Set<number>>();
  const goalTargetBurgsByState = new Map<number, Set<number>>();

  for (const [stateId, goals] of Object.entries(simulationContext.strategicGoals)) {
    const numericStateId = Number(stateId);
    const targetCells = new Set<number>();
    const targetBurgs = new Set<number>();
    for (const goal of goals) {
      if (!shouldDiscard(numericStateId, goal)) continue;
      targetBurgs.add(goal.targetBurg);
      const targetCell = pack.burgs[goal.targetBurg]?.cell;
      if (targetCell !== undefined) targetCells.add(targetCell);
    }
    if (targetCells.size > 0) goalTargetCellsByState.set(numericStateId, targetCells);
    if (targetBurgs.size > 0) goalTargetBurgsByState.set(numericStateId, targetBurgs);
  }

  for (const state of pack.states) {
    if (!state.i || state.removed) continue;
    const targetCells = goalTargetCellsByState.get(state.i);
    const targetBurgs = goalTargetBurgsByState.get(state.i);
    if (!targetCells && !targetBurgs) continue;

    for (const regiment of state.military ?? []) {
      const targetsPlannedSiege =
        (regiment.goalTargetBurg !== undefined && targetBurgs?.has(regiment.goalTargetBurg)) ||
        (regiment.destinationCell !== undefined && targetCells?.has(regiment.destinationCell));
      if (!targetsPlannedSiege) continue;

      regiment.goalTargetBurg = undefined;
      regiment.destinationCell = undefined;
      regiment.path = undefined;
      regiment.pathIndex = undefined;
      regiment.edgeProgress = undefined;
      regiment.offRoad = undefined;
      regiment.actionStatus = "waiting";
    }
  }

  for (const [stateId, goals] of Object.entries(simulationContext.strategicGoals)) {
    const numericStateId = Number(stateId);
    const retainedGoals = goals.filter(goal => !shouldDiscard(numericStateId, goal));
    if (retainedGoals.length) simulationContext.strategicGoals[numericStateId] = retainedGoals;
    else delete simulationContext.strategicGoals[numericStateId];
  }
}

function clearAutonomousConflictState(): SuspendedConflictSummary | null {
  const { pack } = getWorldContext();
  const statePairs = new Set<string>();
  let goalCount = 0;
  for (const [stateId, goals] of Object.entries(simulationContext.strategicGoals)) {
    const attacker = pack.states[Number(stateId)];
    for (const goal of goals) {
      const defender = pack.states[goal.targetState];
      goalCount++;
      statePairs.add(`${attacker?.name ?? `State ${stateId}`}–${defender?.name ?? `State ${goal.targetState}`}`);
    }
  }
  discardStrategicGoals(() => true);
  if (!goalCount) return null;

  const pairList = Array.from(statePairs);
  const event: ChronicleEvent = {
    id: `conflict-autonomy-suspended-${Date.now()}`,
    yearsAgo: 0,
    from: 0,
    to: 0,
    action: "suspended autonomous conflict plans",
    rawText: `Player-directed conflict policy suspended ${goalCount} autonomous plan${goalCount === 1 ? "" : "s"}${pairList.length ? `: ${pairList.join(", ")}` : ""}.`
  };
  const chronicle = pack.states[0]?.diplomacy ?? [];
  if (pack.states[0]) {
    pack.states[0].diplomacy = [["Conflict plans suspended", event], ...chronicle];
  }
  return { goalCount, statePairs: pairList };
}

/**
 * Applies a mode selected by the host UI. The host persists the value before calling this through
 * fmg:conflict-autonomy-changed; this function owns Nobility's mode-transition cleanup.
 */
export function applyConflictAutonomy(value: unknown): SuspendedConflictSummary | null {
  return normalizeConflictAutonomy(value) === "autonomous" ? null : clearAutonomousConflictState();
}
