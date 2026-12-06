import { worldSettings } from "./worldSettings";

/**
 * Standing skew for every character the Nobility extension creates (rulers, officers, province lords
 * and successions). "none" keeps the fully random rolls. A world setting since
 * docs/plan/options-three-sections.md K3 (§6 3.): it changes simulation results, so it is saved with the
 * map; the browser's value is the default for a new map. Kept host-side as a literal union so the host UI
 * does not import the extension's `CharacterGenerationBias`, which has the same values.
 */
export const CHARACTER_GENERATION_BIAS_SETTING = "fmg-nobility-character-bias";

export type CharacterGenerationBiasSetting = "none" | "youngMaleHeavy" | "youngFemaleHeavy";

export function getCharacterGenerationBiasSetting(): CharacterGenerationBiasSetting {
  try {
    const value = worldSettings.getItem(CHARACTER_GENERATION_BIAS_SETTING);
    return value === "youngMaleHeavy" || value === "youngFemaleHeavy" ? value : "none";
  } catch {
    return "none";
  }
}

/** Sets the live map's value and the browser's default for new maps. */
export function setCharacterGenerationBiasSetting(value: CharacterGenerationBiasSetting): void {
  worldSettings.setItem(CHARACTER_GENERATION_BIAS_SETTING, value);
}
