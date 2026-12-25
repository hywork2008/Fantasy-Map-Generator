/** Commands of the panel that Economy carries out. */

import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { tip } from "@/extensions/hostServices";
import { getApi } from "@/extensions/nobility/nobilityContext";
import { translateActionResult } from "@/i18n/simulationText";
import type { SimulationMessage } from "@/simulation/viewPort";

const ECONOMY_EXTENSION_ID = "economy";

export function isEconomyEnabled(): boolean {
  return getApi().isExtensionEnabled(ECONOMY_EXTENSION_ID);
}

/**
 * Sends a command to Economy, shows its answer and re-reads the panel.
 * `noAnswer` is the message for the case that no extension took the command.
 */
export function runEconomyCommand(name: string, payload: Record<string, unknown>, noAnswer?: () => string): void {
  const result = getApi().dispatchExtensionCommand({ extensionId: ECONOMY_EXTENSION_ID, name, payload });
  const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
  if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
  else if (!result && noAnswer) tip(noAnswer(), false, "error");
  usePlayerCharacterState.getState().bumpRefreshToken();
}
