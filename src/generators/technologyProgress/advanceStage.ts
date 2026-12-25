import { getTechnologyDevelopmentSpeed } from "../technologyDevelopmentSpeed";
import { getTechnologyRequirementEase } from "../technologyRequirementEase";
import {
  isTechnologyStageAtLeast,
  type TechnologyDefinition,
  type TechnologyProgress,
  type TechnologySignals,
  type TechnologyStage,
  technologyStageRank
} from "../technologyTypes";
import { thresholdsMet } from "./thresholds";

const DIFFUSION_ANNUAL_GAIN = 0.15;

/**
 * docs/plan/electric-power-and-telegraph.md §3.12 — an owner whose electricTelegraph has reached
 * adopted diffuses every technology up to 50% faster. Applied inside advanceStage() via the same
 * stageOf() closure prerequisitesMet() already reads, not a new TechnologySignals field.
 */
const TELEGRAPH_DIFFUSION_BONUS_MAX = 0.5;

/** Radio and electronic communication extend the telegraph-era diffusion gain. */
const RADIO_ELECTRONICS_DIFFUSION_BONUS_MAX = 0.5;

export function prerequisitesMet(def: TechnologyDefinition, stageOf: (id: string) => TechnologyStage): boolean {
  return def.prerequisites.every(id => isTechnologyStageAtLeast(stageOf(id), "adopted"));
}

function heldLongEnough(
  startYear: number | undefined,
  requiredYears: number | undefined,
  year: number,
  reproducibilityFactor = 1
): boolean {
  if (!requiredYears) return true;
  if (startYear === undefined) return false;
  const effectiveSpeed = Math.max(0.05, getTechnologyDevelopmentSpeed() * reproducibilityFactor);
  const waitYears = Math.floor(requiredYears / effectiveSpeed / getTechnologyRequirementEase() + 1e-9);
  return year - startYear >= waitYears;
}

export function advanceStage(
  entry: TechnologyProgress,
  def: TechnologyDefinition,
  signals: TechnologySignals,
  year: number,
  stageOf: (id: string) => TechnologyStage,
  hintKnowledgeRatios = false,
  reproducibilityFactor = 1
): TechnologyStage {
  let stage = entry.stage;
  const waits = def.minimumYearsAtPreviousStage;

  // Same year may climb locked → known → demonstrated → adopted when signals are strong
  // and the definition does not require time-in-stage. Hints never apply past known.
  if (technologyStageRank(stage) < 1 && thresholdsMet(def.known, signals, { hintKnowledgeRatios })) {
    stage = "known";
    entry.discoveredYear = entry.discoveredYear ?? year;
  }
  if (
    technologyStageRank(stage) === 1 &&
    heldLongEnough(entry.discoveredYear, waits?.demonstrated, year, reproducibilityFactor) &&
    thresholdsMet(def.demonstrated, signals)
  ) {
    stage = "demonstrated";
    entry.demonstratedYear = entry.demonstratedYear ?? year;
  }
  if (
    technologyStageRank(stage) === 2 &&
    heldLongEnough(entry.demonstratedYear, waits?.adopted, year, reproducibilityFactor) &&
    thresholdsMet(def.adopted, signals)
  ) {
    stage = "adopted";
    entry.adoptedYear = entry.adoptedYear ?? year;
    entry.diffusion = Math.max(entry.diffusion || 0, 0);
  }
  if (stage === "adopted") {
    // docs/plan/electric-power-and-telegraph.md §3.12. Same host-internal special-case pattern as
    // GUNPOWDER_ERA2_TECHNOLOGY_IDS (periodStartStages.ts): a direct reference to one technology id inside this
    // otherwise-generic function, rather than a new TechnologySignals field.
    const telegraphBonus = isTechnologyStageAtLeast(stageOf("electricTelegraph"), "adopted")
      ? TELEGRAPH_DIFFUSION_BONUS_MAX
      : 0;
    const radioBonus = isTechnologyStageAtLeast(stageOf("radioAndElectronics"), "adopted")
      ? RADIO_ELECTRONICS_DIFFUSION_BONUS_MAX
      : 0;
    entry.diffusion = Math.min(
      1,
      (entry.diffusion || 0) +
        DIFFUSION_ANNUAL_GAIN *
          getTechnologyDevelopmentSpeed() *
          reproducibilityFactor *
          (1 + telegraphBonus + radioBonus)
    );
    if (entry.diffusion >= 1) stage = "diffused";
  }
  if (stage === "diffused") {
    entry.diffusion = 1;
  }

  entry.stage = stage;
  return stage;
}
