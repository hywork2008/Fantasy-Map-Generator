/**
 * Debug commands that start and end a war between two States (docs/plan/war-status-review.md §12),
 * so a measurement can put chosen States at war instead of waiting for one to break out.
 *
 * A war here is what the economy counts as one (`isStateInActiveConflict`): under `autonomous` a
 * committed strategic goal (tension 100); under `playerDirected` a player authorization plus that
 * goal, as the planner drops goals the pair is not authorised for. `peace` refuses: no State is at
 * war there. The goal then runs as any other: troops march, a siege or battle keeps it, and with
 * neither it is given up after `fmg-war-goal-patience` months (§5.2).
 */

import { simulationContext } from "@/extensions/hostCore";
import type { Burg } from "@/extensions/hostTypes";
import type { ExtensionCommandDefinition } from "@/runtime/worldRuntime";
import { defineDebugCommand } from "@/simulation/debug/debugState";
import { endPlayerConflict, getConflictAutonomy, startPlayerConflict } from "../conflictDirector";
import { getWorldContext } from "../nobilityContext";

const NOBILITY = "nobility";
const TOPICS = [
  "extension.nobility",
  "map.politics",
  "simulation.states",
  "simulation.military",
  "simulation.clock"
] as const;

/** Relations `debug.war.end` may leave between the two States (Diplomacy Editor values but Enemy). */
const PEACE_RELATIONS = ["Neutral", "Suspicion", "Rival", "Friendly", "Ally", "Unknown"] as const;

function payloadOf(payload: unknown, command: string): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    throw new Error(`${command} needs an object payload`);
  return payload as Record<string, unknown>;
}

function liveStateId(value: unknown, name: string): number {
  const state = Number.isInteger(value) ? getWorldContext().pack.states[value as number] : undefined;
  if (!state?.i || state.removed) throw new Error(`${name} is not a live State: ${String(value)}`);
  return value as number;
}

function relationPair(attackerId: number, defenderId: number): [string | undefined, string | undefined] {
  const { states } = getWorldContext().pack;
  const relation = (from: number, to: number) => states[from].diplomacy?.[to] as string | undefined;
  return [relation(attackerId, defenderId), relation(defenderId, attackerId)];
}

/** The defender's town nearest the attacker's capital (the defender's capital when the attacker has none). */
function defaultTarget(attackerId: number, defenderId: number): number {
  const { pack } = getWorldContext();
  const towns = (pack.burgs as Burg[]).filter(burg => burg?.i && !burg.removed && burg.state === defenderId);
  if (!towns.length) throw new Error(`State ${defenderId} has no town to besiege`);
  const capital = pack.burgs[pack.states[attackerId].capital ?? 0] as Burg | undefined;
  if (!capital?.i || capital.removed) {
    const own = pack.burgs[pack.states[defenderId].capital ?? 0] as Burg | undefined;
    return own?.i && !own.removed && own.state === defenderId ? own.i : (towns[0].i as number);
  }
  let best = towns[0];
  let bestDistance = Infinity;
  for (const town of towns) {
    const distance = Math.hypot(town.x - capital.x, town.y - capital.y);
    if (distance < bestDistance) {
      best = town;
      bestDistance = distance;
    }
  }
  return best.i as number;
}

/**
 * `debug.war.start`: `{ attackerStateId, defenderStateId, targetBurgId? }`. Sets `Enemy` both ways
 * and commits the attacker to besiege `targetBurgId` (default: the defender's town nearest the
 * attacker's capital) from this month.
 */
