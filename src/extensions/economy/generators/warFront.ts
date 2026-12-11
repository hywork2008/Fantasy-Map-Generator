/**
 * Front-line and rear towns of a State at war (docs/plan/war-status-review.md §5.3).
 *
 * A town with an enemy army near bears the full war intensity; the other towns of a State at war
 * bear only the rear share of it (`fmg-war-rear-burden`). The enemy is a State the town's State
 * holds `Enemy` relations with, while both are at war.
 */

import type { State } from "@/extensions/hostTypes";
import { WAR_INTENSITY_MAX } from "./burgDiscontent";

/** Map distance within which an enemy army makes a town front line: twice the reinforcement radius (50). */
export const WAR_FRONT_RADIUS = 100;
/** War intensity moves this much a tick toward its cap (economy.warIntensity). */
export const WAR_INTENSITY_STEP = 0.1;

type Point = { x: number; y: number };

function hostile(a: State, b: State): boolean {
  return a.diplomacy?.[b.i] === "Enemy" || b.diplomacy?.[a.i] === "Enemy";
}

/** For every State at war, the positions of the living regiments of the States it fights. */
export function enemyArmyPositions(states: readonly State[], statesAtWar: ReadonlySet<number>): Map<number, Point[]> {
  const positions = new Map<number, Point[]>();
  for (const stateId of statesAtWar) {
    const state = states[stateId];
    if (!state || state.removed) continue;
    const armies: Point[] = [];
    for (const otherId of statesAtWar) {
      const other = states[otherId];
      if (otherId === stateId || !other || other.removed || !hostile(state, other)) continue;
      for (const regiment of other.military || []) {
        if (regiment.a > 0) armies.push({ x: regiment.x, y: regiment.y });
      }
    }
    positions.set(stateId, armies);
  }
  return positions;
}

/** The war-intensity cap of a town of a State at war: full on the front line, the rear share elsewhere. */
export function warIntensityCap(town: Point, enemyArmies: readonly Point[], rearBurden: number): number {
  const front = enemyArmies.some(army => Math.hypot(army.x - town.x, army.y - town.y) <= WAR_FRONT_RADIUS);
  return front ? WAR_INTENSITY_MAX : WAR_INTENSITY_MAX * rearBurden;
}

/** One tick toward the cap: up by a step below it, down by a step above it. */
export function stepWarIntensity(current: number, cap: number): number {
  if (current < cap) return Math.min(cap, current + WAR_INTENSITY_STEP);
  return Math.max(cap, current - WAR_INTENSITY_STEP);
}
