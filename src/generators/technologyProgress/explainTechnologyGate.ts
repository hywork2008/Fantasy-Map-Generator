import { simulationContext } from "@/context/simulationContext";
import { getTechnologyDefinition } from "../technologyDefinitions";
import { buildStateSignals } from "./signals/buildStateSignals";
import { emptySignals } from "./signals/emptySignals";
import { hasLiveTechnologyHint } from "./technologyHints";
import { explainThresholds } from "./thresholds";

/**
 * English diagnostic lines for unmet known/demonstrated/adopted mins and hint liveness.
 * Read by Technology Overview and tests. Pure read of pack + slices.
 */
export function explainTechnologyGate(stateId: number, technologyId: string): string[] {
  const def = getTechnologyDefinition(technologyId);
  if (!def) return [`unknown technology ${technologyId}`];

  const signals = buildStateSignals().get(stateId) ?? emptySignals();
  const year = simulationContext.currentYear;
  const hintLive = hasLiveTechnologyHint(stateId, technologyId, year);
  const lines: string[] = [hintLive ? "hint is live" : "hint is not live"];
  explainThresholds("known", def.known, signals, lines, { hintKnowledgeRatios: hintLive });
  explainThresholds("demonstrated", def.demonstrated, signals, lines);
  explainThresholds("adopted", def.adopted, signals, lines);
  return lines;
}
