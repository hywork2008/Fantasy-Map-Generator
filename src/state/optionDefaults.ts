import {
  DEFAULT_ALLOWED_RACE_KEYS,
  DEFAULT_RACE_PERSON_NAME_SPHERES,
  resolveRacePersonNameMapping
} from "@/data/racePersonNameConfig";
import { DEFAULT_SITE_BONUS_FULL_HABITABILITY } from "@/generators/siteSuitability";
import {
  DEFAULT_SETTLEMENT_REBUILD_PEOPLE,
  DEFAULT_SETTLEMENT_REBUILD_SHIPS,
  SETTLEMENT_REBUILD_PEOPLE_MODES,
  SETTLEMENT_REBUILD_SHIPS_MODES,
  type SettlementRebuildPeopleMode,
  type SettlementRebuildShipsMode
} from "@/simulation/settlementRebuild";
import { readStoredOption, writeStoredOption } from "@/state/optionLocks";
import { DEFAULT_ECONOMY_REGION_PROFILE } from "@/types/economyRegion";
import { DEFAULT_CONFLICT_AUTONOMY } from "@/utils/conflictAutonomy";
import { DEFAULT_GOLD_TO_SILVER_RATE, DEFAULT_SILVER_TO_COPPER_RATE } from "@/utils/currency";
import { DEFAULT_HARBOUR_QUAY_SCOPE } from "@/utils/harbourQuayScope";
import { PROVINCE_SCOPE_DEFAULT_CELLS } from "@/utils/mapScope";
import { DEFAULT_MONEY_SCALE_BASE } from "@/utils/moneyScale";
import type { SettingValues } from "./settingValues";
import { DEFAULT_UNIT_OPTIONS } from "./unitDefaults";

/**
 * Option locks live in the simulation settings (localStorage in the browser), so the store also
 * works where no browser storage exists (Node; docs/plan/simulation-core-separation.md S3/S4).
 */
const storedOptions: Pick<Storage, "getItem" | "setItem"> = { getItem: readStoredOption, setItem: writeStoredOption };
const optionStorage = (): Pick<Storage, "getItem" | "setItem"> | null => storedOptions;

/** A locked rebuild choice from the settings storage, else the default (docs/plan/economy/regeneration-balance.md §16.6). */
function readSettlementRebuildPeople(): SettlementRebuildPeopleMode {
  const stored = optionStorage()?.getItem("settlementRebuildPeople");
  return (SETTLEMENT_REBUILD_PEOPLE_MODES as readonly string[]).includes(stored ?? "")
    ? (stored as SettlementRebuildPeopleMode)
    : DEFAULT_SETTLEMENT_REBUILD_PEOPLE;
}

function readSettlementRebuildShips(): SettlementRebuildShipsMode {
  const stored = optionStorage()?.getItem("settlementRebuildShips");
  return (SETTLEMENT_REBUILD_SHIPS_MODES as readonly string[]).includes(stored ?? "")
    ? (stored as SettlementRebuildShipsMode)
    : DEFAULT_SETTLEMENT_REBUILD_SHIPS;
}

/** UI settings used when neither the store nor localStorage provides a user preference. */
export const DEFAULT_UI_OPTIONS = {
  uiSize: 1,
  tooltipSize: 14,
  themeColor: "rgb(109, 149, 201)",
  radarChartColor: "rgb(16, 72, 132)", // "#104884"
  transparency: 70,
  autosaveInterval: 15,
  onloadBehavior: "random",
  azgaarAssistant: "show" as const,
  // Keep the indicator available while developing map interactions without
  // changing the production UI by default.
  showZoomLevel: import.meta.env?.DEV,
  cityPreviewWallScale: 1.5,
  speakerVoice: "",
  emblemShape: "culture",
  zoomExtentMin: 0.5,
  zoomExtentMax: 200
};

/** Default world-scale values reset by the Units Editor. */
export const DEFAULT_WORLD_SCALE_OPTIONS = {
  populationRate: 1000,
  /** Recalibrated from the generated map's Earth-relative extent. */
  distanceScale: 3,
  urbanization: 1,
  urbanDensity: 10
};

/**
 * Every setting's value when the page (or a Node host) starts: the code defaults, except the locked
 * rebuild choices, which are read from the stored values (docs/plan/options-three-sections.md §3.1). The
 * generation request and the app preferences each take their own keys; a map value with no request is
 * the lock's or this default (`storedMapOptionValue()`).
 */
