/**
 * Host-owned technology graph types.
 * Design: docs/plan/technology-development-roadmap.md §12.
 *
 * Stages separate knowing a principle from institutional adoption.
 * Progress is live simulation state (not a generation option) and is scoped
 * primarily to political states for era 0–5 nodes.
 */

export const TECHNOLOGY_STAGES = ["locked", "known", "demonstrated", "adopted", "diffused"] as const;
export type TechnologyStage = (typeof TECHNOLOGY_STAGES)[number];

export const TECHNOLOGY_SCOPES = ["burg", "state", "network"] as const;
export type TechnologyScope = (typeof TECHNOLOGY_SCOPES)[number];

/** Roadmap eras through early steam (5), industrial chemistry (6), petroleum (7), and rocketry/space (8). */
export type TechnologyEraBand = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface TechnologyProgress {
  technologyId: string;
  scope: TechnologyScope;
  ownerId: number;
  stage: TechnologyStage;
  discoveredYear?: number;
  demonstratedYear?: number;
  adoptedYear?: number;
  /** 0..1 progress from adopted toward diffused (or network spread). */
  diffusion: number;
  /**
   * Erroneous knowledge only (docs/plan/technology-tree-and-erroneous-knowledge.md §5.3): first
   * year any `supersededBy` entry reached its minimum stage for this owner.
   */
  supersededYear?: number;
  /** Erroneous knowledge only: 0..1 share of practitioners that gave the practice up. Never decreases; missing = 0. */
  abandonment?: number;
}

/**
 * How the knowledge looks from today (technology-tree-and-erroneous-knowledge.md §5.2). The
 * evaluator does not read it: people of the time believed erroneous knowledge was true.
 */
export const TECHNOLOGY_VALIDITIES = ["sound", "erroneous", "wrongButUseful"] as const;
export type TechnologyValidity = (typeof TECHNOLOGY_VALIDITIES)[number];

/** World-level gates a definition can require (see getActiveTechnologyDefinitions). */
export type TechnologyWorldGate = "gunpowderWorld" | "shipbuildingWorld" | "erroneousKnowledgeWorld";
export type TechnologyWorldGates = Readonly<Record<TechnologyWorldGate, boolean>>;

/**
 * Per-owner signal snapshot used by the annual evaluator.
 * Built from pack + optional extension slices without importing extension modules.
 */
