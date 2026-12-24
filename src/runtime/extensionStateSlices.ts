import type { ExtensionStateSlices, SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import { CHARACTERS_SLICE_SCHEMA_VERSION, migrateCharactersSlice } from "@/extensions/characters/archiveMigrations";
import { readReference, validateReference } from "@/extensions/characters/reference/model";
import { validateWorldRoster } from "@/extensions/characters/roster/model";
import { validateSpecializationProfile } from "@/extensions/characters/specializationValidation";
import { ECONOMY_SLICE_SCHEMA_VERSION, migrateEconomySlice } from "@/extensions/economy/archiveMigrations";
import { validatePersonalCash } from "@/extensions/economy/generators/personalCashLedger";
import { migrateNobilitySlice, NOBILITY_SLICE_SCHEMA_VERSION } from "@/extensions/nobility/archiveMigrations";
import {
  FOREST_ACCESS_POLICIES,
  GOVERNANCE_ACTION_IDS,
  JUSTICE_POLICIES,
  REBELLION_STAGES
} from "@/extensions/nobility/holdings/governanceTypes";
import {
  HOLDER_KINDS,
  HOLDING_DIGNITIES,
  HOLDING_OFFICES,
  HOLDING_TENURES
} from "@/extensions/nobility/holdings/types";
import { getTechnologyDefinition } from "@/generators/technologyDefinitions";
import type { CoreReference } from "./extensionArchiveTypes";
import {
  collectEntityReferences,
  type ExtensionStateSliceSpec,
  registerStateSliceSpec
} from "./extensionStateSliceRegistry";

type ExtensionSliceDefinition = {
  readonly extensionId: string;
  readonly legacyTarget: "pack" | "cells";
  readonly legacyField: string;
  readonly defaultValue: () => unknown;
};

type ExtensionEntitySliceDefinition = {
  readonly extensionId: string;
  readonly legacyTarget: "burgs" | "states";
  readonly legacyField: string;
  readonly sliceField: string;
  readonly defaultValue: () => unknown;
};

/**
 * Machine-readable ownership inventory for extension fields that historically
 * augmented `PackedGraph`. Extension code receives its historical property
 * through the adapter below while the storage itself lives in one named slice.
 */
export const EXTENSION_SLICE_DEFINITIONS: readonly ExtensionSliceDefinition[] = [
  { extensionId: "characters", legacyTarget: "pack", legacyField: "characters", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "goods", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "markets", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "deals", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "caravans", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "nextCaravanId", defaultValue: () => 0 },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "burgMarketLedgers", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "merchantOrganizations", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "strategicProcurementOrders", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "strategicGoodsPolicies", defaultValue: () => [] },
  {
    extensionId: "economy",
    legacyTarget: "pack",
    legacyField: "nextStrategicProcurementOrderId",
    defaultValue: () => 0
  },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "strategicLaborMarkets", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "mineralGeologicalProvinces", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "mineralDistricts", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "mineralDeposits", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "mineOperations", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "smelterOperations", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "mintLedgers", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "militaryResourceLedgers", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "tradeSecurityLedgers", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "metallurgAssetLedgers", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "metallurgWorkOrders", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "metallurgMaterialForecasts", defaultValue: () => [] },
  {
    extensionId: "economy",
    legacyTarget: "pack",
    legacyField: "nextMetallurgWorkOrderId",
    defaultValue: () => 0
  },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "innFacilities", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "pack", legacyField: "urbanWaterSystems", defaultValue: () => [] },
  { extensionId: "economy", legacyTarget: "cells", legacyField: "good", defaultValue: () => new Uint16Array() },
  { extensionId: "economy", legacyTarget: "cells", legacyField: "market", defaultValue: () => new Uint16Array() }
];

/** Extension fields historically augmented onto individual core entities. */
export const EXTENSION_ENTITY_SLICE_DEFINITIONS: readonly ExtensionEntitySliceDefinition[] = [
  {
    extensionId: "economy",
    legacyTarget: "burgs",
    legacyField: "production",
    sliceField: "productionByBurg",
    defaultValue: () => []
  },
  {
    extensionId: "nobility",
    legacyTarget: "states",
    legacyField: "rulerId",
    sliceField: "rulerIdByState",
    defaultValue: () => undefined
  },
  {
    extensionId: "nobility",
    legacyTarget: "states",
    legacyField: "conflictAuthorizations",
    sliceField: "conflictAuthorizationsByState",
    defaultValue: () => ({})
  }
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertRecord(value: unknown, name: string): asserts value is Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Archive ${name} must be a record`);
}

function assertArray(value: unknown, name: string): void {
  if (!Array.isArray(value)) throw new Error(`Archive ${name} must be an array`);
}

function assertNonNegativeInteger(value: unknown, name: string): void {
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new Error(`Archive ${name} must be a non-negative integer`);
  }
}

function assertPositiveInteger(value: unknown, name: string): void {
  if (!Number.isInteger(value) || (value as number) <= 0) {
    throw new Error(`Archive ${name} must be a positive integer`);
  }
}

function assertEntityKeyedRecord(value: unknown, entities: readonly unknown[], name: string): void {
  assertRecord(value, name);
  for (const [rawId] of Object.entries(value)) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 0 || String(id) !== rawId || !entities[id]) {
      throw new Error(`Archive ${name} references missing entity ${rawId}`);
    }
  }
}

function assertOptionalArrayField(slice: Record<string, unknown>, field: string, extensionId: string): void {
  if (slice[field] !== undefined) assertArray(slice[field], `simulation.extensions.${extensionId}.${field}`);
}

const INN_CLASSES = new Set(["wayside", "market", "waterside", "grand", "caravanserai"]);
const LODGING_STYLES = new Set(["medievalCentralEuropean", "highFantasy", "jrpg"]);

function validateInnFacilities(value: unknown, world: WorldContext): void {
  if (value === undefined) return;
  const name = "simulation.extensions.economy.innFacilities";
  if (!Array.isArray(value)) throw new Error(`Archive ${name} must be an array`);
  for (const [index, facility] of value.entries()) {
    const entryName = `${name}[${index}]`;
    assertRecord(facility, entryName);
    const burgId = facility.burgId;
    const resolvedBurgId = typeof burgId === "number" ? burgId : -1;
    if (!Number.isInteger(resolvedBurgId) || resolvedBurgId <= 0 || !world.pack.burgs[resolvedBurgId]) {
      throw new Error(`${entryName}.burgId must reference an existing burg`);
    }
    if (typeof facility.innClass !== "string" || !INN_CLASSES.has(facility.innClass)) {
      throw new Error(`${entryName}.innClass is invalid`);
    }
    for (const field of ["buildingCount", "privateRooms", "sharedBeds", "privateBeds", "commonSeats", "stableSpaces"]) {
      assertNonNegativeInteger(facility[field], `${entryName}.${field}`);
    }
    if ((facility.buildingCount as number) < 1) {
      throw new Error(`${entryName}.buildingCount must be at least 1`);
    }
    if (
      typeof facility.condition !== "number" ||
      !Number.isFinite(facility.condition) ||
      facility.condition < 0 ||
      facility.condition > 1
    ) {
      throw new Error(`${entryName}.condition must be a finite number from 0 to 1`);
    }
  }
}

function assertUnitInterval(value: unknown, name: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${name} must be a finite number from 0 to 1`);
  }
}

