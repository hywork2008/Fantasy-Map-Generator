import { worldContext } from "@/context/worldContext";
import { isErroneousKnowledgeEnabled } from "@/simulation/erroneousKnowledgeSettings";
import { venerealDiseasePressure } from "@/utils/medicalDoctrinePolicy";
import type { TechnologySignals } from "../../technologyTypes";
import { stateContactMobility } from "../contactMobility";

/**
 * Great-pox pressure per State: its most exposed town (technology-tree-and-erroneous-knowledge.md
 * §6.3). Mixing comes from the State's current technology era and war; reads last year's stages.
 */
export function applyVenerealDiseasePressure(map: Map<number, TechnologySignals>): void {
  if (!isErroneousKnowledgeEnabled()) return;
  const pack = worldContext.pack;
  const mobility = new Map<number, number>();
  for (const [stateId, signals] of map) mobility.set(stateId, stateContactMobility(stateId, signals.atWar));
  for (const burg of pack?.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.state) continue;
    const signals = map.get(burg.state);
    if (!signals) continue;
    const pressure = venerealDiseasePressure({
      people: (Number(burg.population) || 0) * worldContext.populationRate,
      port: (burg.port ?? 0) > 0,
      contactMobility: mobility.get(burg.state) ?? 0
    });
    signals.venerealDiseasePressure = Math.max(signals.venerealDiseasePressure, pressure);
  }
}