function startWar(payload: unknown) {
  const input = payloadOf(payload, "debug.war.start");
  const attacker = liveStateId(input.attackerStateId, "attackerStateId");
  const defender = liveStateId(input.defenderStateId, "defenderStateId");
  if (attacker === defender) throw new Error("debug.war.start needs two different States");
  const mode = getConflictAutonomy();
  if (mode === "peace") throw new Error("debug.war.start: the map is in peace mode (conflictAutonomy=peace)");
  const { pack } = getWorldContext();
  let targetBurgId: number;
  if (input.targetBurgId === undefined) targetBurgId = defaultTarget(attacker, defender);
  else {
    const burg = Number.isInteger(input.targetBurgId) ? (pack.burgs[input.targetBurgId as number] as Burg) : undefined;
    if (!burg?.i || burg.removed || burg.state !== defender)
      throw new Error(`targetBurgId ${String(input.targetBurgId)} is not a live town of State ${defender}`);
    targetBurgId = burg.i;
  }

  const previousRelations = relationPair(attacker, defender);
  if (mode === "playerDirected") {
    const started = startPlayerConflict({ attackerStateId: attacker, defenderStateId: defender });
    if (!started.started) throw new Error(`debug.war.start: ${started.reason}`);
  } else {
    const states = pack.states;
    states[attacker].diplomacy ??= [];
    states[defender].diplomacy ??= [];
    states[attacker].diplomacy[defender] = "Enemy";
    states[defender].diplomacy[attacker] = "Enemy";
  }

  simulationContext.strategicGoals ??= {};
  simulationContext.strategicGoals[attacker] ??= [];
  const goals = simulationContext.strategicGoals[attacker];
  const month = simulationContext.currentYear * 12 + simulationContext.currentMonth;
  const existing = goals.find(goal => goal.targetBurg === targetBurgId);
  if (existing) {
    existing.targetState = defender;
    existing.tension = 100;
    existing.committedMonth = month;
    existing.restingUntilMonth = undefined;
  } else
    goals.push({
      targetBurg: targetBurgId,
      targetState: defender,
      type: "siege",
      tension: 100,
      expectedCasualties: "moderate",
      justification: "debug",
      requiredAttackForce: 0,
      committedMonth: month
    });
  return { changed: true, result: { attacker, defender, targetBurgId, mode, previousRelations } };
}

/**
 * `debug.war.end`: `{ attackerStateId, defenderStateId, relation? }`. Drops the pair's player
 * authorizations and every goal either holds against the other (with their march orders), and sets
 * `relation` both ways (default `Neutral`). Works in every mode.
 */
function endWar(payload: unknown) {
  const input = payloadOf(payload, "debug.war.end");
  const attacker = liveStateId(input.attackerStateId, "attackerStateId");
  const defender = liveStateId(input.defenderStateId, "defenderStateId");
  if (attacker === defender) throw new Error("debug.war.end needs two different States");
  const relation = input.relation ?? "Neutral";
  if (!PEACE_RELATIONS.includes(relation as (typeof PEACE_RELATIONS)[number]))
    throw new Error(`relation must be one of ${PEACE_RELATIONS.join(", ")}`);
  const goals = simulationContext.strategicGoals ?? {};
  const count = (stateId: number, target: number) =>
    (goals[stateId] ?? []).filter(goal => goal.targetState === target).length;
  const removedGoals = count(attacker, defender) + count(defender, attacker);
  const previousRelations = relationPair(attacker, defender);
  endPlayerConflict({ attackerStateId: attacker, defenderStateId: defender });
  const { states } = getWorldContext().pack;
  states[attacker].diplomacy ??= [];
  states[defender].diplomacy ??= [];
  states[attacker].diplomacy[defender] = relation as string;
  states[defender].diplomacy[attacker] = relation as string;
  return { changed: true, result: { attacker, defender, relation, removedGoals, previousRelations } };
}

const WAR_DEBUG_COMMANDS: readonly ExtensionCommandDefinition[] = [
  defineDebugCommand({ extensionId: NOBILITY, name: "debug.war.start", topics: TOPICS, execute: startWar }),
  defineDebugCommand({ extensionId: NOBILITY, name: "debug.war.end", topics: TOPICS, execute: endWar })
];

/** Registers the war debug commands; returns the function that removes them. */
export function registerWarDebugCommands(register: (command: ExtensionCommandDefinition) => () => void): () => void {
  const unregister = WAR_DEBUG_COMMANDS.map(command => register(command));
  return () => {
    for (const remove of unregister.splice(0).reverse()) remove();
  };
}
