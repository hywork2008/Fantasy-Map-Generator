import { worldContext } from "@/context/worldContext";
import { isErroneousKnowledgeEnabled } from "@/simulation/erroneousKnowledgeSettings";
import { isGunpowderEraEnabled } from "@/utils/gunpowderEra";
import type { TechnologyWorldGates } from "../technologyTypes";

/** World gates for the current map; every caller of getActiveTechnologyDefinitions reads these. */
export function currentTechnologyWorldGates(): TechnologyWorldGates {
  return {
    gunpowderWorld: isGunpowderEraEnabled(worldContext.options),
    // Shipbuilding nodes evaluate whenever coastal infrastructure exists; the extension
    // may be disabled, but hull signals will simply stay at zero.
    shipbuildingWorld: true,
    erroneousKnowledgeWorld: isErroneousKnowledgeEnabled()
  };
}
