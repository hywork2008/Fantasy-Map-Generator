import { asNumber, asStockArray, clamp01 } from "../sliceReaders";
import type { NumericSignalKey, SignalMap } from "./signalTypes";

/** The signal that counts the documented runs of each kind of running ChemistryTrial. */
const TRIAL_YEARS_SIGNAL: Readonly<Record<string, NumericSignalKey>> = {
  compounding: "apothecaryTrialYears",
  acidPlant: "acidPlantTrialYears",
  // docs/plan/phosphate-fertilizer-vertical-slice.md §3.6.
  phosphateFertilizerPlant: "phosphateFertilizerTrialYears",
  // docs/plan/synthetic-ammonia-vertical-slice.md §3.5.
  syntheticAmmoniaPlant: "syntheticAmmoniaTrialYears",
  // docs/plan/cinnabar-mercury-vertical-slice.md §3.4.
  mercuryPlant: "mercuryPlantTrialYears",
  // docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.4.
  oilRefineryPlant: "oilRefineryTrialYears",
  // docs/plan/natural-gas-lng-power-generation.md §3.4.
  lngPlant: "lngPlantTrialYears"
};

/** Practice kept by workshops, and the years of trials still running. */
export function applyChemistryPracticeSignals(map: SignalMap, economy: Record<string, unknown>): void {
  for (const record of asStockArray(economy.chemMedPracticeRecords)) {
    const signals = map.get(asNumber(record.stateId));
    if (!signals) continue;
    signals.labGlassPracticeYears = asNumber(record.labGlassPracticeYears);
    signals.pozzolanPractice = clamp01(asNumber(record.pozzolanPractice));
    signals.obsidianPractice = clamp01(asNumber(record.obsidianPractice));
  }

  for (const trial of asStockArray(economy.chemistryTrials)) {
    if (String(trial.status ?? "") !== "running") continue;
    const kind = String(trial.kind ?? "");
    const signals = map.get(asNumber(trial.stateId));
    if (!signals || !Object.hasOwn(TRIAL_YEARS_SIGNAL, kind)) continue;
    const key = TRIAL_YEARS_SIGNAL[kind];
    signals[key] = Math.max(signals[key], asNumber(trial.documentedRuns));
  }
}
