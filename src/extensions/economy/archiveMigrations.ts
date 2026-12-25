import type { AnnualGateKey } from "./context/annualGates";
import type { MarketClaims, MarketTreasury } from "./generators/marketTypes";

/**
 * Schema of the Economy slice (`simulation.extensions.economy`) in a `.fmg` archive, and the
 * migrations that bring an older slice to it (docs/plan/load-migration.md §4.3). They run on the
 * decoded slice before validation and before `world.replace`, so Economy code reads the current
 * shape only. A `.map` and an archive saved before slices carried a version count as version 1.
 *
 * The version 2 section stays shape-detected: a `.map` exported by current code is also read as
 * version 1, so each step must leave a current slice as it is.
 */
export const ECONOMY_SLICE_SCHEMA_VERSION = 2;

export function migrateEconomySlice(fromVersion: number, value: unknown): unknown {
  if (!isRecord(value)) return value;
  if (fromVersion < 2) {
    migrateLegacyAnnualGateYears(value);
    if (Array.isArray(value.markets)) {
      for (const market of value.markets) {
        if (isRecord(market) && isRecord(market.marketTreasury))
          migrateLegacyClaims(market.marketTreasury as unknown as MarketTreasury);
      }
    }
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Legacy slice field → durable registry key. Kept only for the save migration, so gates
 * introduced after T2 (which never had a pre-registry slice field) have no entry here.
 */
const LEGACY_GATE_FIELDS: Readonly<Partial<Record<AnnualGateKey, string>>> = {
  settlementDevelopment: "settlementDevelopmentLastEvaluatedYear",
  agTech: "agTechLastSettledYear",
  industrialTech: "industrialTechLastSettledYear",
  guildKnowledge: "guildKnowledgeLastSettledYear",
  guildChapters: "guildChaptersLastSettledYear",
  academyKnowledge: "academyKnowledgeLastSettledYear",
  stateSecret: "stateSecretLastSettledYear",
  martialDiscipline: "martialDisciplineLastSettledYear",
  martialIndividualMastery: "martialIndividualMasteryLastSettledYear",
  guildSuccession: "guildSuccessionLastSettledYear",
  burgTreasury: "burgTreasuryLastSettledYear",
  innFacilities: "innFacilitiesLastSettledYear",
  urbanWater: "urbanWaterLastSettledYear",
  regionalWaterSchemes: "regionalWaterSchemesLastSettledYear",
  steamInstallations: "steamInstallationsLastSettledYear",
  apothecaryWorkshops: "apothecaryWorkshopsLastSettledYear",
  experimentalWorkshops: "experimentalWorkshopsLastSettledYear",
  hospitalInstallations: "hospitalInstallationsLastSettledYear",
  acidPlants: "acidPlantsLastSettledYear",
  chlorinePlants: "chlorinePlantsLastSettledYear",
  phosphateFertilizerPlants: "phosphateFertilizerPlantsLastSettledYear",
  steelConverterPlants: "steelConverterPlantsLastSettledYear",
  fertilizerInvestment: "fertilizerInvestmentLastSettledYear",
  syntheticAmmoniaPlants: "syntheticAmmoniaPlantsLastSettledYear",
  nitrogenFertilizerInvestment: "nitrogenFertilizerInvestmentLastSettledYear",
  potashFertilizerInvestment: "potashFertilizerInvestmentLastSettledYear",
  powerStations: "powerStationsLastSettledYear",
  gasPowerStations: "gasPowerStationsLastSettledYear",
  telegraphLines: "telegraphLinesLastSettledYear",
  electrolysisPlants: "electrolysisPlantsLastSettledYear",
  chlorAlkaliPlants: "chlorAlkaliPlantsLastSettledYear",
  mercuryPlants: "mercuryPlantsLastSettledYear",
  oilRefineryPlants: "oilRefineryPlantsLastSettledYear",
  lngPlants: "lngPlantsLastSettledYear",
  coldStorageDepots: "coldStorageDepotsLastSettledYear",
  powerGridInvestment: "powerGridInvestmentLastSettledYear",
  dams: "damsLastSettledYear",
  levees: "leveesLastSettledYear",
  faunaPopulation: "faunaPopulationLastSettledYear",
  greatLibrary: "greatLibraryLastSettledYear",
  climateDisasters: "climateDisastersLastSettledYear"
};

/**
 * Migrates a pre-T2 Economy slice in place (docs/plan/economy-coupling-audit.md T2). Existing
 * registry entries win and all legacy fields are removed after being considered.
 */
export function migrateLegacyAnnualGateYears(slice: Record<string, unknown>): boolean {
  const existing = slice.annualGateYears;
  const years: Record<string, number> = isRecord(existing) ? (existing as Record<string, number>) : {};
  let changed = !isRecord(existing);

  for (const [key, legacyField] of Object.entries(LEGACY_GATE_FIELDS) as [AnnualGateKey, string][]) {
    if (!legacyField) continue;
    const legacyYear = slice[legacyField];
    if (typeof legacyYear === "number" && Number.isFinite(legacyYear) && years[key] === undefined) {
      years[key] = legacyYear;
      changed = true;
    }
    if (legacyField in slice) {
      delete slice[legacyField];
      changed = true;
    }
  }

  if (changed || !isRecord(existing)) slice.annualGateYears = years;
  return changed;
}

/** Where saves from before MarketClaims held each claim on the MarketTreasury. */
const LEGACY_FIELDS = {
  ruralGrainPayable: "ruralGrain",
  titheGrainPayable: "titheGrain",
  ruralHayPayable: "ruralHay",
  ruralGoodsPayable: "ruralGoods",
  craftPayables: "craft",
  saltPayables: "salt",
  tradePayables: "trade",
  grainTradePayables: "grainTrade",
  ruralSaltReceivable: "ruralSaltReceivable"
} as const satisfies Record<string, keyof MarketClaims>;

/**
 * Moves a save's claims from the separate MarketTreasury fields into `claims` (marketClaims.ts). A treasury without the
 * old fields is left as it is. An unpaid farmgate grain credit of 0 is not kept: it reads as 0 when absent.
 */
export function migrateLegacyClaims(treasury: MarketTreasury): void {
  const legacy = treasury as unknown as Record<string, unknown>;
  for (const [field, kind] of Object.entries(LEGACY_FIELDS)) {
    if (!(field in legacy)) continue;
    const value = legacy[field];
    delete legacy[field];
    if (value === undefined || (kind === "ruralGrain" && value === 0) || treasury.claims?.[kind] !== undefined)
      continue;
    treasury.claims ??= {};
    (treasury.claims as Record<string, unknown>)[kind] = value;
  }
}