function validateUrbanWaterSystems(value: unknown, world: WorldContext): void {
  if (value === undefined) return;
  const name = "simulation.extensions.economy.urbanWaterSystems";
  if (!Array.isArray(value)) throw new Error(`Archive ${name} must be an array`);
  const seenBurgIds = new Set<number>();
  for (const [index, system] of value.entries()) {
    const entryName = `${name}[${index}]`;
    assertRecord(system, entryName);
    const burgId = typeof system.burgId === "number" ? system.burgId : -1;
    if (!Number.isInteger(burgId) || burgId <= 0 || !world.pack.burgs[burgId]) {
      throw new Error(`${entryName}.burgId must reference an existing burg`);
    }
    if (seenBurgIds.has(burgId)) throw new Error(`${entryName}.burgId is duplicated`);
    seenBurgIds.add(burgId);
    const tier = system.tier;
    if (!Number.isInteger(tier) || (tier as number) < 0 || (tier as number) > 5) {
      throw new Error(`${entryName}.tier must be an integer from 0 to 5`);
    }
    for (const field of [
      "drinkingWaterSecurity",
      "serviceWaterCapacity",
      "irrigationCapacity",
      "stormwaterDrainageCapacity",
      "wastewaterCapacity",
      "maintenanceCondition",
      "sanitationBurden",
      "waterContamination",
      "floodExposure",
      "muddiness",
      "odor",
      "stormwaterDemand",
      "wastewaterDemand"
    ]) {
      assertUnitInterval(system[field], `${entryName}.${field}`);
    }
    // Phase 2–3 fields — optional on older archives; when present they must be valid.
    for (const field of [
      "clogging",
      "upgradeProgress",
      "demandUrgency",
      "lastMaintenanceCoverage",
      "connectionPermitCoverage",
      "cleaningTaxRate",
      "dischargeRegulation",
      "organicStreetLoad",
      "compostingEfficiency",
      "pigToiletPractice",
      "upstreamPollutionImport",
      "downstreamPollutionExport",
      "healthPressure",
      "waterLifting",
      "municipalSanitation",
      "sanitaryEngineering",
      "pollutionDiplomaticStrain"
    ]) {
      if (system[field] !== undefined) assertUnitInterval(system[field], `${entryName}.${field}`);
    }
    for (const field of [
      "lastMaintenanceSpend",
      "lastConstructionSpend",
      "lastCleaningTaxRevenue",
      "lastPollutionCompensationPaid",
      "lastPollutionCompensationReceived"
    ]) {
      if (system[field] === undefined) continue;
      if (
        typeof system[field] !== "number" ||
        !Number.isFinite(system[field] as number) ||
        (system[field] as number) < 0
      ) {
        throw new Error(`${entryName}.${field} must be a finite non-negative number`);
      }
    }
    if (system.activeProject !== undefined && system.activeProject !== null) {
      if (
        typeof system.activeProject !== "string" ||
        ![
          "openDitches",
          "stoneDrains",
          "coveredCulverts",
          "managedSewers",
          "sanitarySeparation",
          "waterLiftingWorks"
        ].includes(system.activeProject)
      ) {
        throw new Error(`${entryName}.activeProject is invalid`);
      }
    }
    if (system.primaryDemandSignal !== undefined && system.primaryDemandSignal !== null) {
      if (typeof system.primaryDemandSignal !== "string") {
        throw new Error(`${entryName}.primaryDemandSignal is invalid`);
      }
    }
    for (const field of ["hasUpstreamIntake", "hasDownstreamOutfall", "hasSeparateWastewaterRoute"]) {
      if (typeof system[field] !== "boolean") {
        throw new Error(`${entryName}.${field} must be a boolean`);
      }
    }
    if (system.localMixedIntakeOutfall !== undefined && typeof system.localMixedIntakeOutfall !== "boolean") {
      throw new Error(`${entryName}.localMixedIntakeOutfall must be a boolean`);
    }
  }
}

function validateInnConstructionOrders(value: unknown, world: WorldContext): void {
  if (value === undefined) return;
  const name = "simulation.extensions.economy.innConstructionOrders";
  if (!Array.isArray(value)) throw new Error(`Archive ${name} must be an array`);
  const seenKeys = new Set<string>();
  for (const [index, order] of value.entries()) {
    const entryName = `${name}[${index}]`;
    assertRecord(order, entryName);
    const burgId = typeof order.burgId === "number" ? order.burgId : -1;
    if (!Number.isInteger(burgId) || burgId <= 0 || !world.pack.burgs[burgId]) {
      throw new Error(`${entryName}.burgId must reference an existing burg`);
    }
    if (typeof order.innClass !== "string" || !INN_CLASSES.has(order.innClass)) {
      throw new Error(`${entryName}.innClass is invalid`);
    }
    const key = `${burgId}:${order.innClass}`;
    if (seenKeys.has(key)) throw new Error(`${entryName} duplicates an inn construction order for ${key}`);
    seenKeys.add(key);
    if (typeof order.startedYear !== "number" || !Number.isFinite(order.startedYear)) {
      throw new Error(`${entryName}.startedYear must be a finite number`);
    }
    for (const field of ["laborProgress", "woodAcquired", "masonryAcquired"]) {
      const valueAtField = order[field];
      if (typeof valueAtField !== "number" || !Number.isFinite(valueAtField) || valueAtField < 0) {
        throw new Error(`${entryName}.${field} must be a finite non-negative number`);
      }
    }
    if ((order.laborProgress as number) > 1) {
      throw new Error(`${entryName}.laborProgress must not exceed 1`);
    }
  }
}

function validateInnStayLedgers(value: unknown, world: WorldContext): void {
  if (value === undefined) return;
  const name = "simulation.extensions.economy.innStayLedgers";
  if (!Array.isArray(value)) throw new Error(`Archive ${name} must be an array`);
  const seenBurgIds = new Set<number>();
  for (const [index, ledger] of value.entries()) {
    const entryName = `${name}[${index}]`;
    assertRecord(ledger, entryName);
    const burgId = typeof ledger.burgId === "number" ? ledger.burgId : -1;
    if (!Number.isInteger(burgId) || burgId <= 0 || !world.pack.burgs[burgId]) {
      throw new Error(`${entryName}.burgId must reference an existing burg`);
    }
    if (seenBurgIds.has(burgId)) throw new Error(`${entryName}.burgId is duplicated`);
    seenBurgIds.add(burgId);
    if (
      typeof ledger.transientGuests !== "number" ||
      !Number.isFinite(ledger.transientGuests) ||
      ledger.transientGuests < 0
    ) {
      throw new Error(`${entryName}.transientGuests must be a finite non-negative number`);
    }
    if (!Array.isArray(ledger.temporaryLodgerCohorts)) {
      throw new Error(`${entryName}.temporaryLodgerCohorts must be an array`);
    }
    for (const [cohortIndex, cohort] of ledger.temporaryLodgerCohorts.entries()) {
      const cohortName = `${entryName}.temporaryLodgerCohorts[${cohortIndex}]`;
      assertRecord(cohort, cohortName);
      for (const field of ["maleAdults", "femaleAdults"]) {
        const count = cohort[field];
        if (typeof count !== "number" || !Number.isFinite(count) || count < 0) {
          throw new Error(`${cohortName}.${field} must be a finite non-negative number`);
        }
      }
      for (const field of ["originCell", "originState", "deadlineMonth"]) {
        if (!Number.isInteger(cohort[field])) throw new Error(`${cohortName}.${field} must be an integer`);
      }
    }
  }
}

function validateTechnologyHints(value: unknown): void {
  if (value === undefined) return;
  const name = "simulation.extensions.economy.technologyHints";
  if (!Array.isArray(value)) return;
  for (const [index, hint] of value.entries()) {
    const entryName = `${name}[${index}]`;
    assertRecord(hint, entryName);
    for (const field of ["firstEligibleYear", "expiresAfterYear"] as const) {
      const year = hint[field];
      if (!Number.isInteger(year)) {
        throw new Error(`${entryName}.${field} must be a finite integer`);
      }
    }
    if ((hint.expiresAfterYear as number) < (hint.firstEligibleYear as number)) {
      throw new Error(`${entryName}.expiresAfterYear must be >= firstEligibleYear`);
    }
  }
}

