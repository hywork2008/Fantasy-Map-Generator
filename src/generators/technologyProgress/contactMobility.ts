import { contactMobility } from "@/utils/medicalDoctrinePolicy";
import { getTechnologyDefinition } from "../technologyDefinitions";
import { isTechnologyStageAtLeast } from "../technologyTypes";
import { getTechnologyState } from "./stageQueries";

/** Latest era in which the State has adopted any technology. */
function latestAdoptedEra(stateId: number): number {
  let era = 0;
  for (const entry of getTechnologyState().progress) {
    if (entry.ownerId !== stateId || entry.scope !== "state") continue;
    if (!isTechnologyStageAtLeast(entry.stage, "adopted")) continue;
    era = Math.max(era, getTechnologyDefinition(entry.technologyId)?.era ?? 0);
  }
  return era;
}

export function stateContactMobility(stateId: number, atWar: boolean): number {
  return contactMobility(latestAdoptedEra(stateId), atWar);
}
