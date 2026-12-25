import {
  getTechnologyRequirementEase,
  meetsTechnologyRequirement,
  type TechnologyRequirementKind
} from "../technologyRequirementEase";
import type { TechnologySignalKey, TechnologySignals, TechnologyThresholds } from "../technologyTypes";
import { isHintableKnownRatioKey } from "./technologyHints";

/** Demonstrated blackPowder without war can still advance if treasury demand is high. */
const WAR_OPTIONAL_TREASURY = 100;

const COUNT_SIGNAL_KEYS: ReadonlySet<keyof TechnologySignals> = new Set([
  "mineCount",
  "deepMineCount",
  "coalMineCount",
  "portCount",
  "coastalBurgCount",
  "smelterWorkers",
  "completedHulls",
  "steamTrialYears",
  "steamInstallations",
  "hospitalInstallations",
  "acidPlantInstallations",
  "labGlassPracticeYears",
  "apothecaryTrialYears",
  "hospitalTrialYears",
  "acidPlantTrialYears",
  "phosphateFertilizerTrialYears",
  "phosphateFertilizerPlantCount",
  "modernSteelmakingTrialYears",
  "modernSteelmakingInstallations",
  "urbanWaterMaxTier",
  "syntheticAmmoniaTrialYears",
  "syntheticAmmoniaInstallations",
  "powerStationTrialYears",
  "powerStationInstallations",
  "telegraphLineTrialYears",
  "telegraphLineInstallations",
  "electrolysisPlantTrialYears",
  "electrolysisPlantInstallations",
  "mercuryPlantTrialYears",
  "mercuryPlantInstallations",
  "oilRefineryTrialYears",
  "oilRefineryInstallations",
  "lngPlantTrialYears",
  "lngPlantInstallations",
  "gasPowerStationTrialYears",
  "gasPowerStationInstallations",
  "coldStorageDepotTrialYears",
  "coldStorageDepotInstallations",
  "ironToolsNeighbours"
]);

const AMOUNT_SIGNAL_KEYS: ReadonlySet<keyof TechnologySignals> = new Set([
  "treasury",
  "urbanPopulation",
  "gunpowderDemand",
  "shipTechPoints"
]);

function signalRequirementKind(key: keyof TechnologySignals): TechnologyRequirementKind {
  if (COUNT_SIGNAL_KEYS.has(key)) return "count";
  if (AMOUNT_SIGNAL_KEYS.has(key)) return "amount";
  return "ratio";
}

export function thresholdsMet(
  thresholds: TechnologyThresholds,
  signals: TechnologySignals,
  opts?: { hintKnowledgeRatios?: boolean }
): boolean {
  if (thresholds.min) {
    const ease = getTechnologyRequirementEase();
    const hintKnowledgeRatios = opts?.hintKnowledgeRatios === true;
    for (const [key, need] of Object.entries(thresholds.min) as [TechnologySignalKey, number][]) {
      if (need === undefined) continue;
      if (hintKnowledgeRatios && isHintableKnownRatioKey(key)) continue;
      const value = signals[key];
      if (typeof value === "number" && !meetsTechnologyRequirement(value, need, signalRequirementKind(key), ease)) {
        return false;
      }
    }
  }
  if (thresholds.flags) {
    if (thresholds.flags.atWar === true && !signals.atWar) {
      // War is preferred for some military techs; allow a treasury substitute.
      if (signals.treasury < WAR_OPTIONAL_TREASURY) return false;
    }
    if (thresholds.flags.capitalPort === true && !signals.capitalPort) return false;
  }
  return true;
}

export function explainThresholds(
  stage: "known" | "demonstrated" | "adopted",
  thresholds: TechnologyThresholds,
  signals: TechnologySignals,
  lines: string[],
  opts?: { hintKnowledgeRatios?: boolean }
): void {
  const ease = getTechnologyRequirementEase();
  const hintKnowledgeRatios = opts?.hintKnowledgeRatios === true;
  if (thresholds.min) {
    for (const [key, need] of Object.entries(thresholds.min) as [TechnologySignalKey, number][]) {
      if (need === undefined) continue;
      if (hintKnowledgeRatios && isHintableKnownRatioKey(key)) continue;
      const value = signals[key];
      if (typeof value === "number" && !meetsTechnologyRequirement(value, need, signalRequirementKind(key), ease)) {
        lines.push(`unmet ${stage} min ${key}: ${value} < ${need}`);
      }
    }
  }
  if (thresholds.flags?.atWar === true && !signals.atWar && signals.treasury < WAR_OPTIONAL_TREASURY) {
    lines.push(`unmet ${stage} flag atWar`);
  }
  if (thresholds.flags?.capitalPort === true && !signals.capitalPort) {
    lines.push(`unmet ${stage} flag capitalPort`);
  }
}
