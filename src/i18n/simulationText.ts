import type { SimulationText } from "@/simulation/viewPort";
import i18n from "./index";

/** Translates a text the simulation core asked to show (`SimulationMessage`); plain text is shown as is. */
export function translateSimulationText(text: SimulationText): string {
  return typeof text === "string" ? text : i18n.t(text.key, text.values ?? {});
}
