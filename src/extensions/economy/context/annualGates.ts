/**
 * Calendar-year gates shared by Economy's annual settlers.
 *
 * A single persisted record replaces the former collection of one-off
 * `<system>LastSettledYear` fields. The registry is deliberately calendar based:
 * `SimulationCadence` counts ticks, while a tick may span an arbitrary number of
 * days or years.
 *
 * docs/plan/economy-coupling-audit.md T2.
 */

import { getEconomySlice, getSimulationYear, registerContextFallbackReset } from "./economyApi";

export const ANNUAL_GATE = {
  settlementDevelopment: "settlementDevelopment",
  agTech: "agTech",
  industrialTech: "industrialTech",
  guildKnowledge: "guildKnowledge",
  guildChapters: "guildChapters",
  academyKnowledge: "academyKnowledge",
  stateSecret: "stateSecret",
  martialDiscipline: "martialDiscipline",
  martialIndividualMastery: "martialIndividualMastery",
  fortificationMastery: "fortificationMastery",
  guildSuccession: "guildSuccession",
  burgTreasury: "burgTreasury",
  innFacilities: "innFacilities",
  urbanWater: "urbanWater",
  regionalWaterSchemes: "regionalWaterSchemes",
  steamInstallations: "steamInstallations",
  apothecaryWorkshops: "apothecaryWorkshops",
  experimentalWorkshops: "experimentalWorkshops",
  hospitalInstallations: "hospitalInstallations",
  acidPlants: "acidPlants",
  chlorinePlants: "chlorinePlants",
  phosphateFertilizerPlants: "phosphateFertilizerPlants",
  steelConverterPlants: "steelConverterPlants",
  fertilizerInvestment: "fertilizerInvestment",
  syntheticAmmoniaPlants: "syntheticAmmoniaPlants",
  nitrogenFertilizerInvestment: "nitrogenFertilizerInvestment",
  potashFertilizerInvestment: "potashFertilizerInvestment",
  powerStations: "powerStations",
  gasPowerStations: "gasPowerStations",
  telegraphLines: "telegraphLines",
  electrolysisPlants: "electrolysisPlants",
  chlorAlkaliPlants: "chlorAlkaliPlants",
  mercuryPlants: "mercuryPlants",
  mercurialTherapySupply: "mercurialTherapySupply",
  oilRefineryPlants: "oilRefineryPlants",
  lngPlants: "lngPlants",
  coldStorageDepots: "coldStorageDepots",
  powerGridInvestment: "powerGridInvestment",
  dams: "dams",
  levees: "levees",
  faunaPopulation: "faunaPopulation",
  livestockProgress: "livestockProgress",
  woolHerdBalance: "woolHerdBalance",
  greatLibrary: "greatLibrary",
  climateDisasters: "climateDisasters",
  publicWorks: "publicWorks"
} as const;

export type AnnualGateKey = (typeof ANNUAL_GATE)[keyof typeof ANNUAL_GATE];
type AnnualGateYears = Record<string, number>;

let fallbackGateYears: AnnualGateYears = {};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getPersistedGateYears(): AnnualGateYears | null {
  const slice = getEconomySlice();
  if (!slice) return null;
  // Older slices' per-system year fields were moved here on load (economy/archiveMigrations.ts).
  if (!isRecord(slice.annualGateYears)) slice.annualGateYears = {};
  return slice.annualGateYears as AnnualGateYears;
}

export function getAnnualGateYear(key: string): number | null {
  const years = getPersistedGateYears() ?? fallbackGateYears;
  const year = years[key];
  return typeof year === "number" && Number.isFinite(year) ? year : null;
}

export function setAnnualGateYear(key: string, year: number): void {
  if (!Number.isFinite(year)) throw new Error(`Annual gate ${key} must be a finite year`);
  const years = getPersistedGateYears();
  if (years) years[key] = year;
  else fallbackGateYears[key] = year;
}

export function clearAnnualGateYear(key: string): void {
  const years = getPersistedGateYears();
  if (years) delete years[key];
  else delete fallbackGateYears[key];
}

/**
 * Claims the current calendar year for `key` and, when provided, runs the callback once.
 *
 * Settlers that need to return a richer result use the no-callback form as their guard;
 * simple callers can keep their complete annual body in `run`.
 */
export function settleAnnualOnce(key: string, run?: () => void): boolean {
  const year = getSimulationYear();
  if (getAnnualGateYear(key) === year) return false;
  setAnnualGateYear(key, year);
  run?.();
  return true;
}

registerContextFallbackReset(() => {
  fallbackGateYears = {};
});