export interface TechnologySignals {
  treasury: number;
  urbanPopulation: number;
  portCount: number;
  coastalBurgCount: number;
  mineCount: number;
  smelterWorkers: number;
  pyrotechnics: number;
  metallurgy: number;
  woodworking: number;
  printing: number;
  administration: number;
  masonry: number;
  /** 0..1 max GuildKnowledgeStock("textiles") across the state's burgs — spinning/weaving/sailmaking technique. */
  textiles: number;
  gunpowderDemand: number;
  shipTechPoints: number;
  completedHulls: number;
  urbanWaterMaxTier: number;
  instruments: number;
  deepMineCount: number;
  coalMineCount: number;
  /** 0..1 derived drainage/investment pressure on active mines. */
  mineDrainagePressure: number;
  /** Consecutive viable steam-trial years in this state. */
  steamTrialYears: number;
  /** Fueled atmospheric steam installations on this state's mines. */
  steamInstallations: number;
  glassware: number;
  naturalPhilosophy: number;
  medicine: number;
  sulfurAccess: number;
  /** 0..1 market-stock coverage of Saltpeter, same shape as sulfurAccess. */
  saltpeterAccess: number;
  urbanSanitationPressure: number;
  epidemicPressure: number;
  battleWoundPressure: number;
  soapGlassPressure: number;
  gunpowderSulfurPressure: number;
  medicineDemandPressure: number;
  /** Reserved; computed in the sulfuric-acid phase. */
  foodFertilizerPressure: number;
  /** Reserved; computed in the sulfuric-acid phase. */
  lateChemistryDemandPressure: number;
  labVesselQuality: number;
  pumiceCoverage: number;
  pozzolanPractice: number;
  obsidianPractice: number;
  labGlassPracticeYears: number;
  apothecaryTrialYears: number;
  hospitalTrialYears: number;
  acidPlantTrialYears: number;
  hospitalInstallations: number;
  acidPlantInstallations: number;
  /** 0..1 market-stock coverage of Phosphate Rock, same shape as sulfurAccess. */
  phosphateRockAccess: number;
  /**
   * Consecutive documented-run years of a running ChemistryTrial(kind="phosphateFertilizerPlant"),
   * same shape as acidPlantTrialYears. See docs/plan/phosphate-fertilizer-vertical-slice.md §3.6-3.7.
   */
  phosphateFertilizerTrialYears: number;
  /** Count of active PhosphateFertilizerPlant entries, same shape as acidPlantInstallations. */
  phosphateFertilizerPlantCount: number;
  /**
   * 0..1 market-stock coverage of Steel, same shape as sulfurAccess/phosphateRockAccess. See
   * docs/plan/modern-steelmaking-and-high-pressure-apparatus.md §3.3.
   */
  steelAccess: number;
  /** SteelConverterPlant.documentedRuns state max, same shape as hospitalTrialYears. */
  modernSteelmakingTrialYears: number;
  /** Count of active SteelConverterPlant entries, same shape as hospitalInstallations. */
  modernSteelmakingInstallations: number;
  experimentRecord: number;
  urbanWaterMaxMunicipalSanitation: number;
  /**
   * 0..1. 1 minus the state-average Market.fertilizerStock (Phosphate Fertilizer adoption) across
   * markets with a food ledger — the "fertilizer coverage gap" demand pull for syntheticAmmonia's
   * known threshold. Computed alongside foodFertilizerPressure but from a different source; does
   * not change foodFertilizerPressure/lateChemistryDemandPressure's existing calibration. See
   * docs/plan/synthetic-ammonia-vertical-slice.md §3.5.
   */
  fertilizerCoverageGap: number;
  /** SyntheticAmmoniaPlant's ChemistryTrial documentedRuns state max, same shape as phosphateFertilizerTrialYears. */
  syntheticAmmoniaTrialYears: number;
  /** Count of active SyntheticAmmoniaPlant entries, same shape as phosphateFertilizerPlantCount. */
  syntheticAmmoniaInstallations: number;
  /**
   * 0..1 market-stock coverage of Copper Wire, same shape as sulfurAccess/steelAccess/
   * phosphateRockAccess. See docs/plan/electric-power-and-telegraph.md §3.3.
   */
  copperWireAccess: number;
  /** 0..1 market-stock coverage of Light Alloy Parts, same shape as steelAccess. */
  lightAlloyAccess: number;
  /** PowerStation.documentedRuns state max, same shape as modernSteelmakingTrialYears. */
  powerStationTrialYears: number;
  /** Count of active PowerStation entries, same shape as modernSteelmakingInstallations. */
  powerStationInstallations: number;
  /** TelegraphLine.documentedRuns state max, same shape as powerStationTrialYears. */
  telegraphLineTrialYears: number;
  /** Count of active TelegraphLine entries, same shape as powerStationInstallations. */
  telegraphLineInstallations: number;
  /**
   * 0..1. State average of Market.electricityStock across markets with population, limited to
   * markets that have any population — the demand pull for powerGrid's thresholds. Unlike
   * fertilizerCoverageGap this is not inverted: powerGrid is meant to become attractive once local
   * generation coverage is already meaningful. See docs/plan/electric-power-and-telegraph.md §3.3.
   */
  electricityCoverage: number;
  /** ElectrolysisPlant.documentedRuns state max, same shape as powerStationTrialYears. */
  electrolysisPlantTrialYears: number;
  /** Count of active ElectrolysisPlant entries, same shape as powerStationInstallations. */
  electrolysisPlantInstallations: number;
  /**
   * 0..1 market-stock coverage of Cinnabar, same shape as phosphateRockAccess/steelAccess/
   * copperWireAccess. See docs/plan/cinnabar-mercury-vertical-slice.md §3.4.
   */
  cinnabarAccess: number;
  /**
   * 0..1 great-pox pressure: the State's most exposed town (size × how much people mix), see
   * medicalDoctrinePolicy.ts venerealDiseasePressure(). 0 while erroneous knowledge is off.
   */
  venerealDiseasePressure: number;
  /** MercuryPlant.documentedRuns state max, same shape as acidPlantTrialYears. */
  mercuryPlantTrialYears: number;
  /** Count of active MercuryPlant entries, same shape as acidPlantInstallations. */
  mercuryPlantInstallations: number;
  /**
   * 0..1 market-stock coverage of Crude Oil, same shape as cinnabarAccess/steelAccess. Used as
   * modernDrillingAndFieldOperations's real gate instead of a requiredTechnology on Crude Oil
   * itself, which would be circular (the good is never produced until the node demonstrates, so
   * its own market coverage could never rise to meet the threshold). See docs/plan/petroleum-and-
   * internal-combustion-vertical-slice.md §3.1, §3.4.
   */
  petroleumAccess: number;
  /** 0..1 market-stock coverage of Kerosene, same shape as petroleumAccess — the demand-pull for internalCombustionEngine. */
  refinedFuelAccess: number;
  /** OilRefineryPlant's ChemistryTrial documentedRuns state max, same shape as mercuryPlantTrialYears. */
  oilRefineryTrialYears: number;
  /** Count of active OilRefineryPlant entries, same shape as mercuryPlantInstallations. */
  oilRefineryInstallations: number;
  /**
   * 0..1 market-stock coverage of Natural Gas, same shape as petroleumAccess. Natural Gas is the
   * associated/secondary commodity in oilField deposits (0.25x Crude Oil's yield scale), so
   * naturalGasLiquefaction's thresholds read this at a lower bar than oilRefiningAndFractionation
   * reads petroleumAccess. See docs/plan/natural-gas-lng-power-generation.md §3.4.
   */
  naturalGasAccess: number;
  /** 0..1 market-stock coverage of LNG, same shape as refinedFuelAccess — the demand-pull for gasFiredElectricityGeneration. */
  lngAccess: number;
  /** LNGPlant's ChemistryTrial documentedRuns state max, same shape as oilRefineryTrialYears. */
  lngPlantTrialYears: number;
  /** Count of active LNGPlant entries, same shape as oilRefineryInstallations. */
  lngPlantInstallations: number;
  /** GasPowerStation.documentedRuns state max, same shape as powerStationTrialYears. */
  gasPowerStationTrialYears: number;
  /** Count of active GasPowerStation entries, same shape as powerStationInstallations. */
  gasPowerStationInstallations: number;
  /** ColdStorageDepot.documentedRuns state max, same shape as powerStationTrialYears. */
  coldStorageDepotTrialYears: number;
  /** Count of active ColdStorageDepot entries, same shape as powerStationInstallations. */
  coldStorageDepotInstallations: number;
  /**
   * Bordering states (State.neighbors) that use iron tools (`ironToolsAndDraftAnimals` adopted or further): the
   * contact through which a state without iron learns of it (docs/plan/iron-distribution.md §5 J-1.8).
   */
  ironToolsNeighbours: number;
  atWar: boolean;
  capitalPort: boolean;
}