function validatePersonalTechnologyKnowledge(value: unknown): void {
  if (value === undefined) return;
  const name = "simulation.extensions.characters.personalTechnologyKnowledge";
  if (!isRecord(value)) throw new Error(`${name} must be a record`);
  for (const [key, knowledge] of Object.entries(value)) {
    if (!/^\d+$/.test(key)) {
      throw new Error(`${name} has invalid key ${key}`);
    }
    if (knowledge === "all") continue;
    if (!Array.isArray(knowledge) || !knowledge.every(id => typeof id === "string")) {
      throw new Error(`${name}.${key} must be "all" or an array of technology ids`);
    }
    for (const [index, id] of knowledge.entries()) {
      if (!getTechnologyDefinition(id)) {
        throw new Error(`${name}.${key}[${index}] references unknown technology ${id}`);
      }
    }
  }
}

function validateCharactersSlice(slice: Record<string, unknown>): void {
  if (slice.roster !== undefined) validateWorldRoster(slice.roster);
  assertOptionalArrayField(slice, "characters", "characters");
  if (slice.referenceGeneration !== undefined) validateReference(slice.referenceGeneration);
  if (slice.abilityPresetId !== undefined && typeof slice.abilityPresetId !== "string") {
    throw new Error("simulation.extensions.characters.abilityPresetId must be a string");
  }
  if (slice.allowedRaceKeys !== undefined) {
    assertArray(slice.allowedRaceKeys, "simulation.extensions.characters.allowedRaceKeys");
    if (!(slice.allowedRaceKeys as unknown[]).every(key => typeof key === "string")) {
      throw new Error("simulation.extensions.characters.allowedRaceKeys must contain only strings");
    }
  }
  validatePersonalTechnologyKnowledge(slice.personalTechnologyKnowledge);
  if (Array.isArray(slice.characters)) {
    for (const character of slice.characters) {
      if (isRecord(character)) validateSpecializationProfile(character.specializations);
    }
  }
}

/** `MineOperation.debugPin` (docs/plan/simulation-debug-commands.md §3.3): optional flags only. */
function validateMineDebugPins(mines: unknown): void {
  if (!Array.isArray(mines)) return;
  for (const [index, mine] of mines.entries()) {
    const pin = (mine as { debugPin?: unknown } | null)?.debugPin;
    if (pin === undefined) continue;
    if (
      typeof pin !== "object" ||
      pin === null ||
      Array.isArray(pin) ||
      Object.entries(pin).some(
        ([key, value]) => !["workers", "ignoreMarketPrice", "anchor"].includes(key) || typeof value !== "boolean"
      )
    ) {
      throw new Error(`Archive simulation.extensions.economy.mineOperations[${index}].debugPin is invalid`);
    }
  }
}

/** `debugPricePins` (docs/plan/simulation-debug-commands.md §5.5): absent unless a price was pinned. */
function validatePriceDebugPins(pins: unknown): void {
  if (pins === undefined) return;
  if (!Array.isArray(pins)) throw new Error("Archive simulation.extensions.economy.debugPricePins must be an array");
  for (const [index, pin] of pins.entries()) {
    const { marketId, goodId, price } = (pin ?? {}) as Record<string, unknown>;
    if (!Number.isInteger(marketId) || !Number.isInteger(goodId) || typeof price !== "number" || !(price >= 0))
      throw new Error(`Archive simulation.extensions.economy.debugPricePins[${index}] is invalid`);
  }
}

/** `debugTreasuryPins` (docs/plan/payment-verification-scenarios.md §11): absent unless a treasury was pinned. */
function validateTreasuryDebugPins(pins: unknown): void {
  if (pins === undefined) return;
  if (!Array.isArray(pins)) throw new Error("Archive simulation.extensions.economy.debugTreasuryPins must be an array");
  for (const [index, pin] of pins.entries()) {
    const { stateId, amount } = (pin ?? {}) as Record<string, unknown>;
    if (!Number.isInteger(stateId) || typeof amount !== "number" || !(amount >= 0))
      throw new Error(`Archive simulation.extensions.economy.debugTreasuryPins[${index}] is invalid`);
  }
}

const DEBUG_DISASTER_STAGES = ["calm", "watch", "active", "severe", "recovering"];
const DEBUG_DISASTER_KINDS = ["drought", "coldHarvest", "wetHarvest"];

/** `debugDisasterPins` (docs/plan/famine-relief-and-discontent.md §7): absent unless a disaster was forced. */
function validateDisasterDebugPins(pins: unknown): void {
  if (pins === undefined) return;
  if (!Array.isArray(pins)) throw new Error("Archive simulation.extensions.economy.debugDisasterPins must be an array");
  for (const [index, pin] of pins.entries()) {
    const { stateId, stage, shortfall, kind, once } = (pin ?? {}) as Record<string, unknown>;
    if (
      !Number.isInteger(stateId) ||
      !DEBUG_DISASTER_STAGES.includes(stage as string) ||
      typeof shortfall !== "number" ||
      !(shortfall >= 0 && shortfall < 1) ||
      !DEBUG_DISASTER_KINDS.includes(kind as string) ||
      (once !== undefined && typeof once !== "boolean")
    )
      throw new Error(`Archive simulation.extensions.economy.debugDisasterPins[${index}] is invalid`);
  }
}

