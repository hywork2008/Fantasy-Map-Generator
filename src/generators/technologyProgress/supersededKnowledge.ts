import { worldContext } from "@/context/worldContext";
import { getErroneousAbandonmentRate } from "@/simulation/erroneousKnowledgeSettings";
import { getCultureKnowledgeValue } from "@/utils/cultureKnowledgeValue";
import { abandonmentInertia, nextAbandonment } from "@/utils/medicalDoctrinePolicy";
import { getTechnologyDevelopmentSpeed } from "../technologyDevelopmentSpeed";
import {
  isTechnologyStageAtLeast,
  progressKey,
  type TechnologyDefinition,
  type TechnologyProgress,
  type TechnologySignals,
  type TechnologyStage
} from "../technologyTypes";

/**
 * Superseded practices decline (technology-tree-and-erroneous-knowledge.md §5.3): once any
 * `supersededBy` entry reaches its minimum, abandonment grows every year. Stages never drop.
 */
export function settleSupersededKnowledge(
  year: number,
  active: readonly TechnologyDefinition[],
  byKey: ReadonlyMap<string, TechnologyProgress>,
  liveStateIds: ReadonlySet<number>,
  signalsByState: ReadonlyMap<number, TechnologySignals>
): void {
  const superseded = active.filter(def => def.supersededBy?.length);
  if (!superseded.length) return;
  const rate = getErroneousAbandonmentRate();
  const speed = getTechnologyDevelopmentSpeed();
  for (const stateId of liveStateIds) {
    const stageOf = (id: string): TechnologyStage => byKey.get(progressKey(id, "state", stateId))?.stage ?? "locked";
    let inertia: number | null = null;
    for (const def of superseded) {
      const entry = byKey.get(progressKey(def.id, "state", stateId));
      if (!entry) continue;
      if (entry.supersededYear === undefined) {
        if (!def.supersededBy?.some(gate => isTechnologyStageAtLeast(stageOf(gate.id), gate.minimum))) continue;
        entry.supersededYear = year;
      }
      inertia ??= stateAbandonmentInertia(stateId, signalsByState.get(stateId));
      entry.abandonment = nextAbandonment(entry.abandonment, rate, speed, inertia);
    }
  }
}

function stateAbandonmentInertia(stateId: number, signals: TechnologySignals | undefined): number {
  const pack = worldContext.pack;
  const cultureId = pack?.states?.[stateId]?.culture;
  const culture = typeof cultureId === "number" ? pack?.cultures?.[cultureId] : undefined;
  const knowledgeValue = culture ? getCultureKnowledgeValue(culture) : 0.5;
  return abandonmentInertia(knowledgeValue, signals?.medicine ?? 0);
}
