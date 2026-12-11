export { appServices } from "@/context/appServices";
export type { FuneralMaterialDemand, IntelligenceReport, StrategicGoal } from "@/context/simulationContext";
export { addFrontierApplicants, simulationContext } from "@/context/simulationContext";
export type { WorldContext } from "@/context/worldContext";
export { worldContext } from "@/context/worldContext";
export { isPeaceMode, isStateInActiveConflict } from "@/generators/activeConflict";
export { Burgs } from "@/generators/burgs-generator";
export {
  type CellClimateNormals,
  createCellClimateNormalsReader,
  getCellClimateNormals
} from "@/generators/cellClimateNormals";
export { getCellWind, getDailyWindStats } from "@/generators/cellWindClimate";
export { getCultureFuneralMechanics } from "@/generators/cultureBurialProfile";
export { getBurgDemographics, getCellDemographics, setCellDemographics } from "@/generators/demographicTransfer";
export { applyDemographicCasualties, CHILD_COHORT_YEARS } from "@/generators/demography-simulator";
export { FAST_ADVANCE_COARSE_GATE_DAYS } from "@/generators/fastAdvance/fastAdvanceMath";
export { isFastAdvanceRunActive } from "@/generators/fastAdvance/fastAdvanceRun";
export {
  getActiveHistoryModeRun,
  historyModeForcesAutonomousConflict,
  isHistoryModeRunActive
} from "@/generators/fastAdvance/historyModeRun";
export {
  analyzeFrontiers,
  analyzeSeaFrontiers,
  getProvinceThreats,
  mergeFrontiers
} from "@/generators/frontierAnalysis";
export { advanceFrontierGovernance, setFrontierSpendingPayee } from "@/generators/frontierGovernance";
export { recomputePoliticalAggregates } from "@/generators/frontierIncorporation";
export {
  FUNERAL_DEMAND_EVENT,
  takePendingFuneralMaterials
} from "@/generators/funeralRites";
export { buildLandRouteGraph, findLandRouteDistance } from "@/generators/landRouteGraph";
export {
  ANNUAL_DRAFT_SHARE,
  addCivilianMalePeople,
  isManpowerSimEnabled,
  PEACE_TARGET_MOBILIZATION,
  regimentQualityMultiplier,
  removeCivilianMalePeople,
  stateHasActiveConflict,
  WAR_TARGET_MOBILIZATION
} from "@/generators/manpower";
export { Military } from "@/generators/military-generator";
export { Names } from "@/generators/names-generator";
export { getDeathsByState, recordDeaths, resetPopulationLossTracker } from "@/generators/populationLossTracker";
export { advanceAllRegimentMovement, isOccupiedHomeBurg } from "@/generators/regimentMovement";
export { applyRiverResidualFlows, clearRiverResidualFlows } from "@/generators/riverHydrology";
export { buildRiverNavigationGraph, findDownstreamRiverPath } from "@/generators/riverNavigationGraph";
export type {
  RiverIntake,
  RiverWaterAllocation,
  RiverWaterAllocationPolicy,
  RiverWithdrawal
} from "@/generators/riverWaterAllocation";
export { allocateRiverWater, compileRiverWaterNetwork } from "@/generators/riverWaterAllocation";
export { buildSeaRouteGraph, findSeaRouteDistance, type SeaRouteGraph } from "@/generators/seaRouteGraph";
export { States } from "@/generators/states-generator";
export {
  LIVELIHOOD_CODE,
  reconcileSubsistenceCapacityFromFood
} from "@/generators/subsistenceCapacity";
export {
  getAtmosphericSteamPumpingEffect,
  getFourCourseRotationEffect,
  getStateLivestockTechTarget
} from "@/generators/technologyProgress";
export {
  type CellTransferResult,
  nearestStateProvince,
  transferCellsBetweenStates,
  transferCellsToState
} from "@/generators/territoryTransfer";
export { raiseUndeadOnCellEntered } from "@/generators/undeadRaising";
export type { Point } from "@/generators/voronoi";
// `mapOption` is the name the extension API published first (options-three-sections.md K3, §6 8.).
export { mapSetting, mapSetting as mapOption } from "@/simulation/mapOptions";
export { runWithSimulationRandom } from "@/simulation/simulationRandom";
export { appPreferencesStore } from "@/state/appPreferencesStore";
export { fastAdvanceStore, isFastAdvanceActive, resolveFastAdvanceRates } from "@/state/fastAdvanceStore";
export { generationRequestStore } from "@/state/generationRequestStore";
export { getCultureKnowledgeValue } from "@/utils/cultureKnowledgeValue";
export { getCultureModernizationAffinity } from "@/utils/cultureModernizationAffinity";
export { isUndeadMilitaryUnit, livingTroops } from "@/utils/regimentPopulation";
/**
 * The read-only compatibility view for dynamic extensions (docs/plan/options-three-sections.md §6 8.):
 * built-in extensions read the section stores above or `mapSetting`.
 */
export { type LegacyOptionsView, optionsStore } from "./optionsCompat";
