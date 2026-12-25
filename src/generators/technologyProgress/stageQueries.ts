import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import {
  isTechnologyStageAtLeast,
  progressKey,
  type TechnologyProgress,
  type TechnologyScope,
  type TechnologySimulationState,
  type TechnologyStage
} from "../technologyTypes";
import { seedTechnologyStartProfile } from "./startProfile";
import { ensureTechnologyState } from "./stateStore";

export function getTechnologyState(): TechnologySimulationState {
  const tech = ensureTechnologyState();
  // Older archives / mid-session loads may lack rows until the first annual tick.
  // Seed the start profile lazily so ship/gunpowder queries see medieval baselines.
  if (tech.progress.length === 0 && (worldContext.pack?.states?.length ?? 0) > 1) {
    seedTechnologyStartProfile(simulationContext.currentYear);
  }
  return tech;
}

export function getTechnologyProgressEntries(): readonly TechnologyProgress[] {
  return getTechnologyState().progress;
}

/**
 * getTechnologyStage() is the single hottest technology read — every tech-gated Good candidate
 * in the per-burg production worker loop (production/workerLoop.ts's runWorkerLoop/
 * makeProductionDecision, via isGoodManufacturableInState) calls it once per candidate, many
 * thousand times per simulated year. `progress` has grown to (technologies × states) entries as
 * the tech graph expanded (77 technologies as of 2026-08-21, most "state"-scoped), so a linear
 * .find() over it here — repeated per candidate, per burg, per month — got measurably more
 * expensive purely from that catalogue growth (see docs/analytics/advance-year-benchmark-*.json).
 * `progress` is only ever replaced wholesale (never push/spliced in place — see the reassignments
 * in technologyProgress/), so indexing it by array identity is safe: the cache rebuilds once whenever a new
 * array shows up (annual re-evaluation, map load/reset) and is reused for every read in between.
 */
let progressIndexCache: { source: TechnologyProgress[]; index: Map<string, TechnologyProgress> } | null = null;

export function getProgressIndex(progress: TechnologyProgress[]): Map<string, TechnologyProgress> {
  if (progressIndexCache && progressIndexCache.source === progress) return progressIndexCache.index;
  const index = new Map(progress.map(p => [progressKey(p.technologyId, p.scope, p.ownerId), p]));
  progressIndexCache = { source: progress, index };
  return index;
}

export function getTechnologyStage(
  technologyId: string,
  ownerId: number,
  scope: TechnologyScope = "state"
): TechnologyStage {
  const progress = getTechnologyState().progress;
  const entry = getProgressIndex(progress).get(progressKey(technologyId, scope, ownerId));
  return entry?.stage ?? "locked";
}

export function isTechnologyAtLeast(
  technologyId: string,
  ownerId: number,
  minimum: TechnologyStage,
  scope: TechnologyScope = "state"
): boolean {
  return isTechnologyStageAtLeast(getTechnologyStage(technologyId, ownerId, scope), minimum);
}

/**
 * Recruitment-share multiplier (0..1) for a per-State military unit technology gate
 * (docs/plan/military-era-progression.md §3.3, MilitaryUnit.requiresTechnology). Returns 0 below
 * `gate.minimum` — military-generator.ts treats that as "this unit doesn't exist for this State
 * yet" and skips it entirely. At or above `minimum` it reuses the same "diffused=1 / adopted=0.75
 * / demonstrated=0.35 / known=0.1" ladder as getFourCourseRotationEffect() and the other
 * get*Effect() helpers of stateEffects.ts — so a unit gated at minimum:"adopted" (the common case so far)
 * necessarily opens abruptly at 0.75 (nothing between "locked to this State" and "adopted" can
 * satisfy that gate) and then keeps climbing toward 1 as adoption diffuses further; a unit gated
 * at a lower minimum (e.g. "demonstrated" or "known") eases in more gradually from 0.35 or 0.1.
 */
export function getTechnologyAdoptionShare(gate: { id: string; minimum: TechnologyStage }, stateId: number): number {
  const stage = getTechnologyStage(gate.id, stateId);
  if (!isTechnologyStageAtLeast(stage, gate.minimum)) return 0;
  if (stage === "diffused") return 1;
  if (stage === "adopted") return 0.75;
  if (stage === "demonstrated") return 0.35;
  return 0.1;
}