function validateEconomySlice(slice: Record<string, unknown>, world: WorldContext): void {
  if (slice.personalCash !== undefined) validatePersonalCash(slice.personalCash);
  for (const field of [
    "goods",
    "markets",
    "deals",
    "caravans",
    "burgMarketLedgers",
    "merchantOrganizations",
    "strategicProcurementOrders",
    "strategicGoodsPolicies",
    "strategicLaborMarkets",
    "mineralGeologicalProvinces",
    "mineralDistricts",
    "mineralDeposits",
    "mineOperations",
    "smelterOperations",
    "mintLedgers",
    "militaryResourceLedgers",
    "tradeSecurityLedgers",
    "metallurgAssetLedgers",
    "metallurgWorkOrders",
    "metallurgMaterialForecasts",
    "guildChapters",
    "individualSkills",
    // Threat cull hire board (docs/plan/player-threat-cull-jobs.md PR-2) — stricter than
    // construction hire arrays, which remain unvalidated opaque fields.
    "cullJobPostings",
    "cullHireApplications",
    "cullActiveContracts",
    // Escort (護衛) job board — all culture sets.
    "escortJobPostings",
    "escortHireApplications",
    "escortActiveContracts",
    "experimentalWorkshops",
    "apothecaryWorkshops",
    "chemistryTrials",
    "hospitalInstallations",
    "acidPlants",
    "phosphateFertilizerPlants",
    "steelConverterPlants",
    "syntheticAmmoniaPlants",
    // docs/plan/electric-power-and-telegraph.md §3.9.
    "powerStations",
    "telegraphLines",
    // docs/plan/dam-flood-control-and-hydropower.md §3.
    "damSites",
    "dams",
    // docs/plan/river-levee-and-flood-damage.md §3.
    "leveeSites",
    "levees",
    // docs/plan/electrolytic-industry-vertical-slice.md §3.7.
    "electrolysisPlants",
    // docs/plan/chlor-alkali-electrolysis-vertical-slice.md §3.7.
    "chlorAlkaliPlants",
    // docs/plan/cinnabar-mercury-vertical-slice.md §3.7.
    "mercuryPlants",
    // docs/plan/technology-tree-and-erroneous-knowledge.md §6.3 Phase 4.
    "mercurialTherapySupply",
    // docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.7.
    "oilRefineryPlants",
    // docs/plan/natural-gas-lng-power-generation.md §3.8-3.9.
    "lngPlants",
    "gasPowerStations",
    // docs/plan/mechanical-refrigeration-and-cold-chain.md §3.5.
    "coldStorageDepots",
    // docs/plan/modern-urban-water-treatment-and-governance.md §9, §14 Phase 3.
    "regionalWaterSchemes",
    "chemMedPracticeRecords",
    "medicalCareReliefByBurg",
    // Player technology-bias SoT (docs/plan/player-character-technology-bias.md PR-1).
    // steamPumpTrials remain optional/opaque.
    "researchHireApplications",
    "researchNamedSeats",
    "researchInstructMissions",
    "instructionResidues",
    "technologyHints",
    "patronageDeposits"
  ]) {
    assertOptionalArrayField(slice, field, "economy");
  }
  validateTechnologyHints(slice.technologyHints);
  validateMineDebugPins(slice.mineOperations);
  validatePriceDebugPins(slice.debugPricePins);
  validateTreasuryDebugPins(slice.debugTreasuryPins);
  validateDisasterDebugPins(slice.debugDisasterPins);
  if (slice.cullCooldowns !== undefined) {
    if (typeof slice.cullCooldowns !== "object" || slice.cullCooldowns === null || Array.isArray(slice.cullCooldowns)) {
      throw new Error("Archive simulation.extensions.economy.cullCooldowns must be a record");
    }
    for (const [key, value] of Object.entries(slice.cullCooldowns as Record<string, unknown>)) {
      if (!/^\d+$/.test(key)) {
        throw new Error(`Archive simulation.extensions.economy.cullCooldowns has invalid key ${key}`);
      }
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`Archive simulation.extensions.economy.cullCooldowns.${key} must be a finite number`);
      }
    }
  }
  if (slice.escortCooldowns !== undefined) {
    if (
      typeof slice.escortCooldowns !== "object" ||
      slice.escortCooldowns === null ||
      Array.isArray(slice.escortCooldowns)
    ) {
      throw new Error("Archive simulation.extensions.economy.escortCooldowns must be a record");
    }
    for (const [key, value] of Object.entries(slice.escortCooldowns as Record<string, unknown>)) {
      if (!/^\d+$/.test(key)) {
        throw new Error(`Archive simulation.extensions.economy.escortCooldowns has invalid key ${key}`);
      }
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`Archive simulation.extensions.economy.escortCooldowns.${key} must be a finite number`);
      }
    }
  }
  validateInnFacilities(slice.innFacilities, world);
  validateInnConstructionOrders(slice.innConstructionOrders, world);
  validateInnStayLedgers(slice.innStayLedgers, world);
  validateUrbanWaterSystems(slice.urbanWaterSystems, world);
  if (slice.lodgingStyle !== undefined) {
    if (typeof slice.lodgingStyle !== "string" || !LODGING_STYLES.has(slice.lodgingStyle)) {
      throw new Error("Archive simulation.extensions.economy.lodgingStyle is invalid");
    }
  }
  if (slice.annualGateYears !== undefined) {
    if (
      typeof slice.annualGateYears !== "object" ||
      slice.annualGateYears === null ||
      Array.isArray(slice.annualGateYears)
    ) {
      throw new Error("Archive simulation.extensions.economy.annualGateYears must be a record");
    }
    for (const [key, year] of Object.entries(slice.annualGateYears as Record<string, unknown>)) {
      if (!key || typeof year !== "number" || !Number.isFinite(year)) {
        throw new Error(`Archive simulation.extensions.economy.annualGateYears.${key} must be a finite number`);
      }
    }
  }
  if (slice.cadencePhases !== undefined) {
    const phases = slice.cadencePhases;
    if (typeof phases !== "object" || phases === null || Array.isArray(phases)) {
      throw new Error("Archive simulation.extensions.economy.cadencePhases must be a record");
    }
    for (const [key, value] of Object.entries(phases as Record<string, unknown>)) {
      if (!key || typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new Error(
          `Archive simulation.extensions.economy.cadencePhases.${key} must be a finite non-negative number`
        );
      }
    }
  }
  if (slice.smelterOreDemand !== undefined) {
    const demand = slice.smelterOreDemand;
    if (typeof demand !== "object" || demand === null || Array.isArray(demand)) {
      throw new Error("Archive simulation.extensions.economy.smelterOreDemand must be a record");
    }
    for (const [marketId, byGood] of Object.entries(demand as Record<string, unknown>)) {
      if (typeof byGood !== "object" || byGood === null || !Object.values(byGood).every(Array.isArray)) {
        throw new Error(
          `Archive simulation.extensions.economy.smelterOreDemand.${marketId} must list the furnaces' bids by good`
        );
      }
    }
  }
  if (slice.navyWagesOwed !== undefined) {
    const owed = slice.navyWagesOwed;
    if (typeof owed !== "object" || owed === null || Array.isArray(owed)) {
      throw new Error("Archive simulation.extensions.economy.navyWagesOwed must be a record");
    }
    for (const [key, value] of Object.entries(owed as Record<string, unknown>)) {
      if (!/^\d+:\d+$/.test(key) || typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new Error(
          `Archive simulation.extensions.economy.navyWagesOwed.${key} must be a finite non-negative number by "state:burg"`
        );
      }
    }
  }
  if (slice.innFacilitiesLastSettledYear !== undefined) {
    const year = slice.innFacilitiesLastSettledYear;
    if (typeof year !== "number" || !Number.isFinite(year)) {
      throw new Error("Archive simulation.extensions.economy.innFacilitiesLastSettledYear must be a finite number");
    }
  }
  if (slice.urbanWaterLastSettledYear !== undefined) {
    const year = slice.urbanWaterLastSettledYear;
    if (typeof year !== "number" || !Number.isFinite(year)) {
      throw new Error("Archive simulation.extensions.economy.urbanWaterLastSettledYear must be a finite number");
    }
  }
  if (slice.guildChaptersLastSettledYear !== undefined) {
    const year = slice.guildChaptersLastSettledYear;
    if (typeof year !== "number" || !Number.isFinite(year)) {
      throw new Error("Archive simulation.extensions.economy.guildChaptersLastSettledYear must be a finite number");
    }
  }
  for (const field of ["nextCaravanId", "nextStrategicProcurementOrderId"]) {
    if (slice[field] !== undefined) assertNonNegativeInteger(slice[field], `simulation.extensions.economy.${field}`);
  }
  const cellCount = world.pack.cells.i?.length;
  for (const field of ["good", "market"]) {
    const column = slice[field];
    if (column === undefined) continue;
    if (!(column instanceof Uint16Array)) {
      throw new Error(`Archive simulation.extensions.economy.${field} must be a Uint16Array`);
    }
    // Length 0 is the unallocated default from bindExtensionStateSlices when
    // economy has not generated cell columns yet (disabled extension / pre-gen).
    // Only non-empty columns must match pack topology.
    if (column.length === 0) continue;
    if (cellCount !== undefined && column.length !== cellCount) {
      throw new Error(
        `Archive simulation.extensions.economy.${field} has length ${column.length}; expected ${cellCount}`
      );
    }
  }
  if (slice.productionByBurg !== undefined) {
    assertEntityKeyedRecord(slice.productionByBurg, world.pack.burgs, "simulation.extensions.economy.productionByBurg");
    for (const [burgId, production] of Object.entries(slice.productionByBurg as Record<string, unknown>)) {
      assertArray(production, `simulation.extensions.economy.productionByBurg.${burgId}`);
    }
  }
}

function validateNobilitySlice(slice: Record<string, unknown>, world: WorldContext): void {
  for (const field of ["rulerIdByState", "conflictAuthorizationsByState"]) {
    const values = slice[field];
    if (values === undefined) continue;
    assertEntityKeyedRecord(values, world.pack.states, `simulation.extensions.nobility.${field}`);
    if (field === "rulerIdByState") {
      for (const [stateId, rulerId] of Object.entries(values as Record<string, unknown>)) {
        // Compatibility projection may materialise undefined slots for every state.
        if (rulerId === undefined) continue;
        assertNonNegativeInteger(rulerId, `simulation.extensions.nobility.rulerIdByState.${stateId}`);
      }
    }
  }
  if (slice.lastDemonReplenishmentYear !== undefined) {
    assertNonNegativeInteger(
      slice.lastDemonReplenishmentYear,
      "simulation.extensions.nobility.lastDemonReplenishmentYear"
    );
  }
  if (slice.voyageIntelBonus !== undefined) {
    assertRecord(slice.voyageIntelBonus, "simulation.extensions.nobility.voyageIntelBonus");
    for (const [key, amount] of Object.entries(slice.voyageIntelBonus as Record<string, unknown>)) {
      if (!/^\d+:\d+$/.test(key)) {
        throw new Error(`Archive simulation.extensions.nobility.voyageIntelBonus has invalid key ${key}`);
      }
      if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
        throw new Error(`Archive simulation.extensions.nobility.voyageIntelBonus.${key} must be a non-negative number`);
      }
    }
  }
  validateNobleHoldings(slice, world);
  validateHoldingGovernance(slice);
}