export function initialOptionValues(): SettingValues {
  return {
    mapWidth: 960,
    mapHeight: 540,
    seed: "",
    points: 4, // 10K cells
    mapScope: "world",
    mapScopeCells: PROVINCE_SCOPE_DEFAULT_CELLS,
    isletLandCells: 0,
    mapName: "",
    year: 100,
    era: "Era",
    historicalPeriod: "lateMedieval",
    romanceDiversityUpbringing: true,
    romanceDiversityCommitment: true,
    romanceDiversitySkills: true,
    romanceDiversityUniqueOffset: true,
    forceIndustrialCultures: false,
    template: "highIsland",
    templateRandomization: "all",
    cultures: 12,
    culturesSet: "world",
    racePersonNameSpheres: resolveRacePersonNameMapping(DEFAULT_RACE_PERSON_NAME_SPHERES),
    allowedRaceKeys: DEFAULT_ALLOWED_RACE_KEYS,
    statesNumber: 15,
    provincesRatio: 20,
    sizeVariety: 4,
    growthRate: 1,
    manors: 1000,
    religionsNumber: 6,
    stateLabelsMode: "auto",
    resolveDepressionsSteps: 250,
    lakeElevationLimit: 20,
    threatCalculation: "nonlinear",
    enclosureCalculationMode: "oceanCurrentsAmbient",
    oceanCurrentRenderMode: "path",
    militaryHierarchy: "simple",
    gunpowderEraEnabled: true,
    initialFirearmsUnstocked: false,
    initialPopulationSaturation: 60,
    siteBonusFullHabitability: DEFAULT_SITE_BONUS_FULL_HABITABILITY,
    initialSettlementPattern: "standard",
    oikoumeneLandShare: 0.45,
    initialPolityRealmSize: 30,
    frontierStartMode: "landOrigin",
    frontierPolitySpacing: "dispersed",
    portCoastPlacement: "pinned",
    harbourQuayScope: DEFAULT_HARBOUR_QUAY_SCOPE,
    biomeRegionProfile: "global",
    volcanismChance: 30,
    volcanoActiveChance: 25,
    volcanicSoilStrength: 50,
    climateVariabilityStart: "off",
    climateVariabilityMode: "irregular",
    climateVariabilityPeriodYears: 450,
    climateVariabilityDepthC: 0.5,
    climateVariabilityVolcanicPerCentury: 0.8,
    oceanCurrentClimateMode: "auto",
    oceanCurrentClimateStrength: 1,
    oceanCurrentDynamics: "wind-drag",
    ruralEcosystemDetail: "detailed",
    winterLivestockSlaughter: "off",
    economyRegionProfile: DEFAULT_ECONOMY_REGION_PROFILE,
    economyStartMode: "balanced",
    moneyScaleBase: DEFAULT_MONEY_SCALE_BASE,
    startMoneyScale: 1,
    ironDepositsPerState: 0.4,
    mineralDepositMode: "historical",
    demographicBirthRate: 0.25,
    demographicChildMortalityRate: 0.2,
    goldToSilverRate: DEFAULT_GOLD_TO_SILVER_RATE,
    silverToCopperRate: DEFAULT_SILVER_TO_COPPER_RATE,
    simDemographics: true,
    simDayRollback: false,
    simManpower: true,
    simMilitaryRecovery: true,
    ruralUrbanMigration: "independent",
    femaleLevyEnabled: false,
    recruitQualityEnabled: true,
    conflictAutonomy: DEFAULT_CONFLICT_AUTONOMY,
    settlementRebuildPeople: readSettlementRebuildPeople(),
    settlementRebuildShips: readSettlementRebuildShips(),
    warFrequency: 1.0,
    technologyDevelopmentSpeed: 1,
    technologyRequirementEase: 1,
    diplomacyHistoryAttempts: 1,
    maxWarDisparityRatio: 8,
    maxWarDisparityRatioEnabled: true,

    dangerEnabled: false,
    dangerRarity5Min: 1,
    dangerRarity5Max: 2,
    dangerRarity5Power: 50,
    dangerRarity5Type: "Calamity",
    dangerRarity4Min: 2,
    dangerRarity4Max: 4,
    dangerRarity4Power: 30,
    dangerRarity4Type: "Arch-Beast",
    dangerRarity3Min: 5,
    dangerRarity3Max: 10,
    dangerRarity3Power: 20,
    dangerRarity3Type: "Greater Monster",
    dangerRarity1Min: 20,
    dangerRarity1Max: 40,
    dangerRarity1Power: 5,
    dangerRarity1Type: "Beast",
    fireSpiritsEnabled: true,
    gremlinsEnabled: true,

    mapSize: 12.9,
    latitude: 0,
    longitude: 50,
    prec: 100,

    pinNotes: false,

    neutralRate: 1,
    statesGrowthRate: 1,

    ...DEFAULT_WORLD_SCALE_OPTIONS,
    ...DEFAULT_UI_OPTIONS,
    ...DEFAULT_UNIT_OPTIONS,

    shapeRendering: "optimizeSpeed",
    rescaleLabels: true,
    hideLabels: false,
    populationRenderingMode: "choropleth",
    populationColorScale: "capacity",
    heightmapRenderingMode: "labeledContours",
    dangerRenderingMode: "choropleth",
    combatDeathsRenderingMode: "contour"
  };
}

/**
 * Keeps a setting's stored value current when its field changes it (docs/plan/options-three-sections.md
 * K1, K5a). A stored value is the lock: an already locked setting takes the new value so the next page
 * load restores it, and an unlocked one stays unlocked. The race person-name map and the allowed race
 * keys are always stored, as JSON.
 */
export function keepStoredOptionValue(key: string, value: unknown): void {
  if (key === "racePersonNameSpheres" || key === "allowedRaceKeys") {
    optionStorage()?.setItem(key, JSON.stringify(value));
  } else if ((optionStorage()?.getItem(key) ?? null) !== null) {
    optionStorage()?.setItem(key, String(value));
  }
}

/** Picks the given keys of a values object. */
export function pickOptionValues<K extends keyof SettingValues>(
  values: Partial<SettingValues>,
  keys: readonly K[]
): Partial<Pick<SettingValues, K>> {
  const picked: Partial<Pick<SettingValues, K>> = {};
  for (const key of keys) if (Object.hasOwn(values, key)) picked[key] = values[key];
  return picked;
}
