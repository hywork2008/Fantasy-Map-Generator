import type { SimulationMessage, SimulationText, SimulationValue } from "@/simulation/viewPort";
import { translateGeneratedName } from "./generatedNames";
import i18n from "./index";

function translateValue(value: SimulationValue): string | number {
  if (typeof value !== "object") return value;
  if ("section" in value) return translateGeneratedName(value.section, value.name);
  return translateSimulationText(value);
}

/** Translates a text the simulation core asked to show (`SimulationMessage`); plain text is shown as is. */
export function translateSimulationText(text: SimulationText): string {
  if (typeof text === "string") return text;
  const values: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(text.values ?? {})) values[name] = translateValue(value);
  return i18n.t(text.key, values);
}

/**
 * The text of an action's result (`resultMessage`, `resultError`): its message translated, or the English when the
 * action has not moved to a message yet. Empty when the result has no text.
 */
export function translateActionResult(result: { message?: string; error?: string; text?: SimulationMessage }): string {
  return result.text ? translateSimulationText(result.text) : result.message || result.error || "";
}