const GOVERNANCE_ACTION_SET = new Set<string>(GOVERNANCE_ACTION_IDS);

function assertFiniteInRange(value: unknown, min: number, max: number, name: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Archive ${name} must be a number in ${min}..${max}`);
  }
}

function validateHoldingGovernance(slice: Record<string, unknown>): void {
  if (slice.holdingGovernance === undefined) return;
  const name = "simulation.extensions.nobility.holdingGovernance";
  assertRecord(slice.holdingGovernance, name);
  for (const [key, entry] of Object.entries(slice.holdingGovernance)) {
    if (!/^\d+$/.test(key) || Number(key) <= 0) {
      throw new Error(`Archive ${name} has invalid key ${key}`);
    }
    const label = `${name}.${key}`;
    assertRecord(entry, label);
    assertPositiveInteger(entry.holdingId, `${label}.holdingId`);
    if (entry.holdingId !== Number(key)) {
      throw new Error(`Archive ${label}.holdingId must match key ${key}`);
    }
    assertFiniteInRange(entry.opinion, -100, 100, `${label}.opinion`);
    assertFiniteInRange(entry.customaryTrust, 0, 100, `${label}.customaryTrust`);
    assertFiniteInRange(entry.unrest, 0, 100, `${label}.unrest`);
    if (
      !Number.isInteger(entry.burdenCorvee) ||
      (entry.burdenCorvee as number) < 0 ||
      (entry.burdenCorvee as number) > 4
    ) {
      throw new Error(`Archive ${label}.burdenCorvee must be an integer 0..4`);
    }
    assertFiniteInRange(entry.customaryRentDelta, -0.08, 0.12, `${label}.customaryRentDelta`);
    if (
      entry.millMultureOverride !== null &&
      (typeof entry.millMultureOverride !== "number" ||
        !Number.isFinite(entry.millMultureOverride) ||
        entry.millMultureOverride <= 0 ||
        entry.millMultureOverride > 0.5)
    ) {
      throw new Error(`Archive ${label}.millMultureOverride must be null or in (0, 0.5]`);
    }
    assertHoldingMember(entry.forestAccessPolicy, FOREST_ACCESS_POLICIES, `${label}.forestAccessPolicy`);
    assertHoldingMember(entry.justicePolicy, JUSTICE_POLICIES, `${label}.justicePolicy`);
    if (
      typeof entry.granaryReserveWains !== "number" ||
      !Number.isFinite(entry.granaryReserveWains) ||
      entry.granaryReserveWains < 0
    ) {
      throw new Error(`Archive ${label}.granaryReserveWains must be a non-negative finite number`);
    }
    assertHoldingMember(entry.rebellionStage, REBELLION_STAGES, `${label}.rebellionStage`);
    assertNonNegativeInteger(entry.calmMonthsInStage, `${label}.calmMonthsInStage`);
    assertArray(entry.activeProjects, `${label}.activeProjects`);
    for (const [index, project] of (entry.activeProjects as unknown[]).entries()) {
      const pLabel = `${label}.activeProjects[${index}]`;
      assertRecord(project, pLabel);
      if (typeof project.id !== "string" || !project.id)
        throw new Error(`Archive ${pLabel}.id must be a non-empty string`);
      assertHoldingMember(project.actionId, GOVERNANCE_ACTION_IDS, `${pLabel}.actionId`);
      if (project.targetCellId !== undefined) assertNonNegativeInteger(project.targetCellId, `${pLabel}.targetCellId`);
      if (project.targetBurgId !== undefined) assertPositiveInteger(project.targetBurgId, `${pLabel}.targetBurgId`);
      if (project.laborMode !== "paid" && project.laborMode !== "corvee") {
        throw new Error(`Archive ${pLabel}.laborMode must be paid or corvee`);
      }
      assertNonNegativeInteger(project.remainingMonths, `${pLabel}.remainingMonths`);
      assertPositiveInteger(project.totalMonths, `${pLabel}.totalMonths`);
      if (typeof project.spentPurse !== "number" || !Number.isFinite(project.spentPurse) || project.spentPurse < 0) {
        throw new Error(`Archive ${pLabel}.spentPurse must be a non-negative finite number`);
      }
    }
    assertRecord(entry.cooldownUntilMonth, `${label}.cooldownUntilMonth`);
    for (const [actionId, untilMonth] of Object.entries(entry.cooldownUntilMonth)) {
      if (!GOVERNANCE_ACTION_SET.has(actionId)) {
        throw new Error(`Archive ${label}.cooldownUntilMonth has invalid action ${actionId}`);
      }
      if (untilMonth !== undefined) {
        assertNonNegativeInteger(untilMonth, `${label}.cooldownUntilMonth.${actionId}`);
      }
    }
    if (
      entry.lastDisasterReliefYear !== undefined &&
      (typeof entry.lastDisasterReliefYear !== "number" || !Number.isFinite(entry.lastDisasterReliefYear))
    ) {
      throw new Error(`Archive ${label}.lastDisasterReliefYear must be a finite number`);
    }
    if (entry.granaryReserveByGood !== undefined) {
      const gLabel = `${label}.granaryReserveByGood`;
      assertRecord(entry.granaryReserveByGood, gLabel);
      for (const [goodKey, units] of Object.entries(entry.granaryReserveByGood)) {
        if (!/^\d+$/.test(goodKey)) throw new Error(`Archive ${gLabel} has invalid good key ${goodKey}`);
        if (typeof units !== "number" || !Number.isFinite(units) || units < 0) {
          throw new Error(`Archive ${gLabel}.${goodKey} must be a non-negative finite number`);
        }
      }
    }
    if (
      entry.granaryReserveUnitCost !== undefined &&
      (typeof entry.granaryReserveUnitCost !== "number" ||
        !Number.isFinite(entry.granaryReserveUnitCost) ||
        entry.granaryReserveUnitCost < 0)
    ) {
      throw new Error(`Archive ${label}.granaryReserveUnitCost must be a non-negative finite number`);
    }
    if (
      entry.rentRemissionUntilYear !== undefined &&
      (typeof entry.rentRemissionUntilYear !== "number" || !Number.isFinite(entry.rentRemissionUntilYear))
    ) {
      throw new Error(`Archive ${label}.rentRemissionUntilYear must be a finite number`);
    }
    if (entry.cellInfrastructureFloors !== undefined) {
      const fLabel = `${label}.cellInfrastructureFloors`;
      assertRecord(entry.cellInfrastructureFloors, fLabel);
      for (const [cellKey, floor] of Object.entries(entry.cellInfrastructureFloors)) {
        if (!/^\d+$/.test(cellKey)) {
          throw new Error(`Archive ${fLabel} has invalid cell key ${cellKey}`);
        }
        assertRecord(floor, `${fLabel}.${cellKey}`);
        if (floor.floodProtection !== undefined) {
          assertFiniteInRange(floor.floodProtection, 0, 1, `${fLabel}.${cellKey}.floodProtection`);
        }
        if (floor.irrigationDevelopment !== undefined) {
          assertFiniteInRange(floor.irrigationDevelopment, 0, 1, `${fLabel}.${cellKey}.irrigationDevelopment`);
        }
        if (floor.irrigationConveyanceEfficiency !== undefined) {
          assertFiniteInRange(
            floor.irrigationConveyanceEfficiency,
            0,
            1,
            `${fLabel}.${cellKey}.irrigationConveyanceEfficiency`
          );
        }
        if (floor.fieldDrainage !== undefined) {
          assertFiniteInRange(floor.fieldDrainage, 0, 1, `${fLabel}.${cellKey}.fieldDrainage`);
        }
      }
    }
    if (entry.burgSanitationFloors !== undefined) {
      const sLabel = `${label}.burgSanitationFloors`;
      assertRecord(entry.burgSanitationFloors, sLabel);
      for (const [burgKey, floor] of Object.entries(entry.burgSanitationFloors)) {
        if (!/^\d+$/.test(burgKey) || Number(burgKey) <= 0) {
          throw new Error(`Archive ${sLabel} has invalid burg key ${burgKey}`);
        }
        assertFiniteInRange(floor, 0, 100, `${sLabel}.${burgKey}`);
      }
    }
    if (entry.taxRefusalMonths !== undefined) {
      assertNonNegativeInteger(entry.taxRefusalMonths, `${label}.taxRefusalMonths`);
    }
    if (entry.uprisingMonths !== undefined) {
      assertNonNegativeInteger(entry.uprisingMonths, `${label}.uprisingMonths`);
    }
    if (
      entry.charterLockedUntilYear !== undefined &&
      (typeof entry.charterLockedUntilYear !== "number" || !Number.isFinite(entry.charterLockedUntilYear))
    ) {
      throw new Error(`Archive ${label}.charterLockedUntilYear must be a finite number`);
    }
    if (entry.uprisingDamageApplied !== undefined && typeof entry.uprisingDamageApplied !== "boolean") {
      throw new Error(`Archive ${label}.uprisingDamageApplied must be a boolean`);
    }
  }
  validateDomainFeuds(slice);
  validateOutlawedHoldings(slice);
}

function validateOutlawedHoldings(slice: Record<string, unknown>): void {
  if (slice.outlawedUntilYearByHolding === undefined) return;
  const name = "simulation.extensions.nobility.outlawedUntilYearByHolding";
  assertRecord(slice.outlawedUntilYearByHolding, name);
  for (const [key, year] of Object.entries(slice.outlawedUntilYearByHolding)) {
    if (!/^[1-9]\d*$/.test(key)) throw new Error(`Archive ${name} key ${key} must be a holding id`);
    if (typeof year !== "number" || !Number.isFinite(year)) {
      throw new Error(`Archive ${name}.${key} must be a finite number`);
    }
  }
}

const DOMAIN_FEUD_MODES = ["formal_feud", "undeclared_raid"] as const;
const DOMAIN_FEUD_LEGAL_STATUSES = ["legal", "violation"] as const;
const CROWN_INTERVENTION_STAGES = ["none", "warned", "fined", "outlawed", "suppressed"] as const;

function validateDomainFeuds(slice: Record<string, unknown>): void {
  if (slice.domainFeuds === undefined) return;
  const name = "simulation.extensions.nobility.domainFeuds";
  assertArray(slice.domainFeuds, name);
  for (const [index, feud] of (slice.domainFeuds as unknown[]).entries()) {
    const label = `${name}[${index}]`;
    assertRecord(feud, label);
    if (typeof feud.id !== "string" || !feud.id) throw new Error(`Archive ${label}.id must be a non-empty string`);
    assertPositiveInteger(feud.stateId, `${label}.stateId`);
    assertPositiveInteger(feud.attackerHoldingId, `${label}.attackerHoldingId`);
    assertPositiveInteger(feud.defenderHoldingId, `${label}.defenderHoldingId`);
    assertHoldingMember(feud.mode, DOMAIN_FEUD_MODES, `${label}.mode`);
    assertHoldingMember(feud.legalStatus, DOMAIN_FEUD_LEGAL_STATUSES, `${label}.legalStatus`);
    assertNonNegativeInteger(feud.noticeRemainingDays, `${label}.noticeRemainingDays`);
    assertFiniteInRange(feud.warScore, -100, 100, `${label}.warScore`);
    if (typeof feud.plunderTotal !== "number" || !Number.isFinite(feud.plunderTotal) || feud.plunderTotal < 0) {
      throw new Error(`Archive ${label}.plunderTotal must be a non-negative finite number`);
    }
    assertHoldingMember(feud.crownInterventionStage, CROWN_INTERVENTION_STAGES, `${label}.crownInterventionStage`);
    if (
      feud.resolvedYear !== undefined &&
      (typeof feud.resolvedYear !== "number" || !Number.isFinite(feud.resolvedYear))
    ) {
      throw new Error(`Archive ${label}.resolvedYear must be a finite number`);
    }
  }
}

const GAELIC_PERIODS = new Set(["earlyMedieval", "highMedieval", "lateMedieval"]);

function assertHoldingMember(value: unknown, allowed: readonly string[], name: string): void {
  if (typeof value !== "string" || !allowed.includes(value)) {
    throw new Error(`Archive ${name} is invalid`);
  }
}

function validateNobleHoldings(slice: Record<string, unknown>, world: WorldContext): void {
  if (slice.holdings !== undefined) {
    const name = "simulation.extensions.nobility.holdings";
    assertArray(slice.holdings, name);
    const holdings = slice.holdings as unknown[];
    const ids = new Set<number>();
    const exclusiveCells = new Map<number, number>();
    const shareSums = new Map<number, number>();
    const cellCount = world.pack.cells?.i?.length ?? 0;
    for (const [index, raw] of holdings.entries()) {
      const label = `${name}[${index}]`;
      if (!isRecord(raw)) throw new Error(`Archive ${label} must be a record`);
      assertPositiveInteger(raw.id, `${label}.id`);
      if (ids.has(raw.id as number)) throw new Error(`Archive ${label}.id is duplicated`);
      ids.add(raw.id as number);
      assertPositiveInteger(raw.stateId, `${label}.stateId`);
      if (raw.dignity !== null) assertHoldingMember(raw.dignity, HOLDING_DIGNITIES, `${label}.dignity`);
      assertHoldingMember(raw.office, HOLDING_OFFICES, `${label}.office`);
      assertHoldingMember(raw.tenure, HOLDING_TENURES, `${label}.tenure`);
      assertHoldingMember(raw.holderKind, HOLDER_KINDS, `${label}.holderKind`);
      assertArray(raw.cellIds, `${label}.cellIds`);
      assertArray(raw.provinceIds, `${label}.provinceIds`);
      assertArray(raw.burgIds, `${label}.burgIds`);
      const retired = raw.retiredYear !== undefined;
      if (retired && (typeof raw.retiredYear !== "number" || !Number.isFinite(raw.retiredYear)))
        throw new Error(`Archive ${label}.retiredYear must be finite`);
      if (raw.holderSlotId !== undefined && typeof raw.holderSlotId !== "string")
        throw new Error(`Archive ${label}.holderSlotId must be a string`);
      const shares = raw.shares;
      const usesShares = shares !== undefined;
      if (usesShares) assertArray(shares, `${label}.shares`);
      for (const cellId of raw.cellIds as unknown[]) {
        assertNonNegativeInteger(cellId, `${label}.cellIds`);
        if (!retired && cellCount > 0 && (cellId as number) >= cellCount) {
          throw new Error(`Archive ${label}.cellIds references cell ${String(cellId)} outside 0..${cellCount - 1}`);
        }
        if (!usesShares && !retired) {
          const previous = exclusiveCells.get(cellId as number);
          if (previous !== undefined) {
            throw new Error(`Archive ${label}.cellIds overlaps cell ${String(cellId)} with holding ${previous}`);
          }
          exclusiveCells.set(cellId as number, raw.id as number);
        }
      }
      if (usesShares) {
        for (const [shareIndex, share] of (shares as unknown[]).entries()) {
          const shareName = `${label}.shares[${shareIndex}]`;
          if (!isRecord(share)) throw new Error(`Archive ${shareName} must be a record`);
          assertNonNegativeInteger(share.cellId, `${shareName}.cellId`);
          if (!retired && cellCount > 0 && (share.cellId as number) >= cellCount) {
            throw new Error(
              `Archive ${shareName}.cellId references cell ${String(share.cellId)} outside 0..${cellCount - 1}`
            );
          }
          assertNonNegativeInteger(share.basisPoints, `${shareName}.basisPoints`);
          if ((share.basisPoints as number) > 10_000) {
            throw new Error(`Archive ${shareName}.basisPoints must be at most 10000`);
          }
          if (!retired)
            shareSums.set(
              share.cellId as number,
              (shareSums.get(share.cellId as number) ?? 0) + (share.basisPoints as number)
            );
        }
      }
      for (const provinceId of raw.provinceIds as unknown[]) {
        assertNonNegativeInteger(provinceId, `${label}.provinceIds`);
      }
      for (const burgId of raw.burgIds as unknown[]) {
        assertNonNegativeInteger(burgId, `${label}.burgIds`);
      }
      assertNonNegativeInteger(raw.knightFees, `${label}.knightFees`);
      if (typeof raw.hereditary !== "boolean") throw new Error(`Archive ${label}.hereditary must be a boolean`);
      if (typeof raw.frontier !== "boolean") throw new Error(`Archive ${label}.frontier must be a boolean`);
      if (raw.seatName !== undefined && typeof raw.seatName !== "string") {
        throw new Error(`Archive ${label}.seatName must be a string`);
      }
      if (raw.seatBurgId !== undefined) assertNonNegativeInteger(raw.seatBurgId, `${label}.seatBurgId`);
      if (raw.holderCharacterId !== undefined)
        assertNonNegativeInteger(raw.holderCharacterId, `${label}.holderCharacterId`);
      if (raw.officeTitle !== undefined && typeof raw.officeTitle !== "string") {
        throw new Error(`Archive ${label}.officeTitle must be a string`);
      }
    }
    for (const [cellId, sum] of shareSums) {
      if (sum > 10_000 || (sum > 0 && exclusiveCells.has(cellId))) {
        throw new Error(`Archive ${name} basis points on cell ${cellId} sum to ${sum}; expected at most 10000`);
      }
    }
  }

  if (slice.gaelicPeriodByState !== undefined) {
    const name = "simulation.extensions.nobility.gaelicPeriodByState";
    assertRecord(slice.gaelicPeriodByState, name);
    for (const [key, value] of Object.entries(slice.gaelicPeriodByState)) {
      if (!/^\d+$/.test(key) || Number(key) <= 0) throw new Error(`Archive ${name} has invalid key ${key}`);
      if (typeof value !== "string" || !GAELIC_PERIODS.has(value)) {
        throw new Error(`Archive ${name}.${key} must be a medieval period`);
      }
    }
  }
}

function validateShipbuildingSlice(slice: Record<string, unknown>): void {
  if (slice.runtimeState === undefined) return;
  assertRecord(slice.runtimeState, "simulation.extensions.shipbuilding.runtimeState");
  const runtimeState = slice.runtimeState;
  for (const field of ["queues", "surplusQueues", "stateTechPoints", "completedHulls", "hulls"]) {
    assertRecord(runtimeState[field], `simulation.extensions.shipbuilding.runtimeState.${field}`);
  }
  assertNonNegativeInteger(runtimeState.nextHullId, "simulation.extensions.shipbuilding.runtimeState.nextHullId");
}

function collectEconomyCoreReferences(slice: Record<string, unknown>): readonly CoreReference[] {
  return [
    // The economy hands over a removed town's money before the removal (orphanedAssets.ts, a CoreRemovalHandler);
    // its production record stays under the removed town's id.
    ...collectEntityReferences(slice.productionByBurg, "burg", "orphan"),
    ...collectEntityReferences(slice.innFacilities, "burg", "orphan"),
    ...collectEntityReferences(slice.innConstructionOrders, "burg", "orphan"),
    ...collectEntityReferences(slice.innStayLedgers, "burg", "orphan"),
    ...collectEntityReferences(slice.urbanWaterSystems, "burg", "orphan"),
    ...collectEntityReferences(slice.strategicGoodsPolicies, "state", "orphan")
  ];
}

function collectNobilityCoreReferences(slice: Record<string, unknown>): readonly CoreReference[] {
  const refs: CoreReference[] = [];
  const seen = new Set<number>();
  const addState = (rawId: string): void => {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) return;
    seen.add(id);
    refs.push({ kind: "state", id, onDelete: "restrict" });
  };

  const rulers = isRecord(slice.rulerIdByState) ? slice.rulerIdByState : {};
  for (const [stateId, rulerId] of Object.entries(rulers)) {
    // Compatibility projection materialises undefined slots for every state.
    if (typeof rulerId === "number" && Number.isInteger(rulerId) && rulerId >= 0) addState(stateId);
  }

  const authorizations = isRecord(slice.conflictAuthorizationsByState) ? slice.conflictAuthorizationsByState : {};
  for (const [stateId, auth] of Object.entries(authorizations)) {
    if (isRecord(auth) && Object.keys(auth).length > 0) addState(stateId);
  }

  // Voyage intel is soft bonus data; orphan keys may remain after state delete.
  const voyageIntel = isRecord(slice.voyageIntelBonus) ? slice.voyageIntelBonus : {};
  for (const key of Object.keys(voyageIntel)) {
    const [observerRaw, targetRaw] = key.split(":");
    for (const raw of [observerRaw, targetRaw]) {
      const id = Number(raw);
      if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      refs.push({ kind: "state", id, onDelete: "orphan" });
    }
  }

  const holdings = Array.isArray(slice.holdings) ? slice.holdings : [];
  for (const raw of holdings) {
    if (!isRecord(raw) || typeof raw.stateId !== "number") continue;
    const id = raw.stateId;
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    refs.push({ kind: "state", id, onDelete: "orphan" });
  }

  return refs;
}

function collectShipbuildingCoreReferences(slice: Record<string, unknown>): readonly CoreReference[] {
  const runtimeState = isRecord(slice.runtimeState) ? slice.runtimeState : {};
  return [
    ...collectEntityReferences(runtimeState.queues, "burg", "orphan"),
    ...collectEntityReferences(runtimeState.stateTechPoints, "state", "orphan")
  ];
}

function identityMigrate(_fromVersion: number, value: unknown): unknown {
  return value;
}

const BUILTIN_STATE_SLICE_SPECS: readonly ExtensionStateSliceSpec[] = [
  {
    extensionId: "characters",
    schemaVersion: CHARACTERS_SLICE_SCHEMA_VERSION,
    defaultState: () => ({ characters: [] }),
    validate: value => {
      assertRecord(value, "simulation.extensions.characters");
      validateCharactersSlice(value);
    },
    migrate: migrateCharactersSlice,
    collectCoreReferences: () => []
  },
  {
    extensionId: "economy",
    schemaVersion: ECONOMY_SLICE_SCHEMA_VERSION,
    defaultState: () => ({}),
    validate: (value, world) => {
      assertRecord(value, "simulation.extensions.economy");
      validateEconomySlice(value, world);
    },
    migrate: migrateEconomySlice,
    collectCoreReferences: slice => collectEconomyCoreReferences(slice)
  },
  {
    extensionId: "nobility",
    schemaVersion: NOBILITY_SLICE_SCHEMA_VERSION,
    defaultState: () => ({}),
    validate: (value, world) => {
      assertRecord(value, "simulation.extensions.nobility");
      validateNobilitySlice(value, world);
    },
    migrate: migrateNobilitySlice,
    collectCoreReferences: slice => collectNobilityCoreReferences(slice)
  },
  {
    extensionId: "shipbuilding",
    schemaVersion: 1,
    defaultState: () => ({}),
    validate: value => {
      assertRecord(value, "simulation.extensions.shipbuilding");
      validateShipbuildingSlice(value);
    },
    migrate: identityMigrate,
    collectCoreReferences: slice => collectShipbuildingCoreReferences(slice)
  }
];

let builtinsRegistered = false;

/** Ensures host-known extension slices stay registered across test clears. */
export function ensureBuiltinStateSlicesRegistered(): void {
  if (builtinsRegistered) {
    // Re-register after a full registry clear without flipping the flag early.
    for (const spec of BUILTIN_STATE_SLICE_SPECS) {
      try {
        registerStateSliceSpec(spec);
      } catch {
        // Already present.
      }
    }
    return;
  }
  for (const spec of BUILTIN_STATE_SLICE_SPECS) registerStateSliceSpec(spec);
  builtinsRegistered = true;
}

ensureBuiltinStateSlicesRegistered();

/**
 * Validates the host-known extension slice fields before archive replacement.
 * Unknown extension ids remain safe record containers until migration demotes
 * them to opaque chunks or a registered validator claims them.
 */
export function assertValidExtensionStateSlices(world: WorldContext, simulation: SimulationContext): void {
  ensureBuiltinStateSlicesRegistered();
  if (simulation.extensions === undefined) return;
  assertRecord(simulation.extensions, "simulation.extensions");
  for (const [extensionId, slice] of Object.entries(simulation.extensions)) {
    assertRecord(slice, `simulation.extensions.${extensionId}`);
  }

  const characters = simulation.extensions.characters;
  if (characters) {
    validateCharactersSlice(characters);
    if (Array.isArray(characters.characters))
      for (const character of characters.characters) {
        if (isRecord(character)) validateSpecializationProfile(character.specializations, world.pack.languageWorld);
      }
  }

  const reference = readReference(simulation);
  if (reference && characters?.roster) {
    const roster = characters.roster as import("@/extensions/characters/roster/types").WorldRoster;
    if (
      roster.referenceProfile?.inputHash !== reference.inputHash ||
      roster.slots.some(s => s.referenceId !== undefined && !reference.people.some(p => p.id === s.referenceId))
    )
      throw Error("Invalid master reference roster binding");
  }
  const economy = simulation.extensions.economy;
  if (economy) validateEconomySlice(economy, world);
  if (economy?.personalCash && Array.isArray(characters?.characters)) {
    const cash = economy.personalCash as import("@/extensions/economy/generators/personalCashLedger").PersonalCashState;
    const dormant = new Map<string, number>();
    const cashField = reference?.fields.indexOf("cashAccountId") ?? -1;
    for (const person of reference?.people ?? []) {
      const id = person.values[cashField];
      if (id === undefined) continue;
      if (typeof id !== "string" || !Object.hasOwn(cash.accounts, id) || dormant.has(id))
        throw Error("Invalid dormant cash account reference");
      dormant.set(id, person.id);
    }
    const connected = new Set<string>();
    for (const character of characters.characters) {
      if (!isRecord(character) || character.cashAccountId === undefined) continue;
      const id = character.cashAccountId;
      if (
        typeof id !== "string" ||
        !Object.hasOwn(cash.accounts, id) ||
        connected.has(id) ||
        (dormant.has(id) && dormant.get(id) !== character.i)
      )
        throw Error("Invalid character cash account reference");
      connected.add(id);
    }
  }

  const nobility = simulation.extensions.nobility;
  if (nobility) validateNobilitySlice(nobility, world);

  const shipbuilding = simulation.extensions.shipbuilding;
  if (shipbuilding) validateShipbuildingSlice(shipbuilding);
}

function getSlice(slices: ExtensionStateSlices, extensionId: string): Record<string, unknown> {
  const existing = slices[extensionId];
  if (existing) return existing;
  const slice: Record<string, unknown> = {};
  slices[extensionId] = slice;
  return slice;
}

function getLegacyTarget(
  world: WorldContext,
  target: ExtensionSliceDefinition["legacyTarget"]
): Record<string, unknown> | null {
  const legacyTarget = target === "pack" ? world.pack : world.pack.cells;
  return legacyTarget ? (legacyTarget as unknown as Record<string, unknown>) : null;
}

function getEntities(world: WorldContext, target: ExtensionEntitySliceDefinition["legacyTarget"]): unknown[] {
  const entities = target === "burgs" ? world.pack.burgs : world.pack.states;
  return entities ?? [];
}

function getEntityId(entity: Record<string, unknown>, index: number): number | null {
  const value = entity.i;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  return index > 0 ? index : null;
}

function getEntityValues(slice: Record<string, unknown>, field: string): Record<number, unknown> {
  const existing = slice[field];
  if (isRecord(existing)) return existing as Record<number, unknown>;
  const values: Record<number, unknown> = {};
  slice[field] = values;
  return values;
}

/**
 * Projects legacy extension fields from namespaced simulation slices. The
 * projection is reapplied after graph replacement and archive replacement;
 * assigning a legacy field updates only the extension's owned slice.
 */
export function bindExtensionStateSlices(world: WorldContext, simulation: SimulationContext): void {
  if (!simulation.extensions || !isRecord(simulation.extensions)) simulation.extensions = {};

  for (const definition of EXTENSION_SLICE_DEFINITIONS) {
    const target = getLegacyTarget(world, definition.legacyTarget);
    if (!target) continue;
    const descriptor = Object.getOwnPropertyDescriptor(target, definition.legacyField);
    const legacyValue = descriptor && "value" in descriptor ? descriptor.value : undefined;
    const slice = getSlice(simulation.extensions, definition.extensionId);
    const nextValue = legacyValue ?? slice[definition.legacyField] ?? definition.defaultValue();
    slice[definition.legacyField] = nextValue;

    Object.defineProperty(target, definition.legacyField, {
      configurable: true,
      enumerable: true,
      get: () => slice[definition.legacyField],
      set: value => {
        slice[definition.legacyField] = value;
      }
    });
  }

  for (const definition of EXTENSION_ENTITY_SLICE_DEFINITIONS) {
    const slice = getSlice(simulation.extensions, definition.extensionId);
    const values = getEntityValues(slice, definition.sliceField);

    getEntities(world, definition.legacyTarget).forEach((entity, index) => {
      if (!isRecord(entity)) return;
      const entityId = getEntityId(entity, index);
      if (entityId === null) return;
      const descriptor = Object.getOwnPropertyDescriptor(entity, definition.legacyField);
      const legacyValue = descriptor && "value" in descriptor ? descriptor.value : undefined;
      if (legacyValue !== undefined || !Object.hasOwn(values, entityId)) {
        values[entityId] = legacyValue ?? definition.defaultValue();
      }

      Object.defineProperty(entity, definition.legacyField, {
        configurable: true,
        enumerable: true,
        get: () => values[entityId],
        set: value => {
          values[entityId] = value;
        }
      });
    });
  }
}

/** Starts a fresh map without retaining prior-world extension state. */
export function resetExtensionStateSlices(simulation: SimulationContext): void {
  simulation.extensions = {};
}

/** Removes only mirrors whose namespaced slice was present in the snapshot. */
export function removeExtensionStateSliceMirrors(world: WorldContext, simulation: SimulationContext): void {
  if (!simulation.extensions || !isRecord(simulation.extensions)) return;

  for (const definition of EXTENSION_SLICE_DEFINITIONS) {
    const slice = simulation.extensions[definition.extensionId];
    if (!slice || !(definition.legacyField in slice)) continue;
    const target = getLegacyTarget(world, definition.legacyTarget);
    if (target) delete target[definition.legacyField];
  }

  for (const definition of EXTENSION_ENTITY_SLICE_DEFINITIONS) {
    const slice = simulation.extensions[definition.extensionId];
    if (!slice) continue;
    const values = slice[definition.sliceField];
    if (!isRecord(values)) continue;

    getEntities(world, definition.legacyTarget).forEach((entity, index) => {
      if (!isRecord(entity)) return;
      const entityId = getEntityId(entity, index);
      if (entityId !== null && Object.hasOwn(values, entityId)) delete entity[definition.legacyField];
    });
  }
}
