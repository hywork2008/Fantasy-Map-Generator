import { getInitialSettlementPatternPreset } from "@/data/initialSettlementPatterns";
import { clampTechnologyDevelopmentSpeed } from "@/generators/technologyDevelopmentSpeed";
import { clampTechnologyRequirementEase } from "@/generators/technologyRequirementEase";
import { normalizeFrontierPolitySpacing, normalizeFrontierStartMode } from "@/utils/frontierStartMode";
import { normalizeInitialPolityRealmSize } from "@/utils/initialPolityScope";
import { normalizeInitialSettlementPattern } from "@/utils/initialSettlementPattern";
import { locked } from "./optionLocks";
import type { SettingValues } from "./settingValues";

/**
 * The values a start derives from the stored settings, for the browser (`applyStoredOptions()`) and a host
 * without DOM (`seedOptionsFromSettings()`) alike (docs/plan/dom-free-generation.md §9): normalized
 * values, and the population saturation and settled share of a stored settlement pattern unless those are
 * locked themselves. `legacyPolityScope` is the value of the old `initialPolityScope` key.
 */
export function deriveRestoredOptionValues(loaded: Partial<SettingValues>, legacyPolityScope: string | null): void {
  if (loaded.initialPolityRealmSize == null && legacyPolityScope != null)
    loaded.initialPolityRealmSize = normalizeInitialPolityRealmSize(legacyPolityScope);
  if (loaded.initialPolityRealmSize != null)
    loaded.initialPolityRealmSize = normalizeInitialPolityRealmSize(loaded.initialPolityRealmSize);
  loaded.frontierStartMode = normalizeFrontierStartMode(loaded.frontierStartMode);
  loaded.frontierPolitySpacing = normalizeFrontierPolitySpacing(loaded.frontierPolitySpacing);
  if (loaded.technologyDevelopmentSpeed != null)
    loaded.technologyDevelopmentSpeed = clampTechnologyDevelopmentSpeed(loaded.technologyDevelopmentSpeed);
  if (loaded.technologyRequirementEase != null)
    loaded.technologyRequirementEase = clampTechnologyRequirementEase(loaded.technologyRequirementEase);
  if (typeof loaded.initialSettlementPattern === "string") {
    loaded.initialSettlementPattern = normalizeInitialSettlementPattern(loaded.initialSettlementPattern);
    // Settlement patterns have a recommended population saturation. Restore
    // that derived value unless the user explicitly locked a custom one.
    const preset = getInitialSettlementPatternPreset(loaded.initialSettlementPattern);
    if (!locked("initialPopulationSaturation")) loaded.initialPopulationSaturation = preset.initialPopulationSaturation;
    if (!locked("oikoumeneLandShare")) loaded.oikoumeneLandShare = preset.settledFootprint;
  }
  if (typeof loaded.oikoumeneLandShare === "number") {
    // Stored as percent (45) or fraction (0.45) depending on older builds.
    const share = loaded.oikoumeneLandShare;
    loaded.oikoumeneLandShare = share > 1 ? share / 100 : share;
    if (loaded.oikoumeneLandShare < 0.1 || loaded.oikoumeneLandShare > 0.95) loaded.oikoumeneLandShare = 0.45;
  }
}