export type TechnologySignalKey = keyof TechnologySignals;

export interface TechnologyThresholds {
  /** Minimum signal values that must all hold. */
  readonly min?: Partial<Record<TechnologySignalKey, number>>;
  /** Boolean signals that must be true when set. */
  readonly flags?: Partial<Record<"atWar" | "capitalPort", boolean>>;
}

/**
 * Display grouping for the technology tree (docs/plan/technology-tree-and-erroneous-knowledge.md
 * §3.3). Ordered so related domains are adjacent around the 3D view's time axis; the list wraps
 * (scholarship sits next to agriculture).
 */
export const TECHNOLOGY_DOMAINS = [
  "agriculture",
  "construction",
  "medicine",
  "chemistry",
  "petroleum",
  "aerospace",
  "electricity",
  "machinery",
  "metallurgy",
  "military",
  "navigation",
  "scholarship"
] as const;
export type TechnologyDomain = (typeof TECHNOLOGY_DOMAINS)[number];

export interface TechnologyDefinition {
  readonly id: string;
  readonly label: string;
  readonly era: TechnologyEraBand;
  /** Display grouping only; never read by the evaluator. Every shipped definition sets it. */
  readonly domain?: TechnologyDomain;
  readonly scope: TechnologyScope;
  readonly prerequisites: readonly string[];
  /** World-level gates (e.g. gunpowder must exist in this map). */
  readonly worldGates?: readonly TechnologyWorldGate[];
  /** Starting profile: seeded as this stage for every valid owner at map init. */
  readonly startStage?: TechnologyStage;
  readonly known: TechnologyThresholds;
  readonly demonstrated: TechnologyThresholds;
  readonly adopted: TechnologyThresholds;
  /**
   * Years that must elapse at the previous stage before climbing.
   * Compressed by Options → Simulation technology development speed and
   * requirement ease (floor of requiredYears / speed / ease).
   */
  readonly minimumYearsAtPreviousStage?: Partial<Record<"known" | "demonstrated" | "adopted", number>>;
  /** Omitted = "sound". */
  readonly validity?: TechnologyValidity;
  /**
   * Erroneous / wrongButUseful only: knowledge whose adoption makes this practice decline. The
   * stage never drops; only TechnologyProgress.abandonment grows.
   */
  readonly supersededBy?: readonly { readonly id: string; readonly minimum: TechnologyStage }[];
}

export interface TechnologySimulationState {
  /** Year of last successful annual evaluation (null before first run). */
  lastEvaluatedYear: number | null;
  progress: TechnologyProgress[];
}

export function createEmptyTechnologySimulationState(): TechnologySimulationState {
  return { lastEvaluatedYear: null, progress: [] };
}

const STAGE_RANK: Record<TechnologyStage, number> = {
  locked: 0,
  known: 1,
  demonstrated: 2,
  adopted: 3,
  diffused: 4
};

export function technologyStageRank(stage: TechnologyStage): number {
  return STAGE_RANK[stage];
}

export function isTechnologyStageAtLeast(stage: TechnologyStage, minimum: TechnologyStage): boolean {
  return STAGE_RANK[stage] >= STAGE_RANK[minimum];
}

export function progressKey(technologyId: string, scope: TechnologyScope, ownerId: number): string {
  return `${technologyId}:${scope}:${ownerId}`;
}
