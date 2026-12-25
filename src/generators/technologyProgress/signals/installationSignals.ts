import { asNumber, asStockArray, burgStateId } from "../sliceReaders";
import type { NumericSignalKey, SignalMap } from "./signalTypes";

/**
 * The installations of the Economy slice that technologies count. An installation with `years` keeps its documented
 * runs on itself; the years of the others come from their ChemistryTrial (chemistryPracticeSignals.ts).
 */
const INSTALLATIONS: ReadonlyArray<{ slice: string; count: NumericSignalKey; years?: NumericSignalKey }> = [
  { slice: "hospitalInstallations", count: "hospitalInstallations", years: "hospitalTrialYears" },
  // docs/plan/modern-steelmaking-and-high-pressure-apparatus.md §3.3.
  { slice: "steelConverterPlants", count: "modernSteelmakingInstallations", years: "modernSteelmakingTrialYears" },
  // docs/plan/electric-power-and-telegraph.md §3.3.
  { slice: "powerStations", count: "powerStationInstallations", years: "powerStationTrialYears" },
  // docs/plan/electric-power-and-telegraph.md §3.3.
  { slice: "telegraphLines", count: "telegraphLineInstallations", years: "telegraphLineTrialYears" },
  // docs/plan/electrolytic-industry-vertical-slice.md §3.5.
  { slice: "electrolysisPlants", count: "electrolysisPlantInstallations", years: "electrolysisPlantTrialYears" },
  { slice: "acidPlants", count: "acidPlantInstallations" },
  // docs/plan/cinnabar-mercury-vertical-slice.md §3.4.
  { slice: "mercuryPlants", count: "mercuryPlantInstallations" },
  // docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.4.
  { slice: "oilRefineryPlants", count: "oilRefineryInstallations" },
  // docs/plan/natural-gas-lng-power-generation.md §3.4.
  { slice: "lngPlants", count: "lngPlantInstallations" },
  // docs/plan/natural-gas-lng-power-generation.md §3.4.
  { slice: "gasPowerStations", count: "gasPowerStationInstallations", years: "gasPowerStationTrialYears" },
  // docs/plan/mechanical-refrigeration-and-cold-chain.md §3.2.
  { slice: "coldStorageDepots", count: "coldStorageDepotInstallations", years: "coldStorageDepotTrialYears" },
  // docs/plan/phosphate-fertilizer-vertical-slice.md §3.6.
  { slice: "phosphateFertilizerPlants", count: "phosphateFertilizerPlantCount" },
  // docs/plan/synthetic-ammonia-vertical-slice.md §3.5.
  { slice: "syntheticAmmoniaPlants", count: "syntheticAmmoniaInstallations" }
];

/** Working installations of each state with the longest record among them, and its best experiment record. */
export function applyInstallationSignals(map: SignalMap, economy: Record<string, unknown>): void {
  for (const { slice, count, years } of INSTALLATIONS) {
    for (const installation of asStockArray(economy[slice])) {
      if (installation.active === false) continue;
      const stateId = asNumber(installation.stateId) || burgStateId(asNumber(installation.burgId));
      const signals = map.get(stateId);
      if (!signals) continue;
      signals[count] += 1;
      if (years) signals[years] = Math.max(signals[years], asNumber(installation.documentedRuns));
    }
  }

  for (const workshop of asStockArray(economy.experimentalWorkshops)) {
    if (workshop.active === false) continue;
    const stateId = asNumber(workshop.sponsorStateId) || burgStateId(asNumber(workshop.burgId));
    const signals = map.get(stateId);
    if (signals) signals.experimentRecord = Math.max(signals.experimentRecord, asNumber(workshop.experimentRecord));
  }
}
