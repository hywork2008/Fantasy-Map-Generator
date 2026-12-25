import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { getTimelineStage } from "@/data/technologyPaths";
import { getActiveTechnologyDefinitions, getTechnologyDefinition } from "../technologyDefinitions";
import {
  isTechnologyStageAtLeast,
  progressKey,
  type TechnologyDefinition,
  type TechnologyProgress,
  type TechnologyStage,
  technologyStageRank
} from "../technologyTypes";
import { applyMaritimeStartBias } from "./maritimeStart";
import { resolveStartStage } from "./periodStartStages";
import { ensureTechnologyState } from "./stateStore";
import { getTechnologyPath } from "./technologyPath";
import { applyGunpowderTraditionBias, applyIronlessTraditionCap } from "./traditionStartStages";
import { currentTechnologyWorldGates } from "./worldGates";

/** The stage a state starts with in the year: by the map's path, or by its period and the state's own bias. */
function resolveStateStartStage(def: TechnologyDefinition, stateId: number, year: number): TechnologyStage | undefined {
  const period = worldContext.options?.historicalPeriod;
  const path = getTechnologyPath(year);
  const timeline = path?.timelines[def.id];
  if (timeline) return getTimelineStage(timeline, year);
  const start = applyMaritimeStartBias(def, resolveStartStage(def, period), stateId);
  // On a map with a path every state follows it, whatever its culture.
  if (path) return start;
  return applyIronlessTraditionCap(def, applyGunpowderTraditionBias(def, start, stateId, period), stateId, period);
}

/**
 * The stage a technology has in the map's period at its start, before any state's own bias. Land of no state has no
 * technology rows; its people are read as living the period's ways (docs/plan/iron-distribution.md §5 J-1.8 option N1).
 */
export function getPeriodStartStage(technologyId: string): TechnologyStage {
  const def = getTechnologyDefinition(technologyId);
  if (!def) return "locked";
  const { currentYear } = simulationContext;
  const timeline = getTechnologyPath(currentYear)?.timelines[technologyId];
  if (timeline) return getTimelineStage(timeline, currentYear);
  return resolveStartStage(def, worldContext.options?.historicalPeriod) ?? "locked";
}

/** Seed start-profile technologies for every live political state. */
export function seedTechnologyStartProfile(year = simulationContext.currentYear): void {
  const tech = ensureTechnologyState();
  const gates = currentTechnologyWorldGates();
  const active = getActiveTechnologyDefinitions(gates);
  const states = worldContext.pack?.states ?? [];
  const byKey = new Map(tech.progress.map(p => [progressKey(p.technologyId, p.scope, p.ownerId), p]));
  const added: TechnologyProgress[] = [];

  for (const state of states) {
    if (!state?.i || state.removed) continue;
    for (const def of active) {
      if (def.scope !== "state") continue;
      const key = progressKey(def.id, "state", state.i);
      if (byKey.has(key)) continue;
      const start = resolveStateStartStage(def, state.i, year);
      const row: TechnologyProgress =
        !start || start === "locked"
          ? { technologyId: def.id, scope: "state", ownerId: state.i, stage: "locked", diffusion: 0 }
          : {
              technologyId: def.id,
              scope: "state",
              ownerId: state.i,
              stage: start,
              discoveredYear: year,
              demonstratedYear: technologyStageRank(start) >= 2 ? year : undefined,
              adoptedYear: technologyStageRank(start) >= 3 ? year : undefined,
              diffusion: start === "diffused" ? 1 : 0
            };
      byKey.set(key, row);
      added.push(row);
    }
  }

  // A practice that joins a world where its successor is already in use starts out abandoned
  // (old saves, or the setting turned on later — technology-tree-and-erroneous-knowledge.md §7.2).
  // Checked after every row exists, so the successor's own new row counts too.
  for (const row of added) {
    const def = getTechnologyDefinition(row.technologyId);
    if (!def?.supersededBy?.length) continue;
    const supersededNow = def.supersededBy.some(gate =>
      isTechnologyStageAtLeast(byKey.get(progressKey(gate.id, "state", row.ownerId))?.stage ?? "locked", gate.minimum)
    );
    if (supersededNow) {
      row.supersededYear = year;
      row.abandonment = 1;
    }
  }

  tech.progress = [...byKey.values()];
}
