import type React from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { setConflictAutonomy, setRequestedMapSetting, setStoredMapSetting } from "@/controllers/simulationSettings";
import {
  clampTechnologyDevelopmentSpeed,
  MAX_TECHNOLOGY_DEVELOPMENT_SPEED,
  MIN_TECHNOLOGY_DEVELOPMENT_SPEED
} from "@/generators/technologyDevelopmentSpeed";
import {
  clampTechnologyRequirementEase,
  MAX_TECHNOLOGY_REQUIREMENT_EASE,
  MIN_TECHNOLOGY_REQUIREMENT_EASE
} from "@/generators/technologyRequirementEase";
import {
  CONTAINER_REUSE_COST_LIMITS,
  getContainerReuseCost,
  setContainerReuseCost
} from "@/simulation/containerReuseSettings";
import {
  CRAFT_CREDIT_MONTHS_LIMITS,
  getCraftCreditMonths,
  setCraftCreditMonths
} from "@/simulation/craftCreditSettings";
import {
  CRAFT_EMPLOYMENT_SHARE_LIMITS,
  getCraftEmploymentShare,
  setCraftEmploymentShare
} from "@/simulation/craftSettings";
import {
  applyEconomyPreset,
  detectEconomyPreset,
  type EconomyPresetId,
  getEconomyPresetIds
} from "@/simulation/economyPresets";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import {
  ERRONEOUS_ABANDONMENT_RATE_LIMITS,
  getErroneousAbandonmentRate,
  isErroneousKnowledgeEnabled,
  setErroneousAbandonmentRate,
  setErroneousKnowledgeEnabled
} from "@/simulation/erroneousKnowledgeSettings";
import {
  FAMINE_RELIEF_BASE_COVER_LIMITS,
  getFamineReliefBaseCover,
  isBurgDefectionEnabled,
  isBurgUprisingsEnabled,
  isCrossBorderMigrationEnabled,
  setBurgDefectionEnabled,
  setBurgUprisingsEnabled,
  setCrossBorderMigrationEnabled,
  setFamineReliefBaseCover
} from "@/simulation/famineReliefSettings";
import {
  getHouseholdHoneyKilograms,
  HOUSEHOLD_HONEY_KG_LIMITS,
  setHouseholdHoneyKilograms
} from "@/simulation/householdHoneySettings";
import {
  BEDDING_CASH_RESERVE_MODES,
  type BeddingCashReserveMode,
  BYPRODUCT_EXPORT_MODES,
  BYPRODUCT_FARMGATE_MODES,
  BYPRODUCT_PRICING_MODES,
  type ByproductExportMode,
  type ByproductFarmgateMode,
  type ByproductPricingMode,
  CANDLE_DEMAND_MODES,
  type CandleDemandMode,
  CELL_CHEESE_SALE_MODES,
  type CellCheeseSaleMode,
  CHARACTER_RESERVE_MODES,
  CHEESE_REFERENCE_PRICE_MODES,
  type CharacterReserveMode,
  type CheeseReferencePriceMode,
  CRAFT_SALE_PAYMENT_MODES,
  type CraftSalePaymentMode,
  DAIRY_DEMAND_MODES,
  DAIRY_TRADITION_SOURCE_MODES,
  type DairyDemandMode,
  type DairyTraditionSourceMode,
  FEED_CRISIS_BUDGET_MODES,
  FEED_SHORTFALL_RESPONSE_MODES,
  FEED_SHORTFALL_TIMING_MODES,
  type FeedCrisisBudgetMode,
  type FeedShortfallResponseMode,
  type FeedShortfallTimingMode,
  FODDER_VALUE_MODES,
  FOOTWEAR_DEMAND_MODES,
  FOREST_TAR_KILN_MODES,
  type FodderValueMode,
  type FootwearDemandMode,
  type ForestTarKilnMode,
  FREE_GOODS_TOWN_PAYMENT_MODES,
  type FreeGoodsTownPaymentMode,
  FUEL_CHOICE_MODES,
  type FuelChoiceMode,
  GRAIN_ARBITRAGE_MODES,
  GRAIN_CHURCH_ALMS_MODES,
  GRAIN_DEARTH_EMBARGO_MODES,
  GRAIN_DEBT_REPAYMENT_MODES,
  GRAIN_FEED_MODES,
  GRAIN_MERCHANT_CREDIT_BASES,
  GRAIN_PRICE_DEMAND_MODES,
  GRAIN_PURCHASE_CAP_MODES,
  GRAIN_REPAYMENT_MODES,
  GRAIN_TOWN_RELIEF_MODES,
  GRAIN_TRADE_FINANCE_MODES,
  GRAIN_VILLAGE_LIMIT_MODES,
  type GrainArbitrageMode,
  type GrainChurchAlmsMode,
  type GrainDearthEmbargoMode,
  type GrainDebtRepaymentMode,
  type GrainFeedMode,
  type GrainMerchantCreditBasis,
  type GrainPriceDemandMode,
  type GrainPurchaseCapMode,
  type GrainRepaymentMode,
  type GrainTownReliefMode,
  type GrainTradeFinanceMode,
  type GrainVillageLimitMode,
  GUILD_MASTER_INCOME_MODES,
  GUILD_MASTER_SEAT_MODES,
  GUILD_SURPLUS_USE_MODES,
  type GuildMasterIncomeMode,
  type GuildMasterSeatMode,
  type GuildSurplusUseMode,
  getMarketGenerationSpacing,
  getMarketSettings,
  HAND_QUERN_SUPPRESSION_MODES,
  HARVEST_TITHE_MODES,
  HARVEST_TITHE_PAYMENT_MODES,
  HAY_CATCH_UP_MODES,
  HAY_PAYMENT_MODES,
  HAY_PLAN_HERD_MODES,
  HAY_TRADE_MODES,
  type HandQuernSuppressionMode,
  type HarvestTitheMode,
  type HarvestTithePaymentMode,
  type HayCatchUpMode,
  type HayPaymentMode,
  type HayPlanHerdMode,
  type HayTradeMode,
  HEIRLESS_ESTATE_MODES,
  HERD_OFFTAKE_SPREAD_MODES,
  type HeirlessEstateMode,
  type HerdOfftakeSpreadMode,
  HIRING_BASIS_MODES,
  type HiringBasisMode,
  HOUSEHOLD_GOOD_VALUE_MODES,
  HOUSEHOLD_GOODS_PAYMENT_MODES,
  type HouseholdGoodsPaymentMode,
  type HouseholdGoodValueMode,
  LEAN_CONDITION_MODES,
  LEAN_CULL_MODES,
  LEAN_DEATH_MODES,
  type LeanConditionMode,
  type LeanCullMode,
  type LeanDeathMode,
  LIVESTOCK_ERA_FLOOR_MODES,
  LIVESTOCK_ERA_SCALING_MODES,
  type LivestockEraFloorMode,
  type LivestockEraScalingMode,
  MARKET_DISSOLVE_CARGO_MODES,
  MARKET_SETTING_LIMITS,
  MARKET_TOLL_OWNER_MODES,
  type MarketDissolveCargoMode,
  type MarketSettings,
  type MarketTollOwnerMode,
  MERCHANT_PRODUCTION_ORDER_MODES,
  MERCHANT_PROFIT_USES,
  type MerchantProductionOrderMode,
  type MerchantProfitUse,
  MINE_HIRING_BASIS_MODES,
  MINE_ROYALTY_OWNER_MODES,
  type MineHiringBasisMode,
  type MineRoyaltyOwnerMode,
  PEAT_CUT_PLAN_MODES,
  type PeatCutPlanMode,
  RAW_GOOD_DEMAND_MODES,
  type RawGoodDemandMode,
  RURAL_DAIRY_USE_MODES,
  RURAL_REST_DAYS_MODES,
  RURAL_TALLOW_CANDLES_MODES,
  RURAL_TOWN_SPENDING_MODES,
  RURAL_WORK_YEAR_MODES,
  type RuralDairyUseMode,
  type RuralRestDaysMode,
  type RuralTallowCandlesMode,
  type RuralTownSpendingMode,
  type RuralWorkYearMode,
  SALT_IMPORT_MODES,
  type SaltImportMode,
  SHEEP_TARGET_RANGE_MODES,
  type SheepTargetRangeMode,
  STATE_BUDGET_INCOME_MODES,
  STATE_RESERVE_FLOOR_MODES,
  type StateBudgetIncomeMode,
  type StateReserveFloorMode,
  setMarketSettings,
  TOWN_SURPLUS_SWEEP_MODES,
  type TownSurplusSweepMode,
  URBAN_HARVEST_HELP_MODES,
  type UrbanHarvestHelpMode,
  WAX_SURPLUS_MODES,
  type WaxSurplusMode,
  WOOL_EXPORT_MODES,
  WOOL_HERD_BALANCE_MODES,
  type WoolExportMode,
  type WoolHerdBalanceMode
} from "@/simulation/marketSettings";
import { isMineHaulageFreightEnabled, setMineHaulageFreightEnabled } from "@/simulation/mineHaulageSettings";
import {
  getRaisinStorageLoss,
  RAISIN_STORAGE_LOSS_LIMITS,
  setRaisinStorageLoss
} from "@/simulation/raisinStorageSettings";
import {
  SETTLEMENT_REBUILD_PEOPLE_MODES,
  SETTLEMENT_REBUILD_SHIPS_MODES,
  type SettlementRebuildPeopleMode,
  type SettlementRebuildShipsMode
} from "@/simulation/settlementRebuild";
import {
  getShipwrightWageMultiple,
  getShipyardBuildPointsPerYear,
  getShipyardPaybackYears,
  isShipyardMaterialReachCheckEnabled,
  isShipyardNailsFirstEnabled,
  isShipyardViabilityCheckEnabled,
  SHIPWRIGHT_WAGE_MULTIPLE_LIMITS,
  SHIPYARD_BUILD_POINTS_LIMITS,
  SHIPYARD_PAYBACK_YEARS_LIMITS,
  setShipwrightWageMultiple,
  setShipyardBuildPointsPerYear,
  setShipyardMaterialReachCheckEnabled,
  setShipyardNailsFirstEnabled,
  setShipyardPaybackYears,
  setShipyardViabilityCheckEnabled
} from "@/simulation/shipyardBuildSettings";
import {
  areTechnologyArrivalsEnabled,
  getTechnologyArrivalYears,
  setTechnologyArrivalsEnabled,
  setTechnologyArrivalYears,
  TECHNOLOGY_ARRIVAL_YEARS_LIMITS
} from "@/simulation/technologyArrivalSettings";
import {
  getTownAlePoorLiters,
  getTownAleTaxedShare,
  getTreelessTownAleWoodland,
  setTownAlePoorLiters,
  setTownAleTaxedShare,
  setTreelessTownAleWoodland,
  TOWN_ALE_POOR_LITERS_LIMITS,
  TOWN_ALE_TAXED_SHARE_LIMITS,
  TREELESS_TOWN_ALE_WOODLAND_LIMITS
} from "@/simulation/townAleSettings";
import {
  CRAFT_SERVICE_RATIO_LIMITS,
  ECONOMY_SOURCE_ERAS,
  type EconomySourceEra,
  getCraftServiceRatio,
  getEconomySourceEra,
  setCraftServiceRatio,
  setEconomySourceEra
} from "@/simulation/townEmploymentSettings";
import { getTownMeadLiters, setTownMeadLiters, TOWN_MEAD_LITERS_LIMITS } from "@/simulation/townMeadSettings";
import { getTownSoapKilograms, setTownSoapKilograms, TOWN_SOAP_KG_LIMITS } from "@/simulation/townSoapSettings";
import {
  getWarGoalPatience,
  getWarRearBurden,
  setWarGoalPatience,
  setWarRearBurden,
  WAR_GOAL_PATIENCE_LIMITS,
  WAR_REAR_BURDEN_LIMITS
} from "@/simulation/warStatusSettings";
import { useAppPreferences } from "@/store/appPreferencesState";
import { useGenerationRequest } from "@/store/generationRequestState";
import { useMapSetting, useMapValue } from "@/store/mapOptionsState";
import { LockIconButton } from "@/ui/components/LockIconButton";
import { SliderInput } from "@/ui/components/SliderInput";
import { lock } from "@/ui/helpers/domUtils";
import { normalizeConflictAutonomy } from "@/utils/conflictAutonomy";
import { MIN_CURRENCY_EXCHANGE_RATE } from "@/utils/currency";

export const SimulationSettingsTab: React.FC = () => {
  const { t } = useTranslation();
  // This browser's preferences (docs/plan/options-three-sections.md §3.1, K5c).
  const options = useAppPreferences();
  const requestedConflictAutonomy = useGenerationRequest(state => state.conflictAutonomy);
  const conflictAutonomy = normalizeConflictAutonomy(
    useMapValue(world => world.options?.conflictAutonomy) ?? requestedConflictAutonomy
  );
  const updateOption = options.setPreference;
  // Map values the time progression reads (docs/plan/options-three-sections.md K3): the fields show the map.
  const demographicBirthRate = useMapSetting("demographicBirthRate");
  const demographicChildMortalityRate = useMapSetting("demographicChildMortalityRate");
  const warFrequency = useMapSetting("warFrequency");
  const technologyDevelopmentSpeed = useMapSetting("technologyDevelopmentSpeed");
  const technologyRequirementEase = useMapSetting("technologyRequirementEase");
  const simDemographics = useMapSetting("simDemographics");
  const simManpower = useMapSetting("simManpower");
  const ruralUrbanMigration = useMapSetting("ruralUrbanMigration");
  const simMilitaryRecovery = useMapSetting("simMilitaryRecovery");
  const recruitQualityEnabled = useMapSetting("recruitQualityEnabled");
  const femaleLevyEnabled = useMapSetting("femaleLevyEnabled");
  const goldToSilverRate = useMapSetting("goldToSilverRate");
  const silverToCopperRate = useMapSetting("silverToCopperRate");

  const updateOptionAndLock = <K extends keyof Omit<typeof options, "setPreference" | "setPreferences">>(
    key: K,
    value: (typeof options)[K]
  ) => {
    updateOption(key, value);
    lock(key as string);
  };

  const economyRegionProfile = useMapValue(getEconomyRegionProfile);
  const [marketSettings, setMarketSettingsState] = useState(getMarketSettings);
  const activeEconomyPreset = detectEconomyPreset(marketSettings, economyRegionProfile);
  const updateMarketSetting = (key: keyof MarketSettings, value: string) => {
    const number = Number(value);
    if (Number.isFinite(number)) setMarketSettingsState(setMarketSettings({ [key]: number }));
  };
  const [craftEmploymentShare, setCraftEmploymentShareState] = useState(getCraftEmploymentShare);
  const [craftServiceRatio, setCraftServiceRatioState] = useState(getCraftServiceRatio);
  const [economySourceEra, setEconomySourceEraState] = useState(getEconomySourceEra);
  const [treelessTownAleWoodland, setTreelessTownAleWoodlandState] = useState(getTreelessTownAleWoodland);
  const [townAleTaxedShare, setTownAleTaxedShareState] = useState(getTownAleTaxedShare);
  const [townAlePoorLiters, setTownAlePoorLitersState] = useState(getTownAlePoorLiters);
  const [householdHoneyKilograms, setHouseholdHoneyKilogramsState] = useState(getHouseholdHoneyKilograms);
  const [townMeadLiters, setTownMeadLitersState] = useState(getTownMeadLiters);
  const [townSoapKilograms, setTownSoapKilogramsState] = useState(getTownSoapKilograms);
  const [craftCreditMonths, setCraftCreditMonthsState] = useState(getCraftCreditMonths);
  const [shipyardBuildPoints, setShipyardBuildPointsState] = useState(getShipyardBuildPointsPerYear);
  const [famineReliefBaseCover, setFamineReliefBaseCoverState] = useState(getFamineReliefBaseCover);
  const [crossBorderMigration, setCrossBorderMigrationState] = useState(isCrossBorderMigrationEnabled);
  const [burgUprisings, setBurgUprisingsState] = useState(isBurgUprisingsEnabled);
  const [burgDefection, setBurgDefectionState] = useState(isBurgDefectionEnabled);
  const [warGoalPatience, setWarGoalPatienceState] = useState(getWarGoalPatience);
  const [warRearBurden, setWarRearBurdenState] = useState(getWarRearBurden);
  const [shipyardViabilityCheck, setShipyardViabilityCheckState] = useState(isShipyardViabilityCheckEnabled);
  const [shipyardMaterialReachCheck, setShipyardMaterialReachCheckState] = useState(
    isShipyardMaterialReachCheckEnabled
  );
  const [shipyardNailsFirst, setShipyardNailsFirstState] = useState(isShipyardNailsFirstEnabled);
  const [mineHaulageFreight, setMineHaulageFreightState] = useState(isMineHaulageFreightEnabled);
  const [shipyardPaybackYears, setShipyardPaybackYearsState] = useState(getShipyardPaybackYears);
  const [shipwrightWageMultiple, setShipwrightWageMultipleState] = useState(getShipwrightWageMultiple);
  const [raisinStorageLoss, setRaisinStorageLossState] = useState(getRaisinStorageLoss);
  const [containerReuseCost, setContainerReuseCostState] = useState(getContainerReuseCost);
  const [technologyArrivals, setTechnologyArrivalsState] = useState(areTechnologyArrivalsEnabled);
  const [technologyArrivalYears, setTechnologyArrivalYearsState] = useState(getTechnologyArrivalYears);
  const [erroneousKnowledge, setErroneousKnowledgeState] = useState(isErroneousKnowledgeEnabled);
  const [erroneousAbandonmentRate, setErroneousAbandonmentRateState] = useState(getErroneousAbandonmentRate);
  const generationSpacing = getMarketGenerationSpacing(
    worldContext.graphWidth,
    worldContext.graphHeight,
    worldContext.pack?.burgs?.length ?? 0
  );

  const updateCurrencyRate = (key: "goldToSilverRate" | "silverToCopperRate", value: string) => {
    const rate = Number(value);
    if (!Number.isInteger(rate) || rate < MIN_CURRENCY_EXCHANGE_RATE) return;
    setStoredMapSetting(key, rate, true);
  };

  return (
    <div>
      <p data-tip={t("simulation.headingTip")}>{t("simulation.heading")}</p>
      <table>
        <tbody>
          <tr data-tip={t("simulation.economyRegionTip")}>
            <td />
            <td>{t("generation.economyRegion")}</td>
            <td colSpan={2}>{t(`generation.economyRegions.${economyRegionProfile}`)}</td>
          </tr>
          <tr data-tip={t("simulation.economyPresetTip")}>
            <td />
            <td>
              <label htmlFor="economyPreset">{t("simulation.economyPreset")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="economyPreset"
                value={activeEconomyPreset}
                onChange={e => {
                  const id = e.target.value;
                  if (id !== "custom") setMarketSettingsState(applyEconomyPreset(id as EconomyPresetId));
                }}
              >
                {getEconomyPresetIds(economyRegionProfile).map(id => (
                  <option key={id} value={id}>
                    {t(`simulation.economyPreset_${id}`)}
                  </option>
                ))}
                {activeEconomyPreset === "custom" && (
                  <option value="custom">{t("simulation.economyPreset_custom")}</option>
                )}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.baseBirthRateTip")}>
            <td>
              <LockIconButton id="demographicBirthRate" value={String(demographicBirthRate)} />
            </td>
            <td>{t("simulation.baseBirthRate")}</td>
            <td colSpan={2}>
              <SliderInput
                min="0.05"
                max="1.0"
                step="0.025"
                value={demographicBirthRate}
                onChange={v => setStoredMapSetting("demographicBirthRate", Number(v), true)}
              />
            </td>
          </tr>

          <tr data-tip={t("simulation.childMortalityTip")}>
            <td>
              <LockIconButton id="demographicChildMortalityRate" value={String(demographicChildMortalityRate)} />
            </td>
            <td>{t("simulation.childMortality")}</td>
            <td colSpan={2}>
              <SliderInput
                min="0"
                max="90"
                step="1"
                value={Math.round(demographicChildMortalityRate * 100)}
                onChange={v => setStoredMapSetting("demographicChildMortalityRate", Number(v) / 100, true)}
              />
            </td>
          </tr>

          <tr data-tip={t("simulation.conflictAutonomyTip")}>
            <td />
            <td>{t("simulation.conflictAutonomy")}</td>
            <td colSpan={2}>
              <label>
                <input
                  type="radio"
                  name="conflictAutonomy"
                  value="autonomous"
                  checked={conflictAutonomy === "autonomous"}
                  onChange={e => setConflictAutonomy(e.target.value)}
                />{" "}
                {t("simulation.autonomous")}
              </label>{" "}
              <label>
                <input
                  type="radio"
                  name="conflictAutonomy"
                  value="playerDirected"
                  checked={conflictAutonomy === "playerDirected"}
                  onChange={e => setConflictAutonomy(e.target.value)}
                />{" "}
                {t("simulation.playerDirected")}
              </label>{" "}
              <label>
                <input
                  type="radio"
                  name="conflictAutonomy"
                  value="peace"
                  checked={conflictAutonomy === "peace"}
                  onChange={e => setConflictAutonomy(e.target.value)}
                />{" "}
                {t("simulation.peace")}
              </label>
            </td>
          </tr>

          <tr data-tip={t("simulation.settlementRebuildPeopleTip")}>
            <td>
              <LockIconButton id="settlementRebuildPeople" />
            </td>
            <td>
              <label htmlFor="settlementRebuildPeople">{t("simulation.settlementRebuildPeople")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="settlementRebuildPeople"
                value={options.settlementRebuildPeople}
                onChange={e =>
                  updateOptionAndLock("settlementRebuildPeople", e.target.value as SettlementRebuildPeopleMode)
                }
              >
                {SETTLEMENT_REBUILD_PEOPLE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.settlementRebuildPeople_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>

          <tr data-tip={t("simulation.settlementRebuildShipsTip")}>
            <td>
              <LockIconButton id="settlementRebuildShips" />
            </td>
            <td>
              <label htmlFor="settlementRebuildShips">{t("simulation.settlementRebuildShips")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="settlementRebuildShips"
                value={options.settlementRebuildShips}
                onChange={e =>
                  updateOptionAndLock("settlementRebuildShips", e.target.value as SettlementRebuildShipsMode)
                }
              >
                {SETTLEMENT_REBUILD_SHIPS_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.settlementRebuildShips_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>

          <tr data-tip={t("simulation.warFrequencyTip")}>
            <td>
              <LockIconButton id="warFrequency" />
            </td>
            <td>{t("simulation.warFrequency")}</td>
            <td colSpan={2}>
              <SliderInput
                min="0"
                max="3"
                step="0.1"
                value={warFrequency}
                onChange={v => setRequestedMapSetting("warFrequency", Number(v), true)}
              />
            </td>
          </tr>

          <tr data-tip={t("simulation.technologyDevelopmentSpeedTip")}>
            <td>
              <LockIconButton id="technologyDevelopmentSpeed" value={String(technologyDevelopmentSpeed)} />
            </td>
            <td>{t("simulation.technologyDevelopmentSpeed")}</td>
            <td colSpan={2}>
              <SliderInput
                min={MIN_TECHNOLOGY_DEVELOPMENT_SPEED}
                max={MAX_TECHNOLOGY_DEVELOPMENT_SPEED}
                step="1"
                value={technologyDevelopmentSpeed}
                onChange={v =>
                  setStoredMapSetting("technologyDevelopmentSpeed", clampTechnologyDevelopmentSpeed(v), true)
                }
              />
            </td>
          </tr>

          <tr data-tip={t("simulation.technologyRequirementEaseTip")}>
            <td>
              <LockIconButton id="technologyRequirementEase" value={String(technologyRequirementEase)} />
            </td>
            <td>{t("simulation.technologyRequirementEase")}</td>
            <td colSpan={2}>
              <SliderInput
                id="technologyRequirementEase"
                min={MIN_TECHNOLOGY_REQUIREMENT_EASE}
                max={MAX_TECHNOLOGY_REQUIREMENT_EASE}
                step="1"
                value={technologyRequirementEase}
                onChange={v =>
                  setStoredMapSetting("technologyRequirementEase", clampTechnologyRequirementEase(v), true)
                }
              />
            </td>
          </tr>

          <tr data-tip={t("simulation.technologyArrivalsTip")}>
            <td />
            <td>
              <label htmlFor="technologyArrivals">{t("simulation.technologyArrivals")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="technologyArrivals"
                type="checkbox"
                checked={technologyArrivals}
                onChange={e => setTechnologyArrivalsState(setTechnologyArrivalsEnabled(e.target.checked))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.technologyArrivalYearsTip")}>
            <td />
            <td>{t("simulation.technologyArrivalYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="technologyArrivalYears"
                min={TECHNOLOGY_ARRIVAL_YEARS_LIMITS.min}
                max={TECHNOLOGY_ARRIVAL_YEARS_LIMITS.max}
                step={TECHNOLOGY_ARRIVAL_YEARS_LIMITS.step}
                value={technologyArrivalYears}
                onChange={v => setTechnologyArrivalYearsState(setTechnologyArrivalYears(Number(v)))}
              />
            </td>
          </tr>

          <tr data-tip={t("simulation.erroneousKnowledgeTip")}>
            <td />
            <td>
              <label htmlFor="erroneousKnowledge">{t("simulation.erroneousKnowledge")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="erroneousKnowledge"
                type="checkbox"
                checked={erroneousKnowledge}
                onChange={e => setErroneousKnowledgeState(setErroneousKnowledgeEnabled(e.target.checked))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.erroneousAbandonmentRateTip")}>
            <td />
            <td>{t("simulation.erroneousAbandonmentRate")}</td>
            <td colSpan={2}>
              <SliderInput
                id="erroneousAbandonmentRate"
                min={ERRONEOUS_ABANDONMENT_RATE_LIMITS.min * 100}
                max={ERRONEOUS_ABANDONMENT_RATE_LIMITS.max * 100}
                step={ERRONEOUS_ABANDONMENT_RATE_LIMITS.step * 100}
                value={Math.round(erroneousAbandonmentRate * 100)}
                onChange={v => {
                  const rate = Number(v) / 100;
                  if (Number.isFinite(rate)) setErroneousAbandonmentRateState(setErroneousAbandonmentRate(rate));
                }}
              />
            </td>
          </tr>

          <tr>
            <td colSpan={4}>
              <p data-tip={t("simulation.currencyHeadingTip")}>{t("simulation.currencyHeading")}</p>
            </td>
          </tr>
          <tr data-tip={t("simulation.goldToSilverTip")}>
            <td>
              <LockIconButton id="goldToSilverRate" value={String(goldToSilverRate)} />
            </td>
            <td>
              <label htmlFor="goldToSilverRate">{t("simulation.oneGoldPiece")}</label>
            </td>
            <td>
              ={" "}
              <input
                id="goldToSilverRate"
                type="number"
                min={MIN_CURRENCY_EXCHANGE_RATE}
                step="1"
                value={goldToSilverRate}
                onChange={e => updateCurrencyRate("goldToSilverRate", e.target.value)}
              />
            </td>
            <td>{t("simulation.silverPieces")}</td>
          </tr>
          <tr data-tip={t("simulation.silverToCopperTip")}>
            <td>
              <LockIconButton id="silverToCopperRate" value={String(silverToCopperRate)} />
            </td>
            <td>
              <label htmlFor="silverToCopperRate">{t("simulation.oneSilverPiece")}</label>
            </td>
            <td>
              ={" "}
              <input
                id="silverToCopperRate"
                type="number"
                min={MIN_CURRENCY_EXCHANGE_RATE}
                step="1"
                value={silverToCopperRate}
                onChange={e => updateCurrencyRate("silverToCopperRate", e.target.value)}
              />
            </td>
            <td>{t("simulation.copperPieces")}</td>
          </tr>

          <tr>
            <td colSpan={4}>
              <p data-tip={t("simulation.marketsHeadingTip")}>{t("simulation.marketsHeading")}</p>
            </td>
          </tr>
          <tr data-tip={t("simulation.marketFoundingSpacingTip")}>
            <td />
            <td>{t("simulation.marketFoundingSpacing")}</td>
            <td>
              <SliderInput
                id="marketFoundingSpacing"
                min={MARKET_SETTING_LIMITS.foundingSpacingFactor.min}
                max={MARKET_SETTING_LIMITS.foundingSpacingFactor.max}
                step={MARKET_SETTING_LIMITS.foundingSpacingFactor.step}
                value={marketSettings.foundingSpacingFactor}
                onChange={v => updateMarketSetting("foundingSpacingFactor", v)}
              />
            </td>
            <td>
              {t("simulation.marketFoundingSpacingDistance", {
                distance: Math.round(generationSpacing * marketSettings.foundingSpacingFactor)
              })}
            </td>
          </tr>
          <tr data-tip={t("simulation.marketDissolveWealthShareTip")}>
            <td />
            <td>{t("simulation.marketDissolveWealthShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="marketDissolveWealthShare"
                min={MARKET_SETTING_LIMITS.dissolveWealthShare.min * 100}
                max={MARKET_SETTING_LIMITS.dissolveWealthShare.max * 100}
                step={MARKET_SETTING_LIMITS.dissolveWealthShare.step * 100}
                value={Math.round(marketSettings.dissolveWealthShare * 100)}
                onChange={v => updateMarketSetting("dissolveWealthShare", String(Number(v) / 100))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.marketDissolveMonthsTip")}>
            <td />
            <td>{t("simulation.marketDissolveMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="marketDissolveMonths"
                min={MARKET_SETTING_LIMITS.dissolveMonths.min}
                max={MARKET_SETTING_LIMITS.dissolveMonths.max}
                step={MARKET_SETTING_LIMITS.dissolveMonths.step}
                value={marketSettings.dissolveMonths}
                onChange={v => updateMarketSetting("dissolveMonths", v)}
              />
            </td>
          </tr>

          <tr data-tip={t("simulation.marketDissolveCargoTip")}>
            <td />
            <td>
              <label htmlFor="marketDissolveCargo">{t("simulation.marketDissolveCargo")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="marketDissolveCargo"
                value={marketSettings.dissolveCargo}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      dissolveCargo: e.target.value as MarketDissolveCargoMode
                    })
                  )
                }
              >
                {MARKET_DISSOLVE_CARGO_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.marketDissolveCargo_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>

          <tr data-tip={t("simulation.marketSurplusReserveFactorTip")}>
            <td />
            <td>{t("simulation.marketSurplusReserveFactor")}</td>
            <td colSpan={2}>
              <SliderInput
                id="marketSurplusReserveFactor"
                min={MARKET_SETTING_LIMITS.surplusReserveFactor.min}
                max={MARKET_SETTING_LIMITS.surplusReserveFactor.max}
                step={MARKET_SETTING_LIMITS.surplusReserveFactor.step}
                value={marketSettings.surplusReserveFactor}
                onChange={v => updateMarketSetting("surplusReserveFactor", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.marketHarvestReserveMonthsTip")}>
            <td />
            <td>{t("simulation.marketHarvestReserveMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="marketHarvestReserveMonths"
                min={MARKET_SETTING_LIMITS.harvestReserveMonths.min}
                max={MARKET_SETTING_LIMITS.harvestReserveMonths.max}
                step={MARKET_SETTING_LIMITS.harvestReserveMonths.step}
                value={marketSettings.harvestReserveMonths}
                onChange={v => updateMarketSetting("harvestReserveMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.marketSurplusRuralWeightTip")}>
            <td />
            <td>{t("simulation.marketSurplusRuralWeight")}</td>
            <td colSpan={2}>
              <SliderInput
                id="marketSurplusRuralWeight"
                min={MARKET_SETTING_LIMITS.surplusRuralWeight.min * 100}
                max={MARKET_SETTING_LIMITS.surplusRuralWeight.max * 100}
                step={MARKET_SETTING_LIMITS.surplusRuralWeight.step * 100}
                value={Math.round(marketSettings.surplusRuralWeight * 100)}
                onChange={v => updateMarketSetting("surplusRuralWeight", String(Number(v) / 100))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.merchantProfitShareTip")}>
            <td />
            <td>{t("simulation.merchantProfitShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="merchantProfitShare"
                min={MARKET_SETTING_LIMITS.merchantProfitShare.min * 100}
                max={MARKET_SETTING_LIMITS.merchantProfitShare.max * 100}
                step={MARKET_SETTING_LIMITS.merchantProfitShare.step * 100}
                value={Math.round(marketSettings.merchantProfitShare * 100)}
                onChange={v => updateMarketSetting("merchantProfitShare", String(Number(v) / 100))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.merchantProfitUseTip")}>
            <td />
            <td>
              <label htmlFor="merchantProfitUse">{t("simulation.merchantProfitUse")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="merchantProfitUse"
                value={marketSettings.merchantProfitUse}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      merchantProfitUse: e.target.value as MerchantProfitUse
                    })
                  )
                }
              >
                {MERCHANT_PROFIT_USES.map(use => (
                  <option key={use} value={use}>
                    {t(`simulation.merchantProfitUse_${use}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.characterReserveTip")}>
            <td />
            <td>
              <label htmlFor="characterReserve">{t("simulation.characterReserve")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="characterReserve"
                value={marketSettings.characterReserve}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      characterReserve: e.target.value as CharacterReserveMode
                    })
                  )
                }
              >
                {CHARACTER_RESERVE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.characterReserve_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.merchantReserveYearsTip")}>
            <td />
            <td>{t("simulation.merchantReserveYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="merchantReserveYears"
                min={MARKET_SETTING_LIMITS.merchantReserveYears.min}
                max={MARKET_SETTING_LIMITS.merchantReserveYears.max}
                step={MARKET_SETTING_LIMITS.merchantReserveYears.step}
                value={marketSettings.merchantReserveYears}
                onChange={v => updateMarketSetting("merchantReserveYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.rulerReserveYearsTip")}>
            <td />
            <td>{t("simulation.rulerReserveYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="rulerReserveYears"
                min={MARKET_SETTING_LIMITS.rulerReserveYears.min}
                max={MARKET_SETTING_LIMITS.rulerReserveYears.max}
                step={MARKET_SETTING_LIMITS.rulerReserveYears.step}
                value={marketSettings.rulerReserveYears}
                onChange={v => updateMarketSetting("rulerReserveYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.officeReserveYearsTip")}>
            <td />
            <td>{t("simulation.officeReserveYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="officeReserveYears"
                min={MARKET_SETTING_LIMITS.officeReserveYears.min}
                max={MARKET_SETTING_LIMITS.officeReserveYears.max}
                step={MARKET_SETTING_LIMITS.officeReserveYears.step}
                value={marketSettings.officeReserveYears}
                onChange={v => updateMarketSetting("officeReserveYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.commanderReserveYearsTip")}>
            <td />
            <td>{t("simulation.commanderReserveYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="commanderReserveYears"
                min={MARKET_SETTING_LIMITS.commanderReserveYears.min}
                max={MARKET_SETTING_LIMITS.commanderReserveYears.max}
                step={MARKET_SETTING_LIMITS.commanderReserveYears.step}
                value={marketSettings.commanderReserveYears}
                onChange={v => updateMarketSetting("commanderReserveYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.commonReserveYearsTip")}>
            <td />
            <td>{t("simulation.commonReserveYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="commonReserveYears"
                min={MARKET_SETTING_LIMITS.commonReserveYears.min}
                max={MARKET_SETTING_LIMITS.commonReserveYears.max}
                step={MARKET_SETTING_LIMITS.commonReserveYears.step}
                value={marketSettings.commonReserveYears}
                onChange={v => updateMarketSetting("commonReserveYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.heirlessEstateTip")}>
            <td />
            <td>
              <label htmlFor="heirlessEstate">{t("simulation.heirlessEstate")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="heirlessEstate"
                value={marketSettings.heirlessEstate}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      heirlessEstate: e.target.value as HeirlessEstateMode
                    })
                  )
                }
              >
                {HEIRLESS_ESTATE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.heirlessEstate_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.estateClaimMonthsTip")}>
            <td />
            <td>{t("simulation.estateClaimMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="estateClaimMonths"
                min={MARKET_SETTING_LIMITS.estateClaimMonths.min}
                max={MARKET_SETTING_LIMITS.estateClaimMonths.max}
                step={MARKET_SETTING_LIMITS.estateClaimMonths.step}
                value={marketSettings.estateClaimMonths}
                onChange={v => updateMarketSetting("estateClaimMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.stateBudgetIncomeTip")}>
            <td />
            <td>
              <label htmlFor="stateBudgetIncome">{t("simulation.stateBudgetIncome")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="stateBudgetIncome"
                value={marketSettings.stateBudgetIncome}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      stateBudgetIncome: e.target.value as StateBudgetIncomeMode
                    })
                  )
                }
              >
                {STATE_BUDGET_INCOME_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.stateBudgetIncome_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.guildMasterSeatTip")}>
            <td />
            <td>
              <label htmlFor="guildMasterSeat">{t("simulation.guildMasterSeat")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="guildMasterSeat"
                value={marketSettings.guildMasterSeat}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      guildMasterSeat: e.target.value as GuildMasterSeatMode
                    })
                  )
                }
              >
                {GUILD_MASTER_SEAT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.guildMasterSeat_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.guildMasterIncomeTip")}>
            <td />
            <td>
              <label htmlFor="guildMasterIncome">{t("simulation.guildMasterIncome")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="guildMasterIncome"
                value={marketSettings.guildMasterIncome}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      guildMasterIncome: e.target.value as GuildMasterIncomeMode
                    })
                  )
                }
              >
                {GUILD_MASTER_INCOME_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.guildMasterIncome_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.guildMasterWorkshopShareTip")}>
            <td />
            <td>{t("simulation.guildMasterWorkshopShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="guildMasterWorkshopShare"
                min={MARKET_SETTING_LIMITS.guildMasterWorkshopShare.min}
                max={MARKET_SETTING_LIMITS.guildMasterWorkshopShare.max}
                step={MARKET_SETTING_LIMITS.guildMasterWorkshopShare.step}
                value={marketSettings.guildMasterWorkshopShare}
                onChange={v => updateMarketSetting("guildMasterWorkshopShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.guildMasterRetireRatioTip")}>
            <td />
            <td>{t("simulation.guildMasterRetireRatio")}</td>
            <td colSpan={2}>
              <SliderInput
                id="guildMasterRetireRatio"
                min={MARKET_SETTING_LIMITS.guildMasterRetireRatio.min}
                max={MARKET_SETTING_LIMITS.guildMasterRetireRatio.max}
                step={MARKET_SETTING_LIMITS.guildMasterRetireRatio.step}
                value={marketSettings.guildMasterRetireRatio}
                onChange={v => updateMarketSetting("guildMasterRetireRatio", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.hayTradeTip")}>
            <td />
            <td>
              <label htmlFor="hayTrade">{t("simulation.hayTrade")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="hayTrade"
                value={marketSettings.hayTrade}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      hayTrade: e.target.value as HayTradeMode
                    })
                  )
                }
              >
                {HAY_TRADE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.hayTrade_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.hayPaymentTip")}>
            <td />
            <td>
              <label htmlFor="hayPayment">{t("simulation.hayPayment")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="hayPayment"
                value={marketSettings.hayPayment}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      hayPayment: e.target.value as HayPaymentMode
                    })
                  )
                }
              >
                {HAY_PAYMENT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.hayPayment_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.craftSalePaymentTip")}>
            <td />
            <td>
              <label htmlFor="craftSalePayment">{t("simulation.craftSalePayment")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="craftSalePayment"
                value={marketSettings.craftSalePayment}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      craftSalePayment: e.target.value as CraftSalePaymentMode
                    })
                  )
                }
              >
                {CRAFT_SALE_PAYMENT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.craftSalePayment_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainRepaymentTip")}>
            <td />
            <td>
              <label htmlFor="grainRepayment">{t("simulation.grainRepayment")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainRepayment"
                value={marketSettings.grainRepayment}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainRepayment: e.target.value as GrainRepaymentMode
                    })
                  )
                }
              >
                {GRAIN_REPAYMENT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainRepayment_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainPurchaseCapTip")}>
            <td />
            <td>
              <label htmlFor="grainPurchaseCap">{t("simulation.grainPurchaseCap")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainPurchaseCap"
                value={marketSettings.grainPurchaseCap}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainPurchaseCap: e.target.value as GrainPurchaseCapMode
                    })
                  )
                }
              >
                {GRAIN_PURCHASE_CAP_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainPurchaseCap_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainArbitrageTip")}>
            <td />
            <td>
              <label htmlFor="grainArbitrage">{t("simulation.grainArbitrage")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainArbitrage"
                value={marketSettings.grainArbitrage}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainArbitrage: e.target.value as GrainArbitrageMode
                    })
                  )
                }
              >
                {GRAIN_ARBITRAGE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainArbitrage_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainDearthEmbargoTip")}>
            <td />
            <td>
              <label htmlFor="grainDearthEmbargo">{t("simulation.grainDearthEmbargo")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainDearthEmbargo"
                value={marketSettings.grainDearthEmbargo}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainDearthEmbargo: e.target.value as GrainDearthEmbargoMode
                    })
                  )
                }
              >
                {GRAIN_DEARTH_EMBARGO_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainDearthEmbargo_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainVillageLimitTip")}>
            <td />
            <td>
              <label htmlFor="grainVillageLimit">{t("simulation.grainVillageLimit")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainVillageLimit"
                value={marketSettings.grainVillageLimit}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainVillageLimit: e.target.value as GrainVillageLimitMode
                    })
                  )
                }
              >
                {GRAIN_VILLAGE_LIMIT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainVillageLimit_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainTradeFinanceTip")}>
            <td />
            <td>
              <label htmlFor="grainTradeFinance">{t("simulation.grainTradeFinance")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainTradeFinance"
                value={marketSettings.grainTradeFinance}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainTradeFinance: e.target.value as GrainTradeFinanceMode
                    })
                  )
                }
              >
                {GRAIN_TRADE_FINANCE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainTradeFinance_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainPriceDemandTip")}>
            <td />
            <td>
              <label htmlFor="grainPriceDemand">{t("simulation.grainPriceDemand")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainPriceDemand"
                value={marketSettings.grainPriceDemand}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainPriceDemand: e.target.value as GrainPriceDemandMode
                    })
                  )
                }
              >
                {GRAIN_PRICE_DEMAND_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainPriceDemand_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainUnpaidDemandMonthsTip")}>
            <td />
            <td>{t("simulation.grainUnpaidDemandMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="grainUnpaidDemandMonths"
                min={MARKET_SETTING_LIMITS.grainUnpaidDemandMonths.min}
                max={MARKET_SETTING_LIMITS.grainUnpaidDemandMonths.max}
                step={MARKET_SETTING_LIMITS.grainUnpaidDemandMonths.step}
                value={marketSettings.grainUnpaidDemandMonths}
                onChange={v => updateMarketSetting("grainUnpaidDemandMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.grainMerchantUnpaidLimitTip")}>
            <td />
            <td>{t("simulation.grainMerchantUnpaidLimit")}</td>
            <td colSpan={2}>
              <SliderInput
                id="grainMerchantUnpaidLimit"
                min={MARKET_SETTING_LIMITS.grainMerchantUnpaidLimit.min}
                max={MARKET_SETTING_LIMITS.grainMerchantUnpaidLimit.max}
                step={MARKET_SETTING_LIMITS.grainMerchantUnpaidLimit.step}
                value={marketSettings.grainMerchantUnpaidLimit}
                onChange={v => updateMarketSetting("grainMerchantUnpaidLimit", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.grainDebtRepaymentTip")}>
            <td />
            <td>
              <label htmlFor="grainDebtRepayment">{t("simulation.grainDebtRepayment")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainDebtRepayment"
                value={marketSettings.grainDebtRepayment}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainDebtRepayment: e.target.value as GrainDebtRepaymentMode
                    })
                  )
                }
              >
                {GRAIN_DEBT_REPAYMENT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainDebtRepayment_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainChurchAlmsTip")}>
            <td />
            <td>
              <label htmlFor="grainChurchAlms">{t("simulation.grainChurchAlms")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainChurchAlms"
                value={marketSettings.grainChurchAlms}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainChurchAlms: e.target.value as GrainChurchAlmsMode
                    })
                  )
                }
              >
                {GRAIN_CHURCH_ALMS_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainChurchAlms_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.churchAlmsShareTip")}>
            <td />
            <td>{t("simulation.churchAlmsShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="churchAlmsShare"
                min={MARKET_SETTING_LIMITS.churchAlmsShare.min}
                max={MARKET_SETTING_LIMITS.churchAlmsShare.max}
                step={MARKET_SETTING_LIMITS.churchAlmsShare.step}
                value={marketSettings.churchAlmsShare}
                onChange={v => updateMarketSetting("churchAlmsShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.grainTownReliefTip")}>
            <td />
            <td>
              <label htmlFor="grainTownRelief">{t("simulation.grainTownRelief")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainTownRelief"
                value={marketSettings.grainTownRelief}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainTownRelief: e.target.value as GrainTownReliefMode
                    })
                  )
                }
              >
                {GRAIN_TOWN_RELIEF_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainTownRelief_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainReliefPriceMultipleTip")}>
            <td />
            <td>{t("simulation.grainReliefPriceMultiple")}</td>
            <td colSpan={2}>
              <SliderInput
                id="grainReliefPriceMultiple"
                min={MARKET_SETTING_LIMITS.grainReliefPriceMultiple.min}
                max={MARKET_SETTING_LIMITS.grainReliefPriceMultiple.max}
                step={MARKET_SETTING_LIMITS.grainReliefPriceMultiple.step}
                value={marketSettings.grainReliefPriceMultiple}
                onChange={v => updateMarketSetting("grainReliefPriceMultiple", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.grainMerchantCreditBasisTip")}>
            <td />
            <td>
              <label htmlFor="grainMerchantCreditBasis">{t("simulation.grainMerchantCreditBasis")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainMerchantCreditBasis"
                value={marketSettings.grainMerchantCreditBasis}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainMerchantCreditBasis: e.target.value as GrainMerchantCreditBasis
                    })
                  )
                }
              >
                {GRAIN_MERCHANT_CREDIT_BASES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainMerchantCreditBasis_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grainMerchantCreditMonthsTip")}>
            <td />
            <td>{t("simulation.grainMerchantCreditMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="grainMerchantCreditMonths"
                min={MARKET_SETTING_LIMITS.grainMerchantCreditMonths.min}
                max={MARKET_SETTING_LIMITS.grainMerchantCreditMonths.max}
                step={MARKET_SETTING_LIMITS.grainMerchantCreditMonths.step}
                value={marketSettings.grainMerchantCreditMonths}
                onChange={v => updateMarketSetting("grainMerchantCreditMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.grainTransitLossPerYearTip")}>
            <td />
            <td>{t("simulation.grainTransitLossPerYear")}</td>
            <td colSpan={2}>
              <SliderInput
                id="grainTransitLossPerYear"
                min={MARKET_SETTING_LIMITS.grainTransitLossPerYear.min}
                max={MARKET_SETTING_LIMITS.grainTransitLossPerYear.max}
                step={MARKET_SETTING_LIMITS.grainTransitLossPerYear.step}
                value={marketSettings.grainTransitLossPerYear}
                onChange={v => updateMarketSetting("grainTransitLossPerYear", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.landFreightPercentPerKmTip")}>
            <td />
            <td>{t("simulation.landFreightPercentPerKm")}</td>
            <td colSpan={2}>
              <SliderInput
                id="landFreightPercentPerKm"
                min={MARKET_SETTING_LIMITS.landFreightPercentPerKm.min}
                max={MARKET_SETTING_LIMITS.landFreightPercentPerKm.max}
                step={MARKET_SETTING_LIMITS.landFreightPercentPerKm.step}
                value={marketSettings.landFreightPercentPerKm}
                onChange={v => updateMarketSetting("landFreightPercentPerKm", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.seaFreightFactorTip")}>
            <td />
            <td>{t("simulation.seaFreightFactor")}</td>
            <td colSpan={2}>
              <SliderInput
                id="seaFreightFactor"
                min={MARKET_SETTING_LIMITS.seaFreightFactor.min}
                max={MARKET_SETTING_LIMITS.seaFreightFactor.max}
                step={MARKET_SETTING_LIMITS.seaFreightFactor.step}
                value={marketSettings.seaFreightFactor}
                onChange={v => updateMarketSetting("seaFreightFactor", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.riverFreightFactorTip")}>
            <td />
            <td>{t("simulation.riverFreightFactor")}</td>
            <td colSpan={2}>
              <SliderInput
                id="riverFreightFactor"
                min={MARKET_SETTING_LIMITS.riverFreightFactor.min}
                max={MARKET_SETTING_LIMITS.riverFreightFactor.max}
                step={MARKET_SETTING_LIMITS.riverFreightFactor.step}
                value={marketSettings.riverFreightFactor}
                onChange={v => updateMarketSetting("riverFreightFactor", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.mineHaulageFreightTip")}>
            <td />
            <td>
              <label htmlFor="mineHaulageFreight">{t("simulation.mineHaulageFreight")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="mineHaulageFreight"
                type="checkbox"
                checked={mineHaulageFreight}
                onChange={e => setMineHaulageFreightState(setMineHaulageFreightEnabled(e.target.checked))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.extractionHiringPriceMonthsTip")}>
            <td />
            <td>{t("simulation.extractionHiringPriceMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="extractionHiringPriceMonths"
                min={MARKET_SETTING_LIMITS.extractionHiringPriceMonths.min}
                max={MARKET_SETTING_LIMITS.extractionHiringPriceMonths.max}
                step={MARKET_SETTING_LIMITS.extractionHiringPriceMonths.step}
                value={marketSettings.extractionHiringPriceMonths}
                onChange={v => updateMarketSetting("extractionHiringPriceMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.extractionCrewReviewMonthsTip")}>
            <td />
            <td>{t("simulation.extractionCrewReviewMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="extractionCrewReviewMonths"
                min={MARKET_SETTING_LIMITS.extractionCrewReviewMonths.min}
                max={MARKET_SETTING_LIMITS.extractionCrewReviewMonths.max}
                step={MARKET_SETTING_LIMITS.extractionCrewReviewMonths.step}
                value={marketSettings.extractionCrewReviewMonths}
                onChange={v => updateMarketSetting("extractionCrewReviewMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.smelterHiringBasisTip")}>
            <td />
            <td>
              <label htmlFor="smelterHiringBasis">{t("simulation.smelterHiringBasis")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="smelterHiringBasis"
                value={marketSettings.smelterHiringBasis}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      smelterHiringBasis: e.target.value as HiringBasisMode
                    })
                  )
                }
              >
                {HIRING_BASIS_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.smelterHiringBasis_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.smelterHiringStockMonthsTip")}>
            <td />
            <td>{t("simulation.smelterHiringStockMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="smelterHiringStockMonths"
                min={MARKET_SETTING_LIMITS.smelterHiringStockMonths.min}
                max={MARKET_SETTING_LIMITS.smelterHiringStockMonths.max}
                step={MARKET_SETTING_LIMITS.smelterHiringStockMonths.step}
                value={marketSettings.smelterHiringStockMonths}
                onChange={v => updateMarketSetting("smelterHiringStockMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.smelterHiringFloorStockMonthsTip")}>
            <td />
            <td>{t("simulation.smelterHiringFloorStockMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="smelterHiringFloorStockMonths"
                min={MARKET_SETTING_LIMITS.smelterHiringFloorStockMonths.min}
                max={MARKET_SETTING_LIMITS.smelterHiringFloorStockMonths.max}
                step={MARKET_SETTING_LIMITS.smelterHiringFloorStockMonths.step}
                value={marketSettings.smelterHiringFloorStockMonths}
                onChange={v => updateMarketSetting("smelterHiringFloorStockMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.mineHiringBasisTip")}>
            <td />
            <td>
              <label htmlFor="mineHiringBasis">{t("simulation.mineHiringBasis")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="mineHiringBasis"
                value={marketSettings.mineHiringBasis}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      mineHiringBasis: e.target.value as MineHiringBasisMode
                    })
                  )
                }
              >
                {MINE_HIRING_BASIS_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.mineHiringBasis_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.mineHiringStockMonthsTip")}>
            <td />
            <td>{t("simulation.mineHiringStockMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="mineHiringStockMonths"
                min={MARKET_SETTING_LIMITS.mineHiringStockMonths.min}
                max={MARKET_SETTING_LIMITS.mineHiringStockMonths.max}
                step={MARKET_SETTING_LIMITS.mineHiringStockMonths.step}
                value={marketSettings.mineHiringStockMonths}
                onChange={v => updateMarketSetting("mineHiringStockMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.mineHiringFloorStockMonthsTip")}>
            <td />
            <td>{t("simulation.mineHiringFloorStockMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="mineHiringFloorStockMonths"
                min={MARKET_SETTING_LIMITS.mineHiringFloorStockMonths.min}
                max={MARKET_SETTING_LIMITS.mineHiringFloorStockMonths.max}
                step={MARKET_SETTING_LIMITS.mineHiringFloorStockMonths.step}
                value={marketSettings.mineHiringFloorStockMonths}
                onChange={v => updateMarketSetting("mineHiringFloorStockMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.householdGoodsPaymentTip")}>
            <td />
            <td>
              <label htmlFor="householdGoodsPayment">{t("simulation.householdGoodsPayment")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="householdGoodsPayment"
                value={marketSettings.householdGoodsPayment}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      householdGoodsPayment: e.target.value as HouseholdGoodsPaymentMode
                    })
                  )
                }
              >
                {HOUSEHOLD_GOODS_PAYMENT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.householdGoodsPayment_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralGoodsCreditMonthsTip")}>
            <td />
            <td>{t("simulation.ruralGoodsCreditMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralGoodsCreditMonths"
                min={MARKET_SETTING_LIMITS.ruralGoodsCreditMonths.min}
                max={MARKET_SETTING_LIMITS.ruralGoodsCreditMonths.max}
                step={MARKET_SETTING_LIMITS.ruralGoodsCreditMonths.step}
                value={marketSettings.ruralGoodsCreditMonths}
                onChange={v => updateMarketSetting("ruralGoodsCreditMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townGoodsCreditMonthsTip")}>
            <td />
            <td>{t("simulation.townGoodsCreditMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townGoodsCreditMonths"
                min={MARKET_SETTING_LIMITS.townGoodsCreditMonths.min}
                max={MARKET_SETTING_LIMITS.townGoodsCreditMonths.max}
                step={MARKET_SETTING_LIMITS.townGoodsCreditMonths.step}
                value={marketSettings.townGoodsCreditMonths}
                onChange={v => updateMarketSetting("townGoodsCreditMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.freeGoodsTownPaymentTip")}>
            <td />
            <td>
              <label htmlFor="freeGoodsTownPayment">{t("simulation.freeGoodsTownPayment")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="freeGoodsTownPayment"
                value={marketSettings.freeGoodsTownPayment}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      freeGoodsTownPayment: e.target.value as FreeGoodsTownPaymentMode
                    })
                  )
                }
              >
                {FREE_GOODS_TOWN_PAYMENT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.freeGoodsTownPayment_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralTownSpendingTip")}>
            <td />
            <td>
              <label htmlFor="ruralTownSpending">{t("simulation.ruralTownSpending")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="ruralTownSpending"
                value={marketSettings.ruralTownSpending}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      ruralTownSpending: e.target.value as RuralTownSpendingMode
                    })
                  )
                }
              >
                {RURAL_TOWN_SPENDING_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.ruralTownSpending_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralPurseMonthsTip")}>
            <td />
            <td>{t("simulation.ruralPurseMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralPurseMonths"
                min={MARKET_SETTING_LIMITS.ruralPurseMonths.min}
                max={MARKET_SETTING_LIMITS.ruralPurseMonths.max}
                step={MARKET_SETTING_LIMITS.ruralPurseMonths.step}
                value={marketSettings.ruralPurseMonths}
                onChange={v => updateMarketSetting("ruralPurseMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.urbanHouseholdReserveMonthsTip")}>
            <td />
            <td>{t("simulation.urbanHouseholdReserveMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="urbanHouseholdReserveMonths"
                min={MARKET_SETTING_LIMITS.urbanHouseholdReserveMonths.min}
                max={MARKET_SETTING_LIMITS.urbanHouseholdReserveMonths.max}
                step={MARKET_SETTING_LIMITS.urbanHouseholdReserveMonths.step}
                value={marketSettings.urbanHouseholdReserveMonths}
                onChange={v => updateMarketSetting("urbanHouseholdReserveMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralSpendElasticityAboveTip")}>
            <td />
            <td>{t("simulation.ruralSpendElasticityAbove")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralSpendElasticityAbove"
                min={MARKET_SETTING_LIMITS.ruralSpendElasticityAbove.min}
                max={MARKET_SETTING_LIMITS.ruralSpendElasticityAbove.max}
                step={MARKET_SETTING_LIMITS.ruralSpendElasticityAbove.step}
                value={marketSettings.ruralSpendElasticityAbove}
                onChange={v => updateMarketSetting("ruralSpendElasticityAbove", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralSpendElasticityBelowTip")}>
            <td />
            <td>{t("simulation.ruralSpendElasticityBelow")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralSpendElasticityBelow"
                min={MARKET_SETTING_LIMITS.ruralSpendElasticityBelow.min}
                max={MARKET_SETTING_LIMITS.ruralSpendElasticityBelow.max}
                step={MARKET_SETTING_LIMITS.ruralSpendElasticityBelow.step}
                value={marketSettings.ruralSpendElasticityBelow}
                onChange={v => updateMarketSetting("ruralSpendElasticityBelow", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralTownNeedStapleKgTip")}>
            <td />
            <td>{t("simulation.ruralTownNeedStapleKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralTownNeedStapleKg"
                min={MARKET_SETTING_LIMITS.ruralTownNeedStapleKg.min}
                max={MARKET_SETTING_LIMITS.ruralTownNeedStapleKg.max}
                step={MARKET_SETTING_LIMITS.ruralTownNeedStapleKg.step}
                value={marketSettings.ruralTownNeedStapleKg}
                onChange={v => updateMarketSetting("ruralTownNeedStapleKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralTownServicesTip")}>
            <td />
            <td>{t("simulation.ruralTownServices")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralTownServices"
                min={MARKET_SETTING_LIMITS.ruralTownServices.min}
                max={MARKET_SETTING_LIMITS.ruralTownServices.max}
                step={MARKET_SETTING_LIMITS.ruralTownServices.step}
                value={marketSettings.ruralTownServices}
                onChange={v => updateMarketSetting("ruralTownServices", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralTownPaymentShareTip")}>
            <td />
            <td>{t("simulation.ruralTownPaymentShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralTownPaymentShare"
                min={MARKET_SETTING_LIMITS.ruralTownPaymentShare.min}
                max={MARKET_SETTING_LIMITS.ruralTownPaymentShare.max}
                step={MARKET_SETTING_LIMITS.ruralTownPaymentShare.step}
                value={marketSettings.ruralTownPaymentShare}
                onChange={v => updateMarketSetting("ruralTownPaymentShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralImputedRentTip")}>
            <td />
            <td>{t("simulation.ruralImputedRent")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralImputedRent"
                min={MARKET_SETTING_LIMITS.ruralImputedRent.min}
                max={MARKET_SETTING_LIMITS.ruralImputedRent.max}
                step={MARKET_SETTING_LIMITS.ruralImputedRent.step}
                value={marketSettings.ruralImputedRent}
                onChange={v => updateMarketSetting("ruralImputedRent", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.farmToolKgPerHectareTip")}>
            <td />
            <td>{t("simulation.farmToolKgPerHectare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="farmToolKgPerHectare"
                min={MARKET_SETTING_LIMITS.farmToolKgPerHectare.min}
                max={MARKET_SETTING_LIMITS.farmToolKgPerHectare.max}
                step={MARKET_SETTING_LIMITS.farmToolKgPerHectare.step}
                value={marketSettings.farmToolKgPerHectare}
                onChange={v => updateMarketSetting("farmToolKgPerHectare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.farmToolShortfallLabourTip")}>
            <td />
            <td>{t("simulation.farmToolShortfallLabour")}</td>
            <td colSpan={2}>
              <SliderInput
                id="farmToolShortfallLabour"
                min={MARKET_SETTING_LIMITS.farmToolShortfallLabour.min}
                max={MARKET_SETTING_LIMITS.farmToolShortfallLabour.max}
                step={MARKET_SETTING_LIMITS.farmToolShortfallLabour.step}
                value={marketSettings.farmToolShortfallLabour}
                onChange={v => updateMarketSetting("farmToolShortfallLabour", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ironToolsKnownDemandShareTip")}>
            <td />
            <td>{t("simulation.ironToolsKnownDemandShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ironToolsKnownDemandShare"
                min={MARKET_SETTING_LIMITS.ironToolsKnownDemandShare.min}
                max={MARKET_SETTING_LIMITS.ironToolsKnownDemandShare.max}
                step={MARKET_SETTING_LIMITS.ironToolsKnownDemandShare.step}
                value={marketSettings.ironToolsKnownDemandShare}
                onChange={v => updateMarketSetting("ironToolsKnownDemandShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ironToolsDemonstratedDemandShareTip")}>
            <td />
            <td>{t("simulation.ironToolsDemonstratedDemandShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ironToolsDemonstratedDemandShare"
                min={MARKET_SETTING_LIMITS.ironToolsDemonstratedDemandShare.min}
                max={MARKET_SETTING_LIMITS.ironToolsDemonstratedDemandShare.max}
                step={MARKET_SETTING_LIMITS.ironToolsDemonstratedDemandShare.step}
                value={marketSettings.ironToolsDemonstratedDemandShare}
                onChange={v => updateMarketSetting("ironToolsDemonstratedDemandShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townToolsKgPerPersonTip")}>
            <td />
            <td>{t("simulation.townToolsKgPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townToolsKgPerPerson"
                min={MARKET_SETTING_LIMITS.townToolsKgPerPerson.min}
                max={MARKET_SETTING_LIMITS.townToolsKgPerPerson.max}
                step={MARKET_SETTING_LIMITS.townToolsKgPerPerson.step}
                value={marketSettings.townToolsKgPerPerson}
                onChange={v => updateMarketSetting("townToolsKgPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townToolShortfallLabourTip")}>
            <td />
            <td>{t("simulation.townToolShortfallLabour")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townToolShortfallLabour"
                min={MARKET_SETTING_LIMITS.townToolShortfallLabour.min}
                max={MARKET_SETTING_LIMITS.townToolShortfallLabour.max}
                step={MARKET_SETTING_LIMITS.townToolShortfallLabour.step}
                value={marketSettings.townToolShortfallLabour}
                onChange={v => updateMarketSetting("townToolShortfallLabour", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townToolShortfallTechniqueTip")}>
            <td />
            <td>{t("simulation.townToolShortfallTechnique")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townToolShortfallTechnique"
                min={MARKET_SETTING_LIMITS.townToolShortfallTechnique.min}
                max={MARKET_SETTING_LIMITS.townToolShortfallTechnique.max}
                step={MARKET_SETTING_LIMITS.townToolShortfallTechnique.step}
                value={marketSettings.townToolShortfallTechnique}
                onChange={v => updateMarketSetting("townToolShortfallTechnique", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.startToolsStockMonthsTip")}>
            <td />
            <td>{t("simulation.startToolsStockMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="startToolsStockMonths"
                min={MARKET_SETTING_LIMITS.startToolsStockMonths.min}
                max={MARKET_SETTING_LIMITS.startToolsStockMonths.max}
                step={MARKET_SETTING_LIMITS.startToolsStockMonths.step}
                value={marketSettings.startToolsStockMonths}
                onChange={v => updateMarketSetting("startToolsStockMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.startToolsTreasuryShareTip")}>
            <td />
            <td>{t("simulation.startToolsTreasuryShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="startToolsTreasuryShare"
                min={MARKET_SETTING_LIMITS.startToolsTreasuryShare.min}
                max={MARKET_SETTING_LIMITS.startToolsTreasuryShare.max}
                step={MARKET_SETTING_LIMITS.startToolsTreasuryShare.step}
                value={marketSettings.startToolsTreasuryShare}
                onChange={v => updateMarketSetting("startToolsTreasuryShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.armsKgPerSoldierTip")}>
            <td />
            <td>{t("simulation.armsKgPerSoldier")}</td>
            <td colSpan={2}>
              <SliderInput
                id="armsKgPerSoldier"
                min={MARKET_SETTING_LIMITS.armsKgPerSoldier.min}
                max={MARKET_SETTING_LIMITS.armsKgPerSoldier.max}
                step={MARKET_SETTING_LIMITS.armsKgPerSoldier.step}
                value={marketSettings.armsKgPerSoldier}
                onChange={v => updateMarketSetting("armsKgPerSoldier", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.militiaArmsKgPerPersonTip")}>
            <td />
            <td>{t("simulation.militiaArmsKgPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="militiaArmsKgPerPerson"
                min={MARKET_SETTING_LIMITS.militiaArmsKgPerPerson.min}
                max={MARKET_SETTING_LIMITS.militiaArmsKgPerPerson.max}
                step={MARKET_SETTING_LIMITS.militiaArmsKgPerPerson.step}
                value={marketSettings.militiaArmsKgPerPerson}
                onChange={v => updateMarketSetting("militiaArmsKgPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.armsLifetimeYearsTip")}>
            <td />
            <td>{t("simulation.armsLifetimeYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="armsLifetimeYears"
                min={MARKET_SETTING_LIMITS.armsLifetimeYears.min}
                max={MARKET_SETTING_LIMITS.armsLifetimeYears.max}
                step={MARKET_SETTING_LIMITS.armsLifetimeYears.step}
                value={marketSettings.armsLifetimeYears}
                onChange={v => updateMarketSetting("armsLifetimeYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.armsBuildUpYearsTip")}>
            <td />
            <td>{t("simulation.armsBuildUpYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="armsBuildUpYears"
                min={MARKET_SETTING_LIMITS.armsBuildUpYears.min}
                max={MARKET_SETTING_LIMITS.armsBuildUpYears.max}
                step={MARKET_SETTING_LIMITS.armsBuildUpYears.step}
                value={marketSettings.armsBuildUpYears}
                onChange={v => updateMarketSetting("armsBuildUpYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.harnessLifetimeYearsTip")}>
            <td />
            <td>{t("simulation.harnessLifetimeYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="harnessLifetimeYears"
                min={MARKET_SETTING_LIMITS.harnessLifetimeYears.min}
                max={MARKET_SETTING_LIMITS.harnessLifetimeYears.max}
                step={MARKET_SETTING_LIMITS.harnessLifetimeYears.step}
                value={marketSettings.harnessLifetimeYears}
                onChange={v => updateMarketSetting("harnessLifetimeYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townLeadKgPerPersonTip")}>
            <td />
            <td>{t("simulation.townLeadKgPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townLeadKgPerPerson"
                min={MARKET_SETTING_LIMITS.townLeadKgPerPerson.min}
                max={MARKET_SETTING_LIMITS.townLeadKgPerPerson.max}
                step={MARKET_SETTING_LIMITS.townLeadKgPerPerson.step}
                value={marketSettings.townLeadKgPerPerson}
                onChange={v => updateMarketSetting("townLeadKgPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.parishLeadKgPerPersonTip")}>
            <td />
            <td>{t("simulation.parishLeadKgPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="parishLeadKgPerPerson"
                min={MARKET_SETTING_LIMITS.parishLeadKgPerPerson.min}
                max={MARKET_SETTING_LIMITS.parishLeadKgPerPerson.max}
                step={MARKET_SETTING_LIMITS.parishLeadKgPerPerson.step}
                value={marketSettings.parishLeadKgPerPerson}
                onChange={v => updateMarketSetting("parishLeadKgPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townMasonryKgPerPersonTip")}>
            <td />
            <td>{t("simulation.townMasonryKgPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townMasonryKgPerPerson"
                min={MARKET_SETTING_LIMITS.townMasonryKgPerPerson.min}
                max={MARKET_SETTING_LIMITS.townMasonryKgPerPerson.max}
                step={MARKET_SETTING_LIMITS.townMasonryKgPerPerson.step}
                value={marketSettings.townMasonryKgPerPerson}
                onChange={v => updateMarketSetting("townMasonryKgPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townPewterKgPerPersonTip")}>
            <td />
            <td>{t("simulation.townPewterKgPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townPewterKgPerPerson"
                min={MARKET_SETTING_LIMITS.townPewterKgPerPerson.min}
                max={MARKET_SETTING_LIMITS.townPewterKgPerPerson.max}
                step={MARKET_SETTING_LIMITS.townPewterKgPerPerson.step}
                value={marketSettings.townPewterKgPerPerson}
                onChange={v => updateMarketSetting("townPewterKgPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.bronzeCastingsKgPerPersonTip")}>
            <td />
            <td>{t("simulation.bronzeCastingsKgPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="bronzeCastingsKgPerPerson"
                min={MARKET_SETTING_LIMITS.bronzeCastingsKgPerPerson.min}
                max={MARKET_SETTING_LIMITS.bronzeCastingsKgPerPerson.max}
                step={MARKET_SETTING_LIMITS.bronzeCastingsKgPerPerson.step}
                value={marketSettings.bronzeCastingsKgPerPerson}
                onChange={v => updateMarketSetting("bronzeCastingsKgPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.saltImportsTip")}>
            <td />
            <td>
              <label htmlFor="saltImports">{t("simulation.saltImports")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="saltImports"
                value={marketSettings.saltImports}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      saltImports: e.target.value as SaltImportMode
                    })
                  )
                }
              >
                {SALT_IMPORT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.saltImports_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.saltReserveMonthsTip")}>
            <td />
            <td>{t("simulation.saltReserveMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="saltReserveMonths"
                min={MARKET_SETTING_LIMITS.saltReserveMonths.min}
                max={MARKET_SETTING_LIMITS.saltReserveMonths.max}
                step={MARKET_SETTING_LIMITS.saltReserveMonths.step}
                value={marketSettings.saltReserveMonths}
                onChange={v => updateMarketSetting("saltReserveMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.saltCreditMonthsTip")}>
            <td />
            <td>{t("simulation.saltCreditMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="saltCreditMonths"
                min={MARKET_SETTING_LIMITS.saltCreditMonths.min}
                max={MARKET_SETTING_LIMITS.saltCreditMonths.max}
                step={MARKET_SETTING_LIMITS.saltCreditMonths.step}
                value={marketSettings.saltCreditMonths}
                onChange={v => updateMarketSetting("saltCreditMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.saltworksRentShareTip")}>
            <td />
            <td>{t("simulation.saltworksRentShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="saltworksRentShare"
                min={MARKET_SETTING_LIMITS.saltworksRentShare.min}
                max={MARKET_SETTING_LIMITS.saltworksRentShare.max}
                step={MARKET_SETTING_LIMITS.saltworksRentShare.step}
                value={marketSettings.saltworksRentShare}
                onChange={v => updateMarketSetting("saltworksRentShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.inlandHerbageSodiumTip")}>
            <td />
            <td>{t("simulation.inlandHerbageSodium")}</td>
            <td colSpan={2}>
              <SliderInput
                id="inlandHerbageSodium"
                min={MARKET_SETTING_LIMITS.inlandHerbageSodium.min}
                max={MARKET_SETTING_LIMITS.inlandHerbageSodium.max}
                step={MARKET_SETTING_LIMITS.inlandHerbageSodium.step}
                value={marketSettings.inlandHerbageSodium}
                onChange={v => updateMarketSetting("inlandHerbageSodium", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.coastalHerbageSodiumTip")}>
            <td />
            <td>{t("simulation.coastalHerbageSodium")}</td>
            <td colSpan={2}>
              <SliderInput
                id="coastalHerbageSodium"
                min={MARKET_SETTING_LIMITS.coastalHerbageSodium.min}
                max={MARKET_SETTING_LIMITS.coastalHerbageSodium.max}
                step={MARKET_SETTING_LIMITS.coastalHerbageSodium.step}
                value={marketSettings.coastalHerbageSodium}
                onChange={v => updateMarketSetting("coastalHerbageSodium", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.seaSprayDecayKmTip")}>
            <td />
            <td>{t("simulation.seaSprayDecayKm")}</td>
            <td colSpan={2}>
              <SliderInput
                id="seaSprayDecayKm"
                min={MARKET_SETTING_LIMITS.seaSprayDecayKm.min}
                max={MARKET_SETTING_LIMITS.seaSprayDecayKm.max}
                step={MARKET_SETTING_LIMITS.seaSprayDecayKm.step}
                value={marketSettings.seaSprayDecayKm}
                onChange={v => updateMarketSetting("seaSprayDecayKm", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.aridHerbageSodiumTip")}>
            <td />
            <td>{t("simulation.aridHerbageSodium")}</td>
            <td colSpan={2}>
              <SliderInput
                id="aridHerbageSodium"
                min={MARKET_SETTING_LIMITS.aridHerbageSodium.min}
                max={MARKET_SETTING_LIMITS.aridHerbageSodium.max}
                step={MARKET_SETTING_LIMITS.aridHerbageSodium.step}
                value={marketSettings.aridHerbageSodium}
                onChange={v => updateMarketSetting("aridHerbageSodium", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.saltLickShareTip")}>
            <td />
            <td>{t("simulation.saltLickShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="saltLickShare"
                min={MARKET_SETTING_LIMITS.saltLickShare.min}
                max={MARKET_SETTING_LIMITS.saltLickShare.max}
                step={MARKET_SETTING_LIMITS.saltLickShare.step}
                value={marketSettings.saltLickShare}
                onChange={v => updateMarketSetting("saltLickShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.livestockSaltReserveMonthsTip")}>
            <td />
            <td>{t("simulation.livestockSaltReserveMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="livestockSaltReserveMonths"
                min={MARKET_SETTING_LIMITS.livestockSaltReserveMonths.min}
                max={MARKET_SETTING_LIMITS.livestockSaltReserveMonths.max}
                step={MARKET_SETTING_LIMITS.livestockSaltReserveMonths.step}
                value={marketSettings.livestockSaltReserveMonths}
                onChange={v => updateMarketSetting("livestockSaltReserveMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.saltMilkLossTip")}>
            <td />
            <td>{t("simulation.saltMilkLoss")}</td>
            <td colSpan={2}>
              <SliderInput
                id="saltMilkLoss"
                min={MARKET_SETTING_LIMITS.saltMilkLoss.min}
                max={MARKET_SETTING_LIMITS.saltMilkLoss.max}
                step={MARKET_SETTING_LIMITS.saltMilkLoss.step}
                value={marketSettings.saltMilkLoss}
                onChange={v => updateMarketSetting("saltMilkLoss", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.saltMaxCarcassLossTip")}>
            <td />
            <td>{t("simulation.saltMaxCarcassLoss")}</td>
            <td colSpan={2}>
              <SliderInput
                id="saltMaxCarcassLoss"
                min={MARKET_SETTING_LIMITS.saltMaxCarcassLoss.min}
                max={MARKET_SETTING_LIMITS.saltMaxCarcassLoss.max}
                step={MARKET_SETTING_LIMITS.saltMaxCarcassLoss.step}
                value={marketSettings.saltMaxCarcassLoss}
                onChange={v => updateMarketSetting("saltMaxCarcassLoss", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.saltBirthLossTip")}>
            <td />
            <td>{t("simulation.saltBirthLoss")}</td>
            <td colSpan={2}>
              <SliderInput
                id="saltBirthLoss"
                min={MARKET_SETTING_LIMITS.saltBirthLoss.min}
                max={MARKET_SETTING_LIMITS.saltBirthLoss.max}
                step={MARKET_SETTING_LIMITS.saltBirthLoss.step}
                value={marketSettings.saltBirthLoss}
                onChange={v => updateMarketSetting("saltBirthLoss", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.saltCullThresholdTip")}>
            <td />
            <td>{t("simulation.saltCullThreshold")}</td>
            <td colSpan={2}>
              <SliderInput
                id="saltCullThreshold"
                min={MARKET_SETTING_LIMITS.saltCullThreshold.min}
                max={MARKET_SETTING_LIMITS.saltCullThreshold.max}
                step={MARKET_SETTING_LIMITS.saltCullThreshold.step}
                value={marketSettings.saltCullThreshold}
                onChange={v => updateMarketSetting("saltCullThreshold", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.saltDeathMonthsTip")}>
            <td />
            <td>{t("simulation.saltDeathMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="saltDeathMonths"
                min={MARKET_SETTING_LIMITS.saltDeathMonths.min}
                max={MARKET_SETTING_LIMITS.saltDeathMonths.max}
                step={MARKET_SETTING_LIMITS.saltDeathMonths.step}
                value={marketSettings.saltDeathMonths}
                onChange={v => updateMarketSetting("saltDeathMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.footwearDemandTip")}>
            <td />
            <td>
              <label htmlFor="footwearDemand">{t("simulation.footwearDemand")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="footwearDemand"
                value={marketSettings.footwearDemand}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      footwearDemand: e.target.value as FootwearDemandMode
                    })
                  )
                }
              >
                {FOOTWEAR_DEMAND_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.footwearDemand_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.footwearPairsPerPersonTip")}>
            <td />
            <td>{t("simulation.footwearPairsPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="footwearPairsPerPerson"
                min={MARKET_SETTING_LIMITS.footwearPairsPerPerson.min}
                max={MARKET_SETTING_LIMITS.footwearPairsPerPerson.max}
                step={MARKET_SETTING_LIMITS.footwearPairsPerPerson.step}
                value={marketSettings.footwearPairsPerPerson}
                onChange={v => updateMarketSetting("footwearPairsPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.leatherGoodsShareTip")}>
            <td />
            <td>{t("simulation.leatherGoodsShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="leatherGoodsShare"
                min={MARKET_SETTING_LIMITS.leatherGoodsShare.min}
                max={MARKET_SETTING_LIMITS.leatherGoodsShare.max}
                step={MARKET_SETTING_LIMITS.leatherGoodsShare.step}
                value={marketSettings.leatherGoodsShare}
                onChange={v => updateMarketSetting("leatherGoodsShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.urbanHarvestHelpTip")}>
            <td />
            <td>
              <label htmlFor="urbanHarvestHelp">{t("simulation.urbanHarvestHelp")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="urbanHarvestHelp"
                value={marketSettings.urbanHarvestHelp}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      urbanHarvestHelp: e.target.value as UrbanHarvestHelpMode
                    })
                  )
                }
              >
                {URBAN_HARVEST_HELP_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.urbanHarvestHelp_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.urbanHarvestHelpShareTip")}>
            <td />
            <td>{t("simulation.urbanHarvestHelpShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="urbanHarvestHelpShare"
                min={MARKET_SETTING_LIMITS.urbanHarvestHelpShare.min}
                max={MARKET_SETTING_LIMITS.urbanHarvestHelpShare.max}
                step={MARKET_SETTING_LIMITS.urbanHarvestHelpShare.step}
                value={marketSettings.urbanHarvestHelpShare}
                onChange={v => updateMarketSetting("urbanHarvestHelpShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.hayCatchUpTip")}>
            <td />
            <td>
              <label htmlFor="hayCatchUp">{t("simulation.hayCatchUp")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="hayCatchUp"
                value={marketSettings.hayCatchUp}
                onChange={e =>
                  setMarketSettings({
                    hayCatchUp: e.target.value as HayCatchUpMode
                  })
                }
              >
                {HAY_CATCH_UP_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.hayCatchUp_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.hayCatchUpMonthsTip")}>
            <td />
            <td>{t("simulation.hayCatchUpMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="hayCatchUpMonths"
                min={MARKET_SETTING_LIMITS.hayCatchUpMonths.min}
                max={MARKET_SETTING_LIMITS.hayCatchUpMonths.max}
                step={MARKET_SETTING_LIMITS.hayCatchUpMonths.step}
                value={marketSettings.hayCatchUpMonths}
                onChange={v => updateMarketSetting("hayCatchUpMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralWorkYearTip")}>
            <td />
            <td>
              <label htmlFor="ruralWorkYear">{t("simulation.ruralWorkYear")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="ruralWorkYear"
                value={marketSettings.ruralWorkYear}
                onChange={e =>
                  setMarketSettings({
                    ruralWorkYear: e.target.value as RuralWorkYearMode
                  })
                }
              >
                {RURAL_WORK_YEAR_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.ruralWorkYear_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralWorkDaysPerYearTip")}>
            <td />
            <td>{t("simulation.ruralWorkDaysPerYear")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralWorkDaysPerYear"
                min={MARKET_SETTING_LIMITS.ruralWorkDaysPerYear.min}
                max={MARKET_SETTING_LIMITS.ruralWorkDaysPerYear.max}
                step={MARKET_SETTING_LIMITS.ruralWorkDaysPerYear.step}
                value={marketSettings.ruralWorkDaysPerYear}
                onChange={v => updateMarketSetting("ruralWorkDaysPerYear", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralChoreDaysPerAdultTip")}>
            <td />
            <td>{t("simulation.ruralChoreDaysPerAdult")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralChoreDaysPerAdult"
                min={MARKET_SETTING_LIMITS.ruralChoreDaysPerAdult.min}
                max={MARKET_SETTING_LIMITS.ruralChoreDaysPerAdult.max}
                step={MARKET_SETTING_LIMITS.ruralChoreDaysPerAdult.step}
                value={marketSettings.ruralChoreDaysPerAdult}
                onChange={v => updateMarketSetting("ruralChoreDaysPerAdult", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralRestDaysTip")}>
            <td />
            <td>
              <label htmlFor="ruralRestDays">{t("simulation.ruralRestDays")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="ruralRestDays"
                value={marketSettings.ruralRestDays}
                onChange={e =>
                  setMarketSettings({
                    ruralRestDays: e.target.value as RuralRestDaysMode
                  })
                }
              >
                {RURAL_REST_DAYS_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.ruralRestDays_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralRestDaysCustomTip")}>
            <td />
            <td>{t("simulation.ruralRestDaysCustom")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralRestDaysCustom"
                min={MARKET_SETTING_LIMITS.ruralRestDaysCustom.min}
                max={MARKET_SETTING_LIMITS.ruralRestDaysCustom.max}
                step={MARKET_SETTING_LIMITS.ruralRestDaysCustom.step}
                value={marketSettings.ruralRestDaysCustom}
                onChange={v => updateMarketSetting("ruralRestDaysCustom", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.grainFeedTip")}>
            <td />
            <td>
              <label htmlFor="grainFeed">{t("simulation.grainFeed")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="grainFeed"
                value={marketSettings.grainFeed}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      grainFeed: e.target.value as GrainFeedMode
                    })
                  )
                }
              >
                {GRAIN_FEED_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.grainFeed_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.feedShortfallResponseTip")}>
            <td />
            <td>
              <label htmlFor="feedShortfallResponse">{t("simulation.feedShortfallResponse")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="feedShortfallResponse"
                value={marketSettings.feedShortfallResponse}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      feedShortfallResponse: e.target.value as FeedShortfallResponseMode
                    })
                  )
                }
              >
                {FEED_SHORTFALL_RESPONSE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.feedShortfallResponse_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.feedShortfallTimingTip")}>
            <td />
            <td>
              <label htmlFor="feedShortfallTiming">{t("simulation.feedShortfallTiming")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="feedShortfallTiming"
                value={marketSettings.feedShortfallTiming}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      feedShortfallTiming: e.target.value as FeedShortfallTimingMode
                    })
                  )
                }
              >
                {FEED_SHORTFALL_TIMING_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.feedShortfallTiming_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.feedShortfallWorkShareTip")}>
            <td />
            <td>{t("simulation.feedShortfallWorkShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="feedShortfallWorkShare"
                min={MARKET_SETTING_LIMITS.feedShortfallWorkShare.min}
                max={MARKET_SETTING_LIMITS.feedShortfallWorkShare.max}
                step={MARKET_SETTING_LIMITS.feedShortfallWorkShare.step}
                value={marketSettings.feedShortfallWorkShare}
                onChange={v => updateMarketSetting("feedShortfallWorkShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.leanConditionTip")}>
            <td />
            <td>
              <label htmlFor="leanCondition">{t("simulation.leanCondition")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="leanCondition"
                value={marketSettings.leanCondition}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      leanCondition: e.target.value as LeanConditionMode
                    })
                  )
                }
              >
                {LEAN_CONDITION_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.leanCondition_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.leanReserveMonthsTip")}>
            <td />
            <td>{t("simulation.leanReserveMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="leanReserveMonths"
                min={MARKET_SETTING_LIMITS.leanReserveMonths.min}
                max={MARKET_SETTING_LIMITS.leanReserveMonths.max}
                step={MARKET_SETTING_LIMITS.leanReserveMonths.step}
                value={marketSettings.leanReserveMonths}
                onChange={v => updateMarketSetting("leanReserveMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.leanMaxCarcassLossTip")}>
            <td />
            <td>{t("simulation.leanMaxCarcassLoss")}</td>
            <td colSpan={2}>
              <SliderInput
                id="leanMaxCarcassLoss"
                min={MARKET_SETTING_LIMITS.leanMaxCarcassLoss.min}
                max={MARKET_SETTING_LIMITS.leanMaxCarcassLoss.max}
                step={MARKET_SETTING_LIMITS.leanMaxCarcassLoss.step}
                value={marketSettings.leanMaxCarcassLoss}
                onChange={v => updateMarketSetting("leanMaxCarcassLoss", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.leanRefeedShareTip")}>
            <td />
            <td>{t("simulation.leanRefeedShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="leanRefeedShare"
                min={MARKET_SETTING_LIMITS.leanRefeedShare.min}
                max={MARKET_SETTING_LIMITS.leanRefeedShare.max}
                step={MARKET_SETTING_LIMITS.leanRefeedShare.step}
                value={marketSettings.leanRefeedShare}
                onChange={v => updateMarketSetting("leanRefeedShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.leanMilkLossTip")}>
            <td />
            <td>{t("simulation.leanMilkLoss")}</td>
            <td colSpan={2}>
              <SliderInput
                id="leanMilkLoss"
                min={MARKET_SETTING_LIMITS.leanMilkLoss.min}
                max={MARKET_SETTING_LIMITS.leanMilkLoss.max}
                step={MARKET_SETTING_LIMITS.leanMilkLoss.step}
                value={marketSettings.leanMilkLoss}
                onChange={v => updateMarketSetting("leanMilkLoss", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.leanCullTip")}>
            <td />
            <td>
              <label htmlFor="leanCull">{t("simulation.leanCull")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="leanCull"
                value={marketSettings.leanCull}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      leanCull: e.target.value as LeanCullMode
                    })
                  )
                }
              >
                {LEAN_CULL_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.leanCull_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.leanCullThresholdTip")}>
            <td />
            <td>{t("simulation.leanCullThreshold")}</td>
            <td colSpan={2}>
              <SliderInput
                id="leanCullThreshold"
                min={MARKET_SETTING_LIMITS.leanCullThreshold.min}
                max={MARKET_SETTING_LIMITS.leanCullThreshold.max}
                step={MARKET_SETTING_LIMITS.leanCullThreshold.step}
                value={marketSettings.leanCullThreshold}
                onChange={v => updateMarketSetting("leanCullThreshold", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.leanDeathsTip")}>
            <td />
            <td>
              <label htmlFor="leanDeaths">{t("simulation.leanDeaths")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="leanDeaths"
                value={marketSettings.leanDeaths}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      leanDeaths: e.target.value as LeanDeathMode
                    })
                  )
                }
              >
                {LEAN_DEATH_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.leanDeaths_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.fodderValueTip")}>
            <td />
            <td>
              <label htmlFor="fodderValue">{t("simulation.fodderValue")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="fodderValue"
                value={marketSettings.fodderValue}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      fodderValue: e.target.value as FodderValueMode
                    })
                  )
                }
              >
                {FODDER_VALUE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.fodderValue_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.feedCrisisBudgetTip")}>
            <td />
            <td>
              <label htmlFor="feedCrisisBudget">{t("simulation.feedCrisisBudget")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="feedCrisisBudget"
                value={marketSettings.feedCrisisBudget}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      feedCrisisBudget: e.target.value as FeedCrisisBudgetMode
                    })
                  )
                }
              >
                {FEED_CRISIS_BUDGET_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.feedCrisisBudget_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.feedCrisisCashShareTip")}>
            <td />
            <td>{t("simulation.feedCrisisCashShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="feedCrisisCashShare"
                min={MARKET_SETTING_LIMITS.feedCrisisCashShare.min}
                max={MARKET_SETTING_LIMITS.feedCrisisCashShare.max}
                step={MARKET_SETTING_LIMITS.feedCrisisCashShare.step}
                value={marketSettings.feedCrisisCashShare}
                onChange={v => updateMarketSetting("feedCrisisCashShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.hayPlanHerdTip")}>
            <td />
            <td>
              <label htmlFor="hayPlanHerd">{t("simulation.hayPlanHerd")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="hayPlanHerd"
                value={marketSettings.hayPlanHerd}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      hayPlanHerd: e.target.value as HayPlanHerdMode
                    })
                  )
                }
              >
                {HAY_PLAN_HERD_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.hayPlanHerd_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.herdOfftakeSpreadTip")}>
            <td />
            <td>
              <label htmlFor="herdOfftakeSpread">{t("simulation.herdOfftakeSpread")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="herdOfftakeSpread"
                value={marketSettings.herdOfftakeSpread}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      herdOfftakeSpread: e.target.value as HerdOfftakeSpreadMode
                    })
                  )
                }
              >
                {HERD_OFFTAKE_SPREAD_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.herdOfftakeSpread_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.byproductFarmgateTip")}>
            <td />
            <td>
              <label htmlFor="byproductFarmgate">{t("simulation.byproductFarmgate")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="byproductFarmgate"
                value={marketSettings.byproductFarmgate}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      byproductFarmgate: e.target.value as ByproductFarmgateMode
                    })
                  )
                }
              >
                {BYPRODUCT_FARMGATE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.byproductFarmgate_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.summerHideLossTip")}>
            <td />
            <td>{t("simulation.summerHideLoss")}</td>
            <td colSpan={2}>
              <SliderInput
                id="summerHideLoss"
                min={MARKET_SETTING_LIMITS.summerHideLoss.min}
                max={MARKET_SETTING_LIMITS.summerHideLoss.max}
                step={MARKET_SETTING_LIMITS.summerHideLoss.step}
                value={marketSettings.summerHideLoss}
                onChange={v => updateMarketSetting("summerHideLoss", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.bootsLaborDaysPerPairTip")}>
            <td />
            <td>{t("simulation.bootsLaborDaysPerPair")}</td>
            <td colSpan={2}>
              <SliderInput
                id="bootsLaborDaysPerPair"
                min={MARKET_SETTING_LIMITS.bootsLaborDaysPerPair.min}
                max={MARKET_SETTING_LIMITS.bootsLaborDaysPerPair.max}
                step={MARKET_SETTING_LIMITS.bootsLaborDaysPerPair.step}
                value={marketSettings.bootsLaborDaysPerPair}
                onChange={v => updateMarketSetting("bootsLaborDaysPerPair", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.tailorLaborDaysPerWardrobeTip")}>
            <td />
            <td>{t("simulation.tailorLaborDaysPerWardrobe")}</td>
            <td colSpan={2}>
              <SliderInput
                id="tailorLaborDaysPerWardrobe"
                min={MARKET_SETTING_LIMITS.tailorLaborDaysPerWardrobe.min}
                max={MARKET_SETTING_LIMITS.tailorLaborDaysPerWardrobe.max}
                step={MARKET_SETTING_LIMITS.tailorLaborDaysPerWardrobe.step}
                value={marketSettings.tailorLaborDaysPerWardrobe}
                onChange={v => updateMarketSetting("tailorLaborDaysPerWardrobe", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.spinningLaborDaysPerKgTip")}>
            <td />
            <td>{t("simulation.spinningLaborDaysPerKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="spinningLaborDaysPerKg"
                min={MARKET_SETTING_LIMITS.spinningLaborDaysPerKg.min}
                max={MARKET_SETTING_LIMITS.spinningLaborDaysPerKg.max}
                step={MARKET_SETTING_LIMITS.spinningLaborDaysPerKg.step}
                value={marketSettings.spinningLaborDaysPerKg}
                onChange={v => updateMarketSetting("spinningLaborDaysPerKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.smithIronLaborDaysPerKgTip")}>
            <td />
            <td>{t("simulation.smithIronLaborDaysPerKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="smithIronLaborDaysPerKg"
                min={MARKET_SETTING_LIMITS.smithIronLaborDaysPerKg.min}
                max={MARKET_SETTING_LIMITS.smithIronLaborDaysPerKg.max}
                step={MARKET_SETTING_LIMITS.smithIronLaborDaysPerKg.step}
                value={marketSettings.smithIronLaborDaysPerKg}
                onChange={v => updateMarketSetting("smithIronLaborDaysPerKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.landedCostFloorMarginTip")}>
            <td />
            <td>{t("simulation.landedCostFloorMargin")}</td>
            <td colSpan={2}>
              <SliderInput
                id="landedCostFloorMargin"
                min={MARKET_SETTING_LIMITS.landedCostFloorMargin.min}
                max={MARKET_SETTING_LIMITS.landedCostFloorMargin.max}
                step={MARKET_SETTING_LIMITS.landedCostFloorMargin.step}
                value={marketSettings.landedCostFloorMargin}
                onChange={v => updateMarketSetting("landedCostFloorMargin", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.breadSellingLaborDaysPer100KgTip")}>
            <td />
            <td>{t("simulation.breadSellingLaborDaysPer100Kg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="breadSellingLaborDaysPer100Kg"
                min={MARKET_SETTING_LIMITS.breadSellingLaborDaysPer100Kg.min}
                max={MARKET_SETTING_LIMITS.breadSellingLaborDaysPer100Kg.max}
                step={MARKET_SETTING_LIMITS.breadSellingLaborDaysPer100Kg.step}
                value={marketSettings.breadSellingLaborDaysPer100Kg}
                onChange={v => updateMarketSetting("breadSellingLaborDaysPer100Kg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.aleSellingLaborDaysPer1000LTip")}>
            <td />
            <td>{t("simulation.aleSellingLaborDaysPer1000L")}</td>
            <td colSpan={2}>
              <SliderInput
                id="aleSellingLaborDaysPer1000L"
                min={MARKET_SETTING_LIMITS.aleSellingLaborDaysPer1000L.min}
                max={MARKET_SETTING_LIMITS.aleSellingLaborDaysPer1000L.max}
                step={MARKET_SETTING_LIMITS.aleSellingLaborDaysPer1000L.step}
                value={marketSettings.aleSellingLaborDaysPer1000L}
                onChange={v => updateMarketSetting("aleSellingLaborDaysPer1000L", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.barrelSellingLaborDaysPerBarrelTip")}>
            <td />
            <td>{t("simulation.barrelSellingLaborDaysPerBarrel")}</td>
            <td colSpan={2}>
              <SliderInput
                id="barrelSellingLaborDaysPerBarrel"
                min={MARKET_SETTING_LIMITS.barrelSellingLaborDaysPerBarrel.min}
                max={MARKET_SETTING_LIMITS.barrelSellingLaborDaysPerBarrel.max}
                step={MARKET_SETTING_LIMITS.barrelSellingLaborDaysPerBarrel.step}
                value={marketSettings.barrelSellingLaborDaysPerBarrel}
                onChange={v => updateMarketSetting("barrelSellingLaborDaysPerBarrel", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.clothesMendingLaborDaysPerWardrobeTip")}>
            <td />
            <td>{t("simulation.clothesMendingLaborDaysPerWardrobe")}</td>
            <td colSpan={2}>
              <SliderInput
                id="clothesMendingLaborDaysPerWardrobe"
                min={MARKET_SETTING_LIMITS.clothesMendingLaborDaysPerWardrobe.min}
                max={MARKET_SETTING_LIMITS.clothesMendingLaborDaysPerWardrobe.max}
                step={MARKET_SETTING_LIMITS.clothesMendingLaborDaysPerWardrobe.step}
                value={marketSettings.clothesMendingLaborDaysPerWardrobe}
                onChange={v => updateMarketSetting("clothesMendingLaborDaysPerWardrobe", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.shoeMendingLaborDaysPerPairTip")}>
            <td />
            <td>{t("simulation.shoeMendingLaborDaysPerPair")}</td>
            <td colSpan={2}>
              <SliderInput
                id="shoeMendingLaborDaysPerPair"
                min={MARKET_SETTING_LIMITS.shoeMendingLaborDaysPerPair.min}
                max={MARKET_SETTING_LIMITS.shoeMendingLaborDaysPerPair.max}
                step={MARKET_SETTING_LIMITS.shoeMendingLaborDaysPerPair.step}
                value={marketSettings.shoeMendingLaborDaysPerPair}
                onChange={v => updateMarketSetting("shoeMendingLaborDaysPerPair", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.laundryOutsourcedShareTip")}>
            <td />
            <td>{t("simulation.laundryOutsourcedShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="laundryOutsourcedShare"
                min={MARKET_SETTING_LIMITS.laundryOutsourcedShare.min}
                max={MARKET_SETTING_LIMITS.laundryOutsourcedShare.max}
                step={MARKET_SETTING_LIMITS.laundryOutsourcedShare.step}
                value={marketSettings.laundryOutsourcedShare}
                onChange={v => updateMarketSetting("laundryOutsourcedShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.laundryLaborDaysPerPieceTip")}>
            <td />
            <td>{t("simulation.laundryLaborDaysPerPiece")}</td>
            <td colSpan={2}>
              <SliderInput
                id="laundryLaborDaysPerPiece"
                min={MARKET_SETTING_LIMITS.laundryLaborDaysPerPiece.min}
                max={MARKET_SETTING_LIMITS.laundryLaborDaysPerPiece.max}
                step={MARKET_SETTING_LIMITS.laundryLaborDaysPerPiece.step}
                value={marketSettings.laundryLaborDaysPerPiece}
                onChange={v => updateMarketSetting("laundryLaborDaysPerPiece", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.barberLaborDaysPerVisitTip")}>
            <td />
            <td>{t("simulation.barberLaborDaysPerVisit")}</td>
            <td colSpan={2}>
              <SliderInput
                id="barberLaborDaysPerVisit"
                min={MARKET_SETTING_LIMITS.barberLaborDaysPerVisit.min}
                max={MARKET_SETTING_LIMITS.barberLaborDaysPerVisit.max}
                step={MARKET_SETTING_LIMITS.barberLaborDaysPerVisit.step}
                value={marketSettings.barberLaborDaysPerVisit}
                onChange={v => updateMarketSetting("barberLaborDaysPerVisit", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.waterCarriedLitersPerPersonDayTip")}>
            <td />
            <td>{t("simulation.waterCarriedLitersPerPersonDay")}</td>
            <td colSpan={2}>
              <SliderInput
                id="waterCarriedLitersPerPersonDay"
                min={MARKET_SETTING_LIMITS.waterCarriedLitersPerPersonDay.min}
                max={MARKET_SETTING_LIMITS.waterCarriedLitersPerPersonDay.max}
                step={MARKET_SETTING_LIMITS.waterCarriedLitersPerPersonDay.step}
                value={marketSettings.waterCarriedLitersPerPersonDay}
                onChange={v => updateMarketSetting("waterCarriedLitersPerPersonDay", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.waterCarryingLaborDaysPer1000LTip")}>
            <td />
            <td>{t("simulation.waterCarryingLaborDaysPer1000L")}</td>
            <td colSpan={2}>
              <SliderInput
                id="waterCarryingLaborDaysPer1000L"
                min={MARKET_SETTING_LIMITS.waterCarryingLaborDaysPer1000L.min}
                max={MARKET_SETTING_LIMITS.waterCarryingLaborDaysPer1000L.max}
                step={MARKET_SETTING_LIMITS.waterCarryingLaborDaysPer1000L.step}
                value={marketSettings.waterCarryingLaborDaysPer1000L}
                onChange={v => updateMarketSetting("waterCarryingLaborDaysPer1000L", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.portageLaborDaysPerTonneTip")}>
            <td />
            <td>{t("simulation.portageLaborDaysPerTonne")}</td>
            <td colSpan={2}>
              <SliderInput
                id="portageLaborDaysPerTonne"
                min={MARKET_SETTING_LIMITS.portageLaborDaysPerTonne.min}
                max={MARKET_SETTING_LIMITS.portageLaborDaysPerTonne.max}
                step={MARKET_SETTING_LIMITS.portageLaborDaysPerTonne.step}
                value={marketSettings.portageLaborDaysPerTonne}
                onChange={v => updateMarketSetting("portageLaborDaysPerTonne", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.byproductPricingTip")}>
            <td />
            <td>
              <label htmlFor="byproductPricing">{t("simulation.byproductPricing")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="byproductPricing"
                value={marketSettings.byproductPricing}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      byproductPricing: e.target.value as ByproductPricingMode
                    })
                  )
                }
              >
                {BYPRODUCT_PRICING_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.byproductPricing_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.rawGoodDemandTip")}>
            <td />
            <td>
              <label htmlFor="rawGoodDemand">{t("simulation.rawGoodDemand")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="rawGoodDemand"
                value={marketSettings.rawGoodDemand}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      rawGoodDemand: e.target.value as RawGoodDemandMode
                    })
                  )
                }
              >
                {RAW_GOOD_DEMAND_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.rawGoodDemand_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.beeswaxPricingTip")}>
            <td />
            <td>
              <label htmlFor="beeswaxPricing">{t("simulation.beeswaxPricing")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="beeswaxPricing"
                value={marketSettings.beeswaxPricing}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      beeswaxPricing: e.target.value as ByproductPricingMode
                    })
                  )
                }
              >
                {BYPRODUCT_PRICING_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.beeswaxPricing_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.waxSurplusTip")}>
            <td />
            <td>
              <label htmlFor="waxSurplus">{t("simulation.waxSurplus")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="waxSurplus"
                value={marketSettings.waxSurplus}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      waxSurplus: e.target.value as WaxSurplusMode
                    })
                  )
                }
              >
                {WAX_SURPLUS_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.waxSurplus_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.waxKeepMonthsTip")}>
            <td />
            <td>{t("simulation.waxKeepMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="waxKeepMonths"
                min={MARKET_SETTING_LIMITS.waxKeepMonths.min}
                max={MARKET_SETTING_LIMITS.waxKeepMonths.max}
                step={MARKET_SETTING_LIMITS.waxKeepMonths.step}
                value={marketSettings.waxKeepMonths}
                onChange={v => updateMarketSetting("waxKeepMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.waxTitheRateTip")}>
            <td />
            <td>{t("simulation.waxTitheRate")}</td>
            <td colSpan={2}>
              <SliderInput
                id="waxTitheRate"
                min={MARKET_SETTING_LIMITS.waxTitheRate.min}
                max={MARKET_SETTING_LIMITS.waxTitheRate.max}
                step={MARKET_SETTING_LIMITS.waxTitheRate.step}
                value={marketSettings.waxTitheRate}
                onChange={v => updateMarketSetting("waxTitheRate", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralShoemakersPerThousandTip")}>
            <td />
            <td>{t("simulation.ruralShoemakersPerThousand")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralShoemakersPerThousand"
                min={MARKET_SETTING_LIMITS.ruralShoemakersPerThousand.min}
                max={MARKET_SETTING_LIMITS.ruralShoemakersPerThousand.max}
                step={MARKET_SETTING_LIMITS.ruralShoemakersPerThousand.step}
                value={marketSettings.ruralShoemakersPerThousand}
                onChange={v => updateMarketSetting("ruralShoemakersPerThousand", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.householdGoodValuesTip")}>
            <td />
            <td>
              <label htmlFor="householdGoodValues">{t("simulation.householdGoodValues")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="householdGoodValues"
                value={marketSettings.householdGoodValues}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      householdGoodValues: e.target.value as HouseholdGoodValueMode
                    })
                  )
                }
              >
                {HOUSEHOLD_GOOD_VALUE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.householdGoodValues_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.curryingTallowKgPerHideTip")}>
            <td />
            <td>{t("simulation.curryingTallowKgPerHide")}</td>
            <td colSpan={2}>
              <SliderInput
                id="curryingTallowKgPerHide"
                min={MARKET_SETTING_LIMITS.curryingTallowKgPerHide.min}
                max={MARKET_SETTING_LIMITS.curryingTallowKgPerHide.max}
                step={MARKET_SETTING_LIMITS.curryingTallowKgPerHide.step}
                value={marketSettings.curryingTallowKgPerHide}
                onChange={v => updateMarketSetting("curryingTallowKgPerHide", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.tallowLiveWeightShareTip")}>
            <td />
            <td>{t("simulation.tallowLiveWeightShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="tallowLiveWeightShare"
                min={MARKET_SETTING_LIMITS.tallowLiveWeightShare.min}
                max={MARKET_SETTING_LIMITS.tallowLiveWeightShare.max}
                step={MARKET_SETTING_LIMITS.tallowLiveWeightShare.step}
                value={marketSettings.tallowLiveWeightShare}
                onChange={v => updateMarketSetting("tallowLiveWeightShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.sheepSalveTallowKgTip")}>
            <td />
            <td>{t("simulation.sheepSalveTallowKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="sheepSalveTallowKg"
                min={MARKET_SETTING_LIMITS.sheepSalveTallowKg.min}
                max={MARKET_SETTING_LIMITS.sheepSalveTallowKg.max}
                step={MARKET_SETTING_LIMITS.sheepSalveTallowKg.step}
                value={marketSettings.sheepSalveTallowKg}
                onChange={v => updateMarketSetting("sheepSalveTallowKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.cartGreaseTallowKgTip")}>
            <td />
            <td>{t("simulation.cartGreaseTallowKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="cartGreaseTallowKg"
                min={MARKET_SETTING_LIMITS.cartGreaseTallowKg.min}
                max={MARKET_SETTING_LIMITS.cartGreaseTallowKg.max}
                step={MARKET_SETTING_LIMITS.cartGreaseTallowKg.step}
                value={marketSettings.cartGreaseTallowKg}
                onChange={v => updateMarketSetting("cartGreaseTallowKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.oxCartGreaseTallowKgTip")}>
            <td />
            <td>{t("simulation.oxCartGreaseTallowKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="oxCartGreaseTallowKg"
                min={MARKET_SETTING_LIMITS.oxCartGreaseTallowKg.min}
                max={MARKET_SETTING_LIMITS.oxCartGreaseTallowKg.max}
                step={MARKET_SETTING_LIMITS.oxCartGreaseTallowKg.step}
                value={marketSettings.oxCartGreaseTallowKg}
                onChange={v => updateMarketSetting("oxCartGreaseTallowKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.farmHarnessLeatherPerHeadTip")}>
            <td />
            <td>{t("simulation.farmHarnessLeatherPerHead")}</td>
            <td colSpan={2}>
              <SliderInput
                id="farmHarnessLeatherPerHead"
                min={MARKET_SETTING_LIMITS.farmHarnessLeatherPerHead.min}
                max={MARKET_SETTING_LIMITS.farmHarnessLeatherPerHead.max}
                step={MARKET_SETTING_LIMITS.farmHarnessLeatherPerHead.step}
                value={marketSettings.farmHarnessLeatherPerHead}
                onChange={v => updateMarketSetting("farmHarnessLeatherPerHead", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.famineReliefBaseCoverTip")}>
            <td />
            <td>{t("simulation.famineReliefBaseCover")}</td>
            <td colSpan={2}>
              <SliderInput
                id="famineReliefBaseCover"
                min={FAMINE_RELIEF_BASE_COVER_LIMITS.min}
                max={FAMINE_RELIEF_BASE_COVER_LIMITS.max}
                step={FAMINE_RELIEF_BASE_COVER_LIMITS.step}
                value={famineReliefBaseCover}
                onChange={v => {
                  const cover = Number(v);
                  if (Number.isFinite(cover)) setFamineReliefBaseCoverState(setFamineReliefBaseCover(cover));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.crossBorderMigrationTip")}>
            <td />
            <td>
              <label htmlFor="crossBorderMigration">{t("simulation.crossBorderMigration")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="crossBorderMigration"
                type="checkbox"
                checked={crossBorderMigration}
                onChange={e => setCrossBorderMigrationState(setCrossBorderMigrationEnabled(e.target.checked))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.burgUprisingsTip")}>
            <td />
            <td>
              <label htmlFor="burgUprisings">{t("simulation.burgUprisings")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="burgUprisings"
                type="checkbox"
                checked={burgUprisings}
                onChange={e => setBurgUprisingsState(setBurgUprisingsEnabled(e.target.checked))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.burgDefectionTip")}>
            <td />
            <td>
              <label htmlFor="burgDefection">{t("simulation.burgDefection")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="burgDefection"
                type="checkbox"
                checked={burgDefection}
                disabled={!burgUprisings}
                onChange={e => setBurgDefectionState(setBurgDefectionEnabled(e.target.checked))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.warGoalPatienceTip")}>
            <td />
            <td>{t("simulation.warGoalPatience")}</td>
            <td colSpan={2}>
              <SliderInput
                id="warGoalPatience"
                min={WAR_GOAL_PATIENCE_LIMITS.min}
                max={WAR_GOAL_PATIENCE_LIMITS.max}
                step={WAR_GOAL_PATIENCE_LIMITS.step}
                value={warGoalPatience}
                onChange={v => {
                  const months = Number(v);
                  if (Number.isFinite(months)) setWarGoalPatienceState(setWarGoalPatience(months));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.warRearBurdenTip")}>
            <td />
            <td>{t("simulation.warRearBurden")}</td>
            <td colSpan={2}>
              <SliderInput
                id="warRearBurden"
                min={WAR_REAR_BURDEN_LIMITS.min}
                max={WAR_REAR_BURDEN_LIMITS.max}
                step={WAR_REAR_BURDEN_LIMITS.step}
                value={warRearBurden}
                onChange={v => {
                  const burden = Number(v);
                  if (Number.isFinite(burden)) setWarRearBurdenState(setWarRearBurden(burden));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.shipyardBuildPointsPerYearTip")}>
            <td />
            <td>{t("simulation.shipyardBuildPointsPerYear")}</td>
            <td colSpan={2}>
              <SliderInput
                id="shipyardBuildPointsPerYear"
                min={SHIPYARD_BUILD_POINTS_LIMITS.min}
                max={SHIPYARD_BUILD_POINTS_LIMITS.max}
                step={SHIPYARD_BUILD_POINTS_LIMITS.step}
                value={shipyardBuildPoints}
                onChange={v => {
                  const points = Number(v);
                  if (Number.isFinite(points)) setShipyardBuildPointsState(setShipyardBuildPointsPerYear(points));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.shipyardViabilityCheckTip")}>
            <td />
            <td>
              <label htmlFor="shipyardViabilityCheck">{t("simulation.shipyardViabilityCheck")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="shipyardViabilityCheck"
                type="checkbox"
                checked={shipyardViabilityCheck}
                onChange={e => setShipyardViabilityCheckState(setShipyardViabilityCheckEnabled(e.target.checked))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.shipyardMaterialReachCheckTip")}>
            <td />
            <td>
              <label htmlFor="shipyardMaterialReachCheck">{t("simulation.shipyardMaterialReachCheck")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="shipyardMaterialReachCheck"
                type="checkbox"
                checked={shipyardMaterialReachCheck}
                onChange={e =>
                  setShipyardMaterialReachCheckState(setShipyardMaterialReachCheckEnabled(e.target.checked))
                }
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.shipyardNailsFirstTip")}>
            <td />
            <td>
              <label htmlFor="shipyardNailsFirst">{t("simulation.shipyardNailsFirst")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="shipyardNailsFirst"
                type="checkbox"
                checked={shipyardNailsFirst}
                onChange={e => setShipyardNailsFirstState(setShipyardNailsFirstEnabled(e.target.checked))}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.shipyardPaybackYearsTip")}>
            <td />
            <td>{t("simulation.shipyardPaybackYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="shipyardPaybackYears"
                min={SHIPYARD_PAYBACK_YEARS_LIMITS.min}
                max={SHIPYARD_PAYBACK_YEARS_LIMITS.max}
                step={SHIPYARD_PAYBACK_YEARS_LIMITS.step}
                value={shipyardPaybackYears}
                onChange={v => {
                  const years = Number(v);
                  if (Number.isFinite(years)) setShipyardPaybackYearsState(setShipyardPaybackYears(years));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.shipwrightWageMultipleTip")}>
            <td />
            <td>{t("simulation.shipwrightWageMultiple")}</td>
            <td colSpan={2}>
              <SliderInput
                id="shipwrightWageMultiple"
                min={SHIPWRIGHT_WAGE_MULTIPLE_LIMITS.min}
                max={SHIPWRIGHT_WAGE_MULTIPLE_LIMITS.max}
                step={SHIPWRIGHT_WAGE_MULTIPLE_LIMITS.step}
                value={shipwrightWageMultiple}
                onChange={v => {
                  const multiple = Number(v);
                  if (Number.isFinite(multiple)) setShipwrightWageMultipleState(setShipwrightWageMultiple(multiple));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.shipbuildingTallowPerTarTip")}>
            <td />
            <td>{t("simulation.shipbuildingTallowPerTar")}</td>
            <td colSpan={2}>
              <SliderInput
                id="shipbuildingTallowPerTar"
                min={MARKET_SETTING_LIMITS.shipbuildingTallowPerTar.min}
                max={MARKET_SETTING_LIMITS.shipbuildingTallowPerTar.max}
                step={MARKET_SETTING_LIMITS.shipbuildingTallowPerTar.step}
                value={marketSettings.shipbuildingTallowPerTar}
                onChange={v => updateMarketSetting("shipbuildingTallowPerTar", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.fullingSoapBarrelsPerLotTip")}>
            <td />
            <td>{t("simulation.fullingSoapBarrelsPerLot")}</td>
            <td colSpan={2}>
              <SliderInput
                id="fullingSoapBarrelsPerLot"
                min={MARKET_SETTING_LIMITS.fullingSoapBarrelsPerLot.min}
                max={MARKET_SETTING_LIMITS.fullingSoapBarrelsPerLot.max}
                step={MARKET_SETTING_LIMITS.fullingSoapBarrelsPerLot.step}
                value={marketSettings.fullingSoapBarrelsPerLot}
                onChange={v => updateMarketSetting("fullingSoapBarrelsPerLot", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.bellowsLeatherPerLotTip")}>
            <td />
            <td>{t("simulation.bellowsLeatherPerLot")}</td>
            <td colSpan={2}>
              <SliderInput
                id="bellowsLeatherPerLot"
                min={MARKET_SETTING_LIMITS.bellowsLeatherPerLot.min}
                max={MARKET_SETTING_LIMITS.bellowsLeatherPerLot.max}
                step={MARKET_SETTING_LIMITS.bellowsLeatherPerLot.step}
                value={marketSettings.bellowsLeatherPerLot}
                onChange={v => updateMarketSetting("bellowsLeatherPerLot", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.byproductPriceStockMonthsTip")}>
            <td />
            <td>{t("simulation.byproductPriceStockMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="byproductPriceStockMonths"
                min={MARKET_SETTING_LIMITS.byproductPriceStockMonths.min}
                max={MARKET_SETTING_LIMITS.byproductPriceStockMonths.max}
                step={MARKET_SETTING_LIMITS.byproductPriceStockMonths.step}
                value={marketSettings.byproductPriceStockMonths}
                onChange={v => updateMarketSetting("byproductPriceStockMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.byproductExportTip")}>
            <td />
            <td>
              <label htmlFor="byproductExport">{t("simulation.byproductExport")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="byproductExport"
                value={marketSettings.byproductExport}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      byproductExport: e.target.value as ByproductExportMode
                    })
                  )
                }
              >
                {BYPRODUCT_EXPORT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.byproductExport_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.byproductExportReserveMonthsTip")}>
            <td />
            <td>{t("simulation.byproductExportReserveMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="byproductExportReserveMonths"
                min={MARKET_SETTING_LIMITS.byproductExportReserveMonths.min}
                max={MARKET_SETTING_LIMITS.byproductExportReserveMonths.max}
                step={MARKET_SETTING_LIMITS.byproductExportReserveMonths.step}
                value={marketSettings.byproductExportReserveMonths}
                onChange={v => updateMarketSetting("byproductExportReserveMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.byproductExportShareTip")}>
            <td />
            <td>{t("simulation.byproductExportShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="byproductExportShare"
                min={MARKET_SETTING_LIMITS.byproductExportShare.min}
                max={MARKET_SETTING_LIMITS.byproductExportShare.max}
                step={MARKET_SETTING_LIMITS.byproductExportShare.step}
                value={marketSettings.byproductExportShare}
                onChange={v => updateMarketSetting("byproductExportShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.byproductReturnMonthsTip")}>
            <td />
            <td>{t("simulation.byproductReturnMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="byproductReturnMonths"
                min={MARKET_SETTING_LIMITS.byproductReturnMonths.min}
                max={MARKET_SETTING_LIMITS.byproductReturnMonths.max}
                step={MARKET_SETTING_LIMITS.byproductReturnMonths.step}
                value={marketSettings.byproductReturnMonths}
                onChange={v => updateMarketSetting("byproductReturnMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.byproductKeepMonthsTip")}>
            <td />
            <td>{t("simulation.byproductKeepMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="byproductKeepMonths"
                min={MARKET_SETTING_LIMITS.byproductKeepMonths.min}
                max={MARKET_SETTING_LIMITS.byproductKeepMonths.max}
                step={MARKET_SETTING_LIMITS.byproductKeepMonths.step}
                value={marketSettings.byproductKeepMonths}
                onChange={v => updateMarketSetting("byproductKeepMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.byproductExcessSpoilTip")}>
            <td />
            <td>{t("simulation.byproductExcessSpoil")}</td>
            <td colSpan={2}>
              <SliderInput
                id="byproductExcessSpoil"
                min={MARKET_SETTING_LIMITS.byproductExcessSpoil.min}
                max={MARKET_SETTING_LIMITS.byproductExcessSpoil.max}
                step={MARKET_SETTING_LIMITS.byproductExcessSpoil.step}
                value={marketSettings.byproductExcessSpoil}
                onChange={v => updateMarketSetting("byproductExcessSpoil", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.beeswaxExportTip")}>
            <td />
            <td>
              <label htmlFor="beeswaxExport">{t("simulation.beeswaxExport")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="beeswaxExport"
                value={marketSettings.beeswaxExport}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      beeswaxExport: e.target.value as ByproductExportMode
                    })
                  )
                }
              >
                {BYPRODUCT_EXPORT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.beeswaxExport_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.woolExportTip")}>
            <td />
            <td>
              <label htmlFor="woolExport">{t("simulation.woolExport")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="woolExport"
                value={marketSettings.woolExport}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      woolExport: e.target.value as WoolExportMode
                    })
                  )
                }
              >
                {WOOL_EXPORT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.woolExport_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.woolExportPriceShareTip")}>
            <td />
            <td>{t("simulation.woolExportPriceShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="woolExportPriceShare"
                min={MARKET_SETTING_LIMITS.woolExportPriceShare.min}
                max={MARKET_SETTING_LIMITS.woolExportPriceShare.max}
                step={MARKET_SETTING_LIMITS.woolExportPriceShare.step}
                value={marketSettings.woolExportPriceShare}
                onChange={v => updateMarketSetting("woolExportPriceShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.woolExportDomesticMonthsTip")}>
            <td />
            <td>{t("simulation.woolExportDomesticMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="woolExportDomesticMonths"
                min={MARKET_SETTING_LIMITS.woolExportDomesticMonths.min}
                max={MARKET_SETTING_LIMITS.woolExportDomesticMonths.max}
                step={MARKET_SETTING_LIMITS.woolExportDomesticMonths.step}
                value={marketSettings.woolExportDomesticMonths}
                onChange={v => updateMarketSetting("woolExportDomesticMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.homeWoolKeepMonthsTip")}>
            <td />
            <td>{t("simulation.homeWoolKeepMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="homeWoolKeepMonths"
                min={MARKET_SETTING_LIMITS.homeWoolKeepMonths.min}
                max={MARKET_SETTING_LIMITS.homeWoolKeepMonths.max}
                step={MARKET_SETTING_LIMITS.homeWoolKeepMonths.step}
                value={marketSettings.homeWoolKeepMonths}
                onChange={v => updateMarketSetting("homeWoolKeepMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.domesticTradeTollTip")}>
            <td />
            <td>{t("simulation.domesticTradeToll")}</td>
            <td colSpan={2}>
              <SliderInput
                id="domesticTradeToll"
                min={MARKET_SETTING_LIMITS.domesticTradeToll.min}
                max={MARKET_SETTING_LIMITS.domesticTradeToll.max}
                step={MARKET_SETTING_LIMITS.domesticTradeToll.step}
                value={marketSettings.domesticTradeToll}
                onChange={v => updateMarketSetting("domesticTradeToll", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.tradeBuyerCreditMonthsTip")}>
            <td />
            <td>{t("simulation.tradeBuyerCreditMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="tradeBuyerCreditMonths"
                min={MARKET_SETTING_LIMITS.tradeBuyerCreditMonths.min}
                max={MARKET_SETTING_LIMITS.tradeBuyerCreditMonths.max}
                step={MARKET_SETTING_LIMITS.tradeBuyerCreditMonths.step}
                value={marketSettings.tradeBuyerCreditMonths}
                onChange={v => updateMarketSetting("tradeBuyerCreditMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.craftSaleTollTip")}>
            <td />
            <td>{t("simulation.craftSaleToll")}</td>
            <td colSpan={2}>
              <SliderInput
                id="craftSaleToll"
                min={MARKET_SETTING_LIMITS.craftSaleToll.min}
                max={MARKET_SETTING_LIMITS.craftSaleToll.max}
                step={MARKET_SETTING_LIMITS.craftSaleToll.step}
                value={marketSettings.craftSaleToll}
                onChange={v => updateMarketSetting("craftSaleToll", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.marketTollOwnerTip")}>
            <td />
            <td>
              <label htmlFor="marketTollOwner">{t("simulation.marketTollOwner")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="marketTollOwner"
                value={marketSettings.marketTollOwner}
                onChange={e =>
                  setMarketSettingsState(setMarketSettings({ marketTollOwner: e.target.value as MarketTollOwnerMode }))
                }
              >
                {MARKET_TOLL_OWNER_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.marketTollOwner_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.millMultureShareTip")}>
            <td />
            <td>{t("simulation.millMultureShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="millMultureShare"
                min={MARKET_SETTING_LIMITS.millMultureShare.min}
                max={MARKET_SETTING_LIMITS.millMultureShare.max}
                step={MARKET_SETTING_LIMITS.millMultureShare.step}
                value={marketSettings.millMultureShare}
                onChange={v => updateMarketSetting("millMultureShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.millSacksPerMonthTip")}>
            <td />
            <td>{t("simulation.millSacksPerMonth")}</td>
            <td colSpan={2}>
              <SliderInput
                id="millSacksPerMonth"
                min={MARKET_SETTING_LIMITS.millSacksPerMonth.min}
                max={MARKET_SETTING_LIMITS.millSacksPerMonth.max}
                step={MARKET_SETTING_LIMITS.millSacksPerMonth.step}
                value={marketSettings.millSacksPerMonth}
                onChange={v => updateMarketSetting("millSacksPerMonth", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.millPlanSacksPerMonthTip")}>
            <td />
            <td>{t("simulation.millPlanSacksPerMonth")}</td>
            <td colSpan={2}>
              <SliderInput
                id="millPlanSacksPerMonth"
                min={MARKET_SETTING_LIMITS.millPlanSacksPerMonth.min}
                max={MARKET_SETTING_LIMITS.millPlanSacksPerMonth.max}
                step={MARKET_SETTING_LIMITS.millPlanSacksPerMonth.step}
                value={marketSettings.millPlanSacksPerMonth}
                onChange={v => updateMarketSetting("millPlanSacksPerMonth", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.villageBrookMinFluxTip")}>
            <td />
            <td>{t("simulation.villageBrookMinFlux")}</td>
            <td colSpan={2}>
              <SliderInput
                id="villageBrookMinFlux"
                min={MARKET_SETTING_LIMITS.villageBrookMinFlux.min}
                max={MARKET_SETTING_LIMITS.villageBrookMinFlux.max}
                step={MARKET_SETTING_LIMITS.villageBrookMinFlux.step}
                value={marketSettings.villageBrookMinFlux}
                onChange={v => updateMarketSetting("villageBrookMinFlux", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.millReplanToleranceTip")}>
            <td />
            <td>{t("simulation.millReplanTolerance")}</td>
            <td colSpan={2}>
              <SliderInput
                id="millReplanTolerance"
                min={MARKET_SETTING_LIMITS.millReplanTolerance.min}
                max={MARKET_SETTING_LIMITS.millReplanTolerance.max}
                step={MARKET_SETTING_LIMITS.millReplanTolerance.step}
                value={marketSettings.millReplanTolerance}
                onChange={v => updateMarketSetting("millReplanTolerance", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.flourStockDemandMonthsTip")}>
            <td />
            <td>{t("simulation.flourStockDemandMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="flourStockDemandMonths"
                min={MARKET_SETTING_LIMITS.flourStockDemandMonths.min}
                max={MARKET_SETTING_LIMITS.flourStockDemandMonths.max}
                step={MARKET_SETTING_LIMITS.flourStockDemandMonths.step}
                value={marketSettings.flourStockDemandMonths}
                onChange={v => updateMarketSetting("flourStockDemandMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townBreadDietShareTip")}>
            <td />
            <td>{t("simulation.townBreadDietShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townBreadDietShare"
                min={MARKET_SETTING_LIMITS.townBreadDietShare.min}
                max={MARKET_SETTING_LIMITS.townBreadDietShare.max}
                step={MARKET_SETTING_LIMITS.townBreadDietShare.step}
                value={marketSettings.townBreadDietShare}
                onChange={v => updateMarketSetting("townBreadDietShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.handQuernKgPerHourTip")}>
            <td />
            <td>{t("simulation.handQuernKgPerHour")}</td>
            <td colSpan={2}>
              <SliderInput
                id="handQuernKgPerHour"
                min={MARKET_SETTING_LIMITS.handQuernKgPerHour.min}
                max={MARKET_SETTING_LIMITS.handQuernKgPerHour.max}
                step={MARKET_SETTING_LIMITS.handQuernKgPerHour.step}
                value={marketSettings.handQuernKgPerHour}
                onChange={v => updateMarketSetting("handQuernKgPerHour", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.handQuernSuppressionTip")}>
            <td />
            <td>
              <label htmlFor="handQuernSuppression">{t("simulation.handQuernSuppression")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="handQuernSuppression"
                value={marketSettings.handQuernSuppression}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      handQuernSuppression: e.target.value as HandQuernSuppressionMode
                    })
                  )
                }
              >
                {HAND_QUERN_SUPPRESSION_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.handQuernSuppression_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.homeQuernShareTip")}>
            <td />
            <td>{t("simulation.homeQuernShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="homeQuernShare"
                min={MARKET_SETTING_LIMITS.homeQuernShare.min}
                max={MARKET_SETTING_LIMITS.homeQuernShare.max}
                step={MARKET_SETTING_LIMITS.homeQuernShare.step}
                value={marketSettings.homeQuernShare}
                onChange={v => updateMarketSetting("homeQuernShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.handQuernSuppressedShareTip")}>
            <td />
            <td>{t("simulation.handQuernSuppressedShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="handQuernSuppressedShare"
                min={MARKET_SETTING_LIMITS.handQuernSuppressedShare.min}
                max={MARKET_SETTING_LIMITS.handQuernSuppressedShare.max}
                step={MARKET_SETTING_LIMITS.handQuernSuppressedShare.step}
                value={marketSettings.handQuernSuppressedShare}
                onChange={v => updateMarketSetting("handQuernSuppressedShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.millMinTownPeopleTip")}>
            <td />
            <td>{t("simulation.millMinTownPeople")}</td>
            <td colSpan={2}>
              <SliderInput
                id="millMinTownPeople"
                min={MARKET_SETTING_LIMITS.millMinTownPeople.min}
                max={MARKET_SETTING_LIMITS.millMinTownPeople.max}
                step={MARKET_SETTING_LIMITS.millMinTownPeople.step}
                value={marketSettings.millMinTownPeople}
                onChange={v => updateMarketSetting("millMinTownPeople", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.windmillMinMeanUtilizationTip")}>
            <td />
            <td>{t("simulation.windmillMinMeanUtilization")}</td>
            <td colSpan={2}>
              <SliderInput
                id="windmillMinMeanUtilization"
                min={MARKET_SETTING_LIMITS.windmillMinMeanUtilization.min}
                max={MARKET_SETTING_LIMITS.windmillMinMeanUtilization.max}
                step={MARKET_SETTING_LIMITS.windmillMinMeanUtilization.step}
                value={marketSettings.windmillMinMeanUtilization}
                onChange={v => updateMarketSetting("windmillMinMeanUtilization", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.lordPurseMonthlySpendTip")}>
            <td />
            <td>{t("simulation.lordPurseMonthlySpend")}</td>
            <td colSpan={2}>
              <SliderInput
                id="lordPurseMonthlySpend"
                min={MARKET_SETTING_LIMITS.lordPurseMonthlySpend.min}
                max={MARKET_SETTING_LIMITS.lordPurseMonthlySpend.max}
                step={MARKET_SETTING_LIMITS.lordPurseMonthlySpend.step}
                value={marketSettings.lordPurseMonthlySpend}
                onChange={v => updateMarketSetting("lordPurseMonthlySpend", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.lordsRentIncomeShareTip")}>
            <td />
            <td>{t("simulation.lordsRentIncomeShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="lordsRentIncomeShare"
                min={MARKET_SETTING_LIMITS.lordsRentIncomeShare.min}
                max={MARKET_SETTING_LIMITS.lordsRentIncomeShare.max}
                step={MARKET_SETTING_LIMITS.lordsRentIncomeShare.step}
                value={marketSettings.lordsRentIncomeShare}
                onChange={v => updateMarketSetting("lordsRentIncomeShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.landTaxHarvestShareTip")}>
            <td />
            <td>{t("simulation.landTaxHarvestShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="landTaxHarvestShare"
                min={MARKET_SETTING_LIMITS.landTaxHarvestShare.min}
                max={MARKET_SETTING_LIMITS.landTaxHarvestShare.max}
                step={MARKET_SETTING_LIMITS.landTaxHarvestShare.step}
                value={marketSettings.landTaxHarvestShare}
                onChange={v => updateMarketSetting("landTaxHarvestShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.harvestTitheTip")}>
            <td />
            <td>
              <label htmlFor="harvestTithe">{t("simulation.harvestTithe")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="harvestTithe"
                value={marketSettings.harvestTithe}
                onChange={e =>
                  setMarketSettingsState(setMarketSettings({ harvestTithe: e.target.value as HarvestTitheMode }))
                }
              >
                {HARVEST_TITHE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.harvestTithe_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.harvestTithePaymentTip")}>
            <td />
            <td>
              <label htmlFor="harvestTithePayment">{t("simulation.harvestTithePayment")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="harvestTithePayment"
                value={marketSettings.harvestTithePayment}
                disabled={marketSettings.harvestTithe !== "on"}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({ harvestTithePayment: e.target.value as HarvestTithePaymentMode })
                  )
                }
              >
                {HARVEST_TITHE_PAYMENT_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.harvestTithePayment_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.localHouseMaxTradeDaysTip")}>
            <td />
            <td>{t("simulation.localHouseMaxTradeDays")}</td>
            <td colSpan={2}>
              <SliderInput
                id="localHouseMaxTradeDays"
                min={MARKET_SETTING_LIMITS.localHouseMaxTradeDays.min}
                max={MARKET_SETTING_LIMITS.localHouseMaxTradeDays.max}
                step={MARKET_SETTING_LIMITS.localHouseMaxTradeDays.step}
                value={marketSettings.localHouseMaxTradeDays}
                onChange={v => updateMarketSetting("localHouseMaxTradeDays", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.regionalHouseMaxTradeDaysTip")}>
            <td />
            <td>{t("simulation.regionalHouseMaxTradeDays")}</td>
            <td colSpan={2}>
              <SliderInput
                id="regionalHouseMaxTradeDays"
                min={MARKET_SETTING_LIMITS.regionalHouseMaxTradeDays.min}
                max={MARKET_SETTING_LIMITS.regionalHouseMaxTradeDays.max}
                step={MARKET_SETTING_LIMITS.regionalHouseMaxTradeDays.step}
                value={marketSettings.regionalHouseMaxTradeDays}
                onChange={v => updateMarketSetting("regionalHouseMaxTradeDays", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.majorHouseMaxTradeDaysTip")}>
            <td />
            <td>{t("simulation.majorHouseMaxTradeDays")}</td>
            <td colSpan={2}>
              <SliderInput
                id="majorHouseMaxTradeDays"
                min={MARKET_SETTING_LIMITS.majorHouseMaxTradeDays.min}
                max={MARKET_SETTING_LIMITS.majorHouseMaxTradeDays.max}
                step={MARKET_SETTING_LIMITS.majorHouseMaxTradeDays.step}
                value={marketSettings.majorHouseMaxTradeDays}
                onChange={v => updateMarketSetting("majorHouseMaxTradeDays", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.woolClothMaxTradeDaysTip")}>
            <td />
            <td>{t("simulation.woolClothMaxTradeDays")}</td>
            <td colSpan={2}>
              <SliderInput
                id="woolClothMaxTradeDays"
                min={MARKET_SETTING_LIMITS.woolClothMaxTradeDays.min}
                max={MARKET_SETTING_LIMITS.woolClothMaxTradeDays.max}
                step={MARKET_SETTING_LIMITS.woolClothMaxTradeDays.step}
                value={marketSettings.woolClothMaxTradeDays}
                onChange={v => updateMarketSetting("woolClothMaxTradeDays", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.metalMaxTradeDaysTip")}>
            <td />
            <td>{t("simulation.metalMaxTradeDays")}</td>
            <td colSpan={2}>
              <SliderInput
                id="metalMaxTradeDays"
                min={MARKET_SETTING_LIMITS.metalMaxTradeDays.min}
                max={MARKET_SETTING_LIMITS.metalMaxTradeDays.max}
                step={MARKET_SETTING_LIMITS.metalMaxTradeDays.step}
                value={marketSettings.metalMaxTradeDays}
                onChange={v => updateMarketSetting("metalMaxTradeDays", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.charcoalMaxTradeDaysTip")}>
            <td />
            <td>{t("simulation.charcoalMaxTradeDays")}</td>
            <td colSpan={2}>
              <SliderInput
                id="charcoalMaxTradeDays"
                min={MARKET_SETTING_LIMITS.charcoalMaxTradeDays.min}
                max={MARKET_SETTING_LIMITS.charcoalMaxTradeDays.max}
                step={MARKET_SETTING_LIMITS.charcoalMaxTradeDays.step}
                value={marketSettings.charcoalMaxTradeDays}
                onChange={v => updateMarketSetting("charcoalMaxTradeDays", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.merchantProductionOrdersTip")}>
            <td />
            <td>
              <label htmlFor="merchantProductionOrders">{t("simulation.merchantProductionOrders")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="merchantProductionOrders"
                value={marketSettings.merchantProductionOrders}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      merchantProductionOrders: e.target.value as MerchantProductionOrderMode
                    })
                  )
                }
              >
                {MERCHANT_PRODUCTION_ORDER_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.merchantProductionOrders_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.forestTarKilnsTip")}>
            <td />
            <td>
              <label htmlFor="forestTarKilns">{t("simulation.forestTarKilns")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="forestTarKilns"
                value={marketSettings.forestTarKilns}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      forestTarKilns: e.target.value as ForestTarKilnMode
                    })
                  )
                }
              >
                {FOREST_TAR_KILN_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.forestTarKilns_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.tarKilnBarrelsPerHouseholdTip")}>
            <td />
            <td>{t("simulation.tarKilnBarrelsPerHousehold")}</td>
            <td colSpan={2}>
              <SliderInput
                id="tarKilnBarrelsPerHousehold"
                min={MARKET_SETTING_LIMITS.tarKilnBarrelsPerHousehold.min}
                max={MARKET_SETTING_LIMITS.tarKilnBarrelsPerHousehold.max}
                step={MARKET_SETTING_LIMITS.tarKilnBarrelsPerHousehold.step}
                value={marketSettings.tarKilnBarrelsPerHousehold}
                onChange={v => updateMarketSetting("tarKilnBarrelsPerHousehold", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.tarKilnReserveMonthsTip")}>
            <td />
            <td>{t("simulation.tarKilnReserveMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="tarKilnReserveMonths"
                min={MARKET_SETTING_LIMITS.tarKilnReserveMonths.min}
                max={MARKET_SETTING_LIMITS.tarKilnReserveMonths.max}
                step={MARKET_SETTING_LIMITS.tarKilnReserveMonths.step}
                value={marketSettings.tarKilnReserveMonths}
                onChange={v => updateMarketSetting("tarKilnReserveMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.mineRoyaltyOwnerTip")}>
            <td />
            <td>
              <label htmlFor="mineRoyaltyOwner">{t("simulation.mineRoyaltyOwner")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="mineRoyaltyOwner"
                value={marketSettings.mineRoyaltyOwner}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      mineRoyaltyOwner: e.target.value as MineRoyaltyOwnerMode
                    })
                  )
                }
              >
                {MINE_ROYALTY_OWNER_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.mineRoyaltyOwner_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.merchantOrderShareTip")}>
            <td />
            <td>{t("simulation.merchantOrderShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="merchantOrderShare"
                min={MARKET_SETTING_LIMITS.merchantOrderShare.min}
                max={MARKET_SETTING_LIMITS.merchantOrderShare.max}
                step={MARKET_SETTING_LIMITS.merchantOrderShare.step}
                value={marketSettings.merchantOrderShare}
                onChange={v => updateMarketSetting("merchantOrderShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.merchantOrderLaborShareTip")}>
            <td />
            <td>{t("simulation.merchantOrderLaborShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="merchantOrderLaborShare"
                min={MARKET_SETTING_LIMITS.merchantOrderLaborShare.min}
                max={MARKET_SETTING_LIMITS.merchantOrderLaborShare.max}
                step={MARKET_SETTING_LIMITS.merchantOrderLaborShare.step}
                value={marketSettings.merchantOrderLaborShare}
                onChange={v => updateMarketSetting("merchantOrderLaborShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.merchantOrderMinMarginTip")}>
            <td />
            <td>{t("simulation.merchantOrderMinMargin")}</td>
            <td colSpan={2}>
              <SliderInput
                id="merchantOrderMinMargin"
                min={MARKET_SETTING_LIMITS.merchantOrderMinMargin.min}
                max={MARKET_SETTING_LIMITS.merchantOrderMinMargin.max}
                step={MARKET_SETTING_LIMITS.merchantOrderMinMargin.step}
                value={marketSettings.merchantOrderMinMargin}
                onChange={v => updateMarketSetting("merchantOrderMinMargin", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.warSubsidyUrbanShareTip")}>
            <td />
            <td>{t("simulation.warSubsidyUrbanShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="warSubsidyUrbanShare"
                min={MARKET_SETTING_LIMITS.warSubsidyUrbanShare.min}
                max={MARKET_SETTING_LIMITS.warSubsidyUrbanShare.max}
                step={MARKET_SETTING_LIMITS.warSubsidyUrbanShare.step}
                value={marketSettings.warSubsidyUrbanShare}
                onChange={v => updateMarketSetting("warSubsidyUrbanShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.warSubsidyRuralShareTip")}>
            <td />
            <td>{t("simulation.warSubsidyRuralShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="warSubsidyRuralShare"
                min={MARKET_SETTING_LIMITS.warSubsidyRuralShare.min}
                max={MARKET_SETTING_LIMITS.warSubsidyRuralShare.max}
                step={MARKET_SETTING_LIMITS.warSubsidyRuralShare.step}
                value={marketSettings.warSubsidyRuralShare}
                onChange={v => updateMarketSetting("warSubsidyRuralShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townWorkshopProfitShareTip")}>
            <td />
            <td>{t("simulation.townWorkshopProfitShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townWorkshopProfitShare"
                min={MARKET_SETTING_LIMITS.townWorkshopProfitShare.min}
                max={MARKET_SETTING_LIMITS.townWorkshopProfitShare.max}
                step={MARKET_SETTING_LIMITS.townWorkshopProfitShare.step}
                value={marketSettings.townWorkshopProfitShare}
                onChange={v => updateMarketSetting("townWorkshopProfitShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.fuelChoiceTip")}>
            <td />
            <td>
              <label htmlFor="fuelChoice">{t("simulation.fuelChoice")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="fuelChoice"
                value={marketSettings.fuelChoice}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      fuelChoice: e.target.value as FuelChoiceMode
                    })
                  )
                }
              >
                {FUEL_CHOICE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.fuelChoice_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.fuelPriceElasticityTip")}>
            <td />
            <td>{t("simulation.fuelPriceElasticity")}</td>
            <td colSpan={2}>
              <SliderInput
                id="fuelPriceElasticity"
                min={MARKET_SETTING_LIMITS.fuelPriceElasticity.min}
                max={MARKET_SETTING_LIMITS.fuelPriceElasticity.max}
                step={MARKET_SETTING_LIMITS.fuelPriceElasticity.step}
                value={marketSettings.fuelPriceElasticity}
                onChange={v => updateMarketSetting("fuelPriceElasticity", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.peatCutPlanTip")}>
            <td />
            <td>
              <label htmlFor="peatCutPlan">{t("simulation.peatCutPlan")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="peatCutPlan"
                value={marketSettings.peatCutPlan}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      peatCutPlan: e.target.value as PeatCutPlanMode
                    })
                  )
                }
              >
                {PEAT_CUT_PLAN_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.peatCutPlan_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.cellCheeseSaleTip")}>
            <td />
            <td>
              <label htmlFor="cellCheeseSale">{t("simulation.cellCheeseSale")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="cellCheeseSale"
                value={marketSettings.cellCheeseSale}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      cellCheeseSale: e.target.value as CellCheeseSaleMode
                    })
                  )
                }
              >
                {CELL_CHEESE_SALE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.cellCheeseSale_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralDairyUseTip")}>
            <td />
            <td>
              <label htmlFor="ruralDairyUse">{t("simulation.ruralDairyUse")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="ruralDairyUse"
                value={marketSettings.ruralDairyUse}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      ruralDairyUse: e.target.value as RuralDairyUseMode
                    })
                  )
                }
              >
                {RURAL_DAIRY_USE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.ruralDairyUse_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.cheeseMakingDaysPerMilkLotTip")}>
            <td />
            <td>{t("simulation.cheeseMakingDaysPerMilkLot")}</td>
            <td colSpan={2}>
              <SliderInput
                id="cheeseMakingDaysPerMilkLot"
                min={MARKET_SETTING_LIMITS.cheeseMakingDaysPerMilkLot.min}
                max={MARKET_SETTING_LIMITS.cheeseMakingDaysPerMilkLot.max}
                step={MARKET_SETTING_LIMITS.cheeseMakingDaysPerMilkLot.step}
                value={marketSettings.cheeseMakingDaysPerMilkLot}
                onChange={v => updateMarketSetting("cheeseMakingDaysPerMilkLot", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralCheeseEatShareTip")}>
            <td />
            <td>{t("simulation.ruralCheeseEatShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralCheeseEatShare"
                min={MARKET_SETTING_LIMITS.ruralCheeseEatShare.min}
                max={MARKET_SETTING_LIMITS.ruralCheeseEatShare.max}
                step={MARKET_SETTING_LIMITS.ruralCheeseEatShare.step}
                value={marketSettings.ruralCheeseEatShare}
                onChange={v => updateMarketSetting("ruralCheeseEatShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.dairyDemandTip")}>
            <td />
            <td>
              <label htmlFor="dairyDemand">{t("simulation.dairyDemand")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="dairyDemand"
                value={marketSettings.dairyDemand}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      dairyDemand: e.target.value as DairyDemandMode
                    })
                  )
                }
              >
                {DAIRY_DEMAND_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.dairyDemand_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.cheeseReferencePriceTip")}>
            <td />
            <td>
              <label htmlFor="cheeseReferencePrice">{t("simulation.cheeseReferencePrice")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="cheeseReferencePrice"
                value={marketSettings.cheeseReferencePrice}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      cheeseReferencePrice: e.target.value as CheeseReferencePriceMode
                    })
                  )
                }
              >
                {CHEESE_REFERENCE_PRICE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.cheeseReferencePrice_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.beddingCashReserveTip")}>
            <td />
            <td>
              <label htmlFor="beddingCashReserve">{t("simulation.beddingCashReserve")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="beddingCashReserve"
                value={marketSettings.beddingCashReserve}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      beddingCashReserve: e.target.value as BeddingCashReserveMode
                    })
                  )
                }
              >
                {BEDDING_CASH_RESERVE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.beddingCashReserve_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.stateReserveFloorTip")}>
            <td />
            <td>
              <label htmlFor="stateReserveFloor">{t("simulation.stateReserveFloor")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="stateReserveFloor"
                value={marketSettings.stateReserveFloor}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      stateReserveFloor: e.target.value as StateReserveFloorMode
                    })
                  )
                }
              >
                {STATE_RESERVE_FLOOR_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.stateReserveFloor_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.stateReserveYearsTip")}>
            <td />
            <td>{t("simulation.stateReserveYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="stateReserveYears"
                min={MARKET_SETTING_LIMITS.stateReserveYears.min}
                max={MARKET_SETTING_LIMITS.stateReserveYears.max}
                step={MARKET_SETTING_LIMITS.stateReserveYears.step}
                value={marketSettings.stateReserveYears}
                onChange={v => updateMarketSetting("stateReserveYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townGrainDietShareTip")}>
            <td />
            <td>{t("simulation.townGrainDietShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townGrainDietShare"
                min={MARKET_SETTING_LIMITS.townGrainDietShare.min}
                max={MARKET_SETTING_LIMITS.townGrainDietShare.max}
                step={MARKET_SETTING_LIMITS.townGrainDietShare.step}
                value={marketSettings.townGrainDietShare}
                onChange={v => updateMarketSetting("townGrainDietShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.stapleCarryoverMonthsTip")}>
            <td />
            <td>{t("simulation.stapleCarryoverMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="stapleCarryoverMonths"
                min={MARKET_SETTING_LIMITS.stapleCarryoverMonths.min}
                max={MARKET_SETTING_LIMITS.stapleCarryoverMonths.max}
                step={MARKET_SETTING_LIMITS.stapleCarryoverMonths.step}
                value={marketSettings.stapleCarryoverMonths}
                onChange={v => updateMarketSetting("stapleCarryoverMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralGoodsStockMonthsTip")}>
            <td />
            <td>{t("simulation.ruralGoodsStockMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralGoodsStockMonths"
                min={MARKET_SETTING_LIMITS.ruralGoodsStockMonths.min}
                max={MARKET_SETTING_LIMITS.ruralGoodsStockMonths.max}
                step={MARKET_SETTING_LIMITS.ruralGoodsStockMonths.step}
                value={marketSettings.ruralGoodsStockMonths}
                onChange={v => updateMarketSetting("ruralGoodsStockMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.gardenFibreSquareMetresPerPersonTip")}>
            <td />
            <td>{t("simulation.gardenFibreSquareMetresPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="gardenFibreSquareMetresPerPerson"
                min={MARKET_SETTING_LIMITS.gardenFibreSquareMetresPerPerson.min}
                max={MARKET_SETTING_LIMITS.gardenFibreSquareMetresPerPerson.max}
                step={MARKET_SETTING_LIMITS.gardenFibreSquareMetresPerPerson.step}
                value={marketSettings.gardenFibreSquareMetresPerPerson}
                onChange={v => updateMarketSetting("gardenFibreSquareMetresPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.gardenFibreKgPerSquareMetreTip")}>
            <td />
            <td>{t("simulation.gardenFibreKgPerSquareMetre")}</td>
            <td colSpan={2}>
              <SliderInput
                id="gardenFibreKgPerSquareMetre"
                min={MARKET_SETTING_LIMITS.gardenFibreKgPerSquareMetre.min}
                max={MARKET_SETTING_LIMITS.gardenFibreKgPerSquareMetre.max}
                step={MARKET_SETTING_LIMITS.gardenFibreKgPerSquareMetre.step}
                value={marketSettings.gardenFibreKgPerSquareMetre}
                onChange={v => updateMarketSetting("gardenFibreKgPerSquareMetre", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.woolWardrobesPerAdultYearTip")}>
            <td />
            <td>{t("simulation.woolWardrobesPerAdultYear")}</td>
            <td colSpan={2}>
              <SliderInput
                id="woolWardrobesPerAdultYear"
                min={MARKET_SETTING_LIMITS.woolWardrobesPerAdultYear.min}
                max={MARKET_SETTING_LIMITS.woolWardrobesPerAdultYear.max}
                step={MARKET_SETTING_LIMITS.woolWardrobesPerAdultYear.step}
                value={marketSettings.woolWardrobesPerAdultYear}
                onChange={v => updateMarketSetting("woolWardrobesPerAdultYear", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.linenWardrobesPerAdultYearTip")}>
            <td />
            <td>{t("simulation.linenWardrobesPerAdultYear")}</td>
            <td colSpan={2}>
              <SliderInput
                id="linenWardrobesPerAdultYear"
                min={MARKET_SETTING_LIMITS.linenWardrobesPerAdultYear.min}
                max={MARKET_SETTING_LIMITS.linenWardrobesPerAdultYear.max}
                step={MARKET_SETTING_LIMITS.linenWardrobesPerAdultYear.step}
                value={marketSettings.linenWardrobesPerAdultYear}
                onChange={v => updateMarketSetting("linenWardrobesPerAdultYear", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.childWardrobeFactorTip")}>
            <td />
            <td>{t("simulation.childWardrobeFactor")}</td>
            <td colSpan={2}>
              <SliderInput
                id="childWardrobeFactor"
                min={MARKET_SETTING_LIMITS.childWardrobeFactor.min}
                max={MARKET_SETTING_LIMITS.childWardrobeFactor.max}
                step={MARKET_SETTING_LIMITS.childWardrobeFactor.step}
                value={marketSettings.childWardrobeFactor}
                onChange={v => updateMarketSetting("childWardrobeFactor", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.poorWardrobeFactorTip")}>
            <td />
            <td>{t("simulation.poorWardrobeFactor")}</td>
            <td colSpan={2}>
              <SliderInput
                id="poorWardrobeFactor"
                min={MARKET_SETTING_LIMITS.poorWardrobeFactor.min}
                max={MARKET_SETTING_LIMITS.poorWardrobeFactor.max}
                step={MARKET_SETTING_LIMITS.poorWardrobeFactor.step}
                value={marketSettings.poorWardrobeFactor}
                onChange={v => updateMarketSetting("poorWardrobeFactor", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.undyedWoolWardrobeShareTip")}>
            <td />
            <td>{t("simulation.undyedWoolWardrobeShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="undyedWoolWardrobeShare"
                min={MARKET_SETTING_LIMITS.undyedWoolWardrobeShare.min}
                max={MARKET_SETTING_LIMITS.undyedWoolWardrobeShare.max}
                step={MARKET_SETTING_LIMITS.undyedWoolWardrobeShare.step}
                value={marketSettings.undyedWoolWardrobeShare}
                onChange={v => updateMarketSetting("undyedWoolWardrobeShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.sheepPerRuralPersonTip")}>
            <td />
            <td>{t("simulation.sheepPerRuralPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="sheepPerRuralPerson"
                min={MARKET_SETTING_LIMITS.sheepPerRuralPerson.min}
                max={MARKET_SETTING_LIMITS.sheepPerRuralPerson.max}
                step={MARKET_SETTING_LIMITS.sheepPerRuralPerson.step}
                value={marketSettings.sheepPerRuralPerson}
                onChange={v => updateMarketSetting("sheepPerRuralPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.sheepTargetRangeTip")}>
            <td />
            <td>
              <label htmlFor="sheepTargetRange">{t("simulation.sheepTargetRange")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="sheepTargetRange"
                value={marketSettings.sheepTargetRange}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      sheepTargetRange: e.target.value as SheepTargetRangeMode
                    })
                  )
                }
              >
                {SHEEP_TARGET_RANGE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.sheepTargetRange_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.woolHerdBalanceTip")}>
            <td />
            <td>
              <label htmlFor="woolHerdBalance">{t("simulation.woolHerdBalance")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="woolHerdBalance"
                value={marketSettings.woolHerdBalance}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      woolHerdBalance: e.target.value as WoolHerdBalanceMode
                    })
                  )
                }
              >
                {WOOL_HERD_BALANCE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.woolHerdBalance_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.woolHerdAdjustPerYearTip")}>
            <td />
            <td>{t("simulation.woolHerdAdjustPerYear")}</td>
            <td colSpan={2}>
              <SliderInput
                id="woolHerdAdjustPerYear"
                min={MARKET_SETTING_LIMITS.woolHerdAdjustPerYear.min}
                max={MARKET_SETTING_LIMITS.woolHerdAdjustPerYear.max}
                step={MARKET_SETTING_LIMITS.woolHerdAdjustPerYear.step}
                value={marketSettings.woolHerdAdjustPerYear}
                onChange={v => updateMarketSetting("woolHerdAdjustPerYear", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.closedWoolHerdMarginTip")}>
            <td />
            <td>{t("simulation.closedWoolHerdMargin")}</td>
            <td colSpan={2}>
              <SliderInput
                id="closedWoolHerdMargin"
                min={MARKET_SETTING_LIMITS.closedWoolHerdMargin.min}
                max={MARKET_SETTING_LIMITS.closedWoolHerdMargin.max}
                step={MARKET_SETTING_LIMITS.closedWoolHerdMargin.step}
                value={marketSettings.closedWoolHerdMargin}
                onChange={v => updateMarketSetting("closedWoolHerdMargin", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.closedWoolHerdFactorMinTip")}>
            <td />
            <td>{t("simulation.closedWoolHerdFactorMin")}</td>
            <td colSpan={2}>
              <SliderInput
                id="closedWoolHerdFactorMin"
                min={MARKET_SETTING_LIMITS.closedWoolHerdFactorMin.min}
                max={MARKET_SETTING_LIMITS.closedWoolHerdFactorMin.max}
                step={MARKET_SETTING_LIMITS.closedWoolHerdFactorMin.step}
                value={marketSettings.closedWoolHerdFactorMin}
                onChange={v => updateMarketSetting("closedWoolHerdFactorMin", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.woadHectaresPerThousandPeopleTip")}>
            <td />
            <td>{t("simulation.woadHectaresPerThousandPeople")}</td>
            <td colSpan={2}>
              <SliderInput
                id="woadHectaresPerThousandPeople"
                min={MARKET_SETTING_LIMITS.woadHectaresPerThousandPeople.min}
                max={MARKET_SETTING_LIMITS.woadHectaresPerThousandPeople.max}
                step={MARKET_SETTING_LIMITS.woadHectaresPerThousandPeople.step}
                value={marketSettings.woadHectaresPerThousandPeople}
                onChange={v => updateMarketSetting("woadHectaresPerThousandPeople", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.livestockEraScalingTip")}>
            <td />
            <td>
              <label htmlFor="livestockEraScaling">{t("simulation.livestockEraScaling")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="livestockEraScaling"
                value={marketSettings.livestockEraScaling}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({ livestockEraScaling: e.target.value as LivestockEraScalingMode })
                  )
                }
              >
                {LIVESTOCK_ERA_SCALING_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.livestockEraScaling_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.livestockEraFloorTip")}>
            <td />
            <td>
              <label htmlFor="livestockEraFloor">{t("simulation.livestockEraFloor")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="livestockEraFloor"
                value={marketSettings.livestockEraFloor}
                disabled={marketSettings.livestockEraScaling === "fixed"}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({ livestockEraFloor: e.target.value as LivestockEraFloorMode })
                  )
                }
              >
                {LIVESTOCK_ERA_FLOOR_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.livestockEraFloor_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.grazingDryMatterIntakeShareTip")}>
            <td />
            <td>{t("simulation.grazingDryMatterIntakeShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="grazingDryMatterIntakeShare"
                min={MARKET_SETTING_LIMITS.grazingDryMatterIntakeShare.min}
                max={MARKET_SETTING_LIMITS.grazingDryMatterIntakeShare.max}
                step={MARKET_SETTING_LIMITS.grazingDryMatterIntakeShare.step}
                value={marketSettings.grazingDryMatterIntakeShare}
                onChange={v => updateMarketSetting("grazingDryMatterIntakeShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.sheepLiveWeightKgTip")}>
            <td />
            <td>{t("simulation.sheepLiveWeightKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="sheepLiveWeightKg"
                min={MARKET_SETTING_LIMITS.sheepLiveWeightKg.min}
                max={MARKET_SETTING_LIMITS.sheepLiveWeightKg.max}
                step={MARKET_SETTING_LIMITS.sheepLiveWeightKg.step}
                value={marketSettings.sheepLiveWeightKg}
                onChange={v => updateMarketSetting("sheepLiveWeightKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.goatLiveWeightKgTip")}>
            <td />
            <td>{t("simulation.goatLiveWeightKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="goatLiveWeightKg"
                min={MARKET_SETTING_LIMITS.goatLiveWeightKg.min}
                max={MARKET_SETTING_LIMITS.goatLiveWeightKg.max}
                step={MARKET_SETTING_LIMITS.goatLiveWeightKg.step}
                value={marketSettings.goatLiveWeightKg}
                onChange={v => updateMarketSetting("goatLiveWeightKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.cattleLiveWeightKgTip")}>
            <td />
            <td>{t("simulation.cattleLiveWeightKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="cattleLiveWeightKg"
                min={MARKET_SETTING_LIMITS.cattleLiveWeightKg.min}
                max={MARKET_SETTING_LIMITS.cattleLiveWeightKg.max}
                step={MARKET_SETTING_LIMITS.cattleLiveWeightKg.step}
                value={marketSettings.cattleLiveWeightKg}
                onChange={v => updateMarketSetting("cattleLiveWeightKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.horseLiveWeightKgTip")}>
            <td />
            <td>{t("simulation.horseLiveWeightKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="horseLiveWeightKg"
                min={MARKET_SETTING_LIMITS.horseLiveWeightKg.min}
                max={MARKET_SETTING_LIMITS.horseLiveWeightKg.max}
                step={MARKET_SETTING_LIMITS.horseLiveWeightKg.step}
                value={marketSettings.horseLiveWeightKg}
                onChange={v => updateMarketSetting("horseLiveWeightKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.horsePastureFeedShareTip")}>
            <td />
            <td>{t("simulation.horsePastureFeedShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="horsePastureFeedShare"
                min={MARKET_SETTING_LIMITS.horsePastureFeedShare.min}
                max={MARKET_SETTING_LIMITS.horsePastureFeedShare.max}
                step={MARKET_SETTING_LIMITS.horsePastureFeedShare.step}
                value={marketSettings.horsePastureFeedShare}
                onChange={v => updateMarketSetting("horsePastureFeedShare", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.camelLiveWeightKgTip")}>
            <td />
            <td>{t("simulation.camelLiveWeightKg")}</td>
            <td colSpan={2}>
              <SliderInput
                id="camelLiveWeightKg"
                min={MARKET_SETTING_LIMITS.camelLiveWeightKg.min}
                max={MARKET_SETTING_LIMITS.camelLiveWeightKg.max}
                step={MARKET_SETTING_LIMITS.camelLiveWeightKg.step}
                value={marketSettings.camelLiveWeightKg}
                onChange={v => updateMarketSetting("camelLiveWeightKg", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.stapleSeasonalRisePerMonthTip")}>
            <td />
            <td>{t("simulation.stapleSeasonalRisePerMonth")}</td>
            <td colSpan={2}>
              <SliderInput
                id="stapleSeasonalRisePerMonth"
                min={MARKET_SETTING_LIMITS.stapleSeasonalRisePerMonth.min}
                max={MARKET_SETTING_LIMITS.stapleSeasonalRisePerMonth.max}
                step={MARKET_SETTING_LIMITS.stapleSeasonalRisePerMonth.step}
                value={marketSettings.stapleSeasonalRisePerMonth}
                onChange={v => updateMarketSetting("stapleSeasonalRisePerMonth", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.staplePriceCeilingTip")}>
            <td />
            <td>{t("simulation.staplePriceCeiling")}</td>
            <td colSpan={2}>
              <SliderInput
                id="staplePriceCeiling"
                min={MARKET_SETTING_LIMITS.staplePriceCeiling.min}
                max={MARKET_SETTING_LIMITS.staplePriceCeiling.max}
                step={MARKET_SETTING_LIMITS.staplePriceCeiling.step}
                value={marketSettings.staplePriceCeiling}
                onChange={v => updateMarketSetting("staplePriceCeiling", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.staplePriceFloorTip")}>
            <td />
            <td>{t("simulation.staplePriceFloor")}</td>
            <td colSpan={2}>
              <SliderInput
                id="staplePriceFloor"
                min={MARKET_SETTING_LIMITS.staplePriceFloor.min}
                max={MARKET_SETTING_LIMITS.staplePriceFloor.max}
                step={MARKET_SETTING_LIMITS.staplePriceFloor.step}
                value={marketSettings.staplePriceFloor}
                onChange={v => updateMarketSetting("staplePriceFloor", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.stapleSurplusElasticityTip")}>
            <td />
            <td>{t("simulation.stapleSurplusElasticity")}</td>
            <td colSpan={2}>
              <SliderInput
                id="stapleSurplusElasticity"
                min={MARKET_SETTING_LIMITS.stapleSurplusElasticity.min}
                max={MARKET_SETTING_LIMITS.stapleSurplusElasticity.max}
                step={MARKET_SETTING_LIMITS.stapleSurplusElasticity.step}
                value={marketSettings.stapleSurplusElasticity}
                onChange={v => updateMarketSetting("stapleSurplusElasticity", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.harvestVariabilityTip")}>
            <td />
            <td>{t("simulation.harvestVariability")}</td>
            <td colSpan={2}>
              <SliderInput
                id="harvestVariability"
                min={MARKET_SETTING_LIMITS.harvestVariability.min}
                max={MARKET_SETTING_LIMITS.harvestVariability.max}
                step={MARKET_SETTING_LIMITS.harvestVariability.step}
                value={marketSettings.harvestVariability}
                onChange={v => updateMarketSetting("harvestVariability", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.dairyTraditionSourceTip")}>
            <td />
            <td>
              <label htmlFor="dairyTraditionSource">{t("simulation.dairyTraditionSource")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="dairyTraditionSource"
                value={marketSettings.dairyTraditionSource}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      dairyTraditionSource: e.target.value as DairyTraditionSourceMode
                    })
                  )
                }
              >
                {DAIRY_TRADITION_SOURCE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.dairyTraditionSource_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.dairyTraditionHalfLifeYearsTip")}>
            <td />
            <td>{t("simulation.dairyTraditionHalfLifeYears")}</td>
            <td colSpan={2}>
              <SliderInput
                id="dairyTraditionHalfLifeYears"
                min={MARKET_SETTING_LIMITS.dairyTraditionHalfLifeYears.min}
                max={MARKET_SETTING_LIMITS.dairyTraditionHalfLifeYears.max}
                step={MARKET_SETTING_LIMITS.dairyTraditionHalfLifeYears.step}
                value={marketSettings.dairyTraditionHalfLifeYears}
                onChange={v => updateMarketSetting("dairyTraditionHalfLifeYears", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.animalProteinCapGramsPerDayTip")}>
            <td />
            <td>{t("simulation.animalProteinCapGramsPerDay")}</td>
            <td colSpan={2}>
              <SliderInput
                id="animalProteinCapGramsPerDay"
                min={MARKET_SETTING_LIMITS.animalProteinCapGramsPerDay.min}
                max={MARKET_SETTING_LIMITS.animalProteinCapGramsPerDay.max}
                step={MARKET_SETTING_LIMITS.animalProteinCapGramsPerDay.step}
                value={marketSettings.animalProteinCapGramsPerDay}
                onChange={v => updateMarketSetting("animalProteinCapGramsPerDay", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.cheeseStorageLossPerMonthTip")}>
            <td />
            <td>{t("simulation.cheeseStorageLossPerMonth")}</td>
            <td colSpan={2}>
              <SliderInput
                id="cheeseStorageLossPerMonth"
                min={MARKET_SETTING_LIMITS.cheeseStorageLossPerMonth.min}
                max={MARKET_SETTING_LIMITS.cheeseStorageLossPerMonth.max}
                step={MARKET_SETTING_LIMITS.cheeseStorageLossPerMonth.step}
                value={marketSettings.cheeseStorageLossPerMonth}
                onChange={v => updateMarketSetting("cheeseStorageLossPerMonth", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.cheesePriceElasticityTip")}>
            <td />
            <td>{t("simulation.cheesePriceElasticity")}</td>
            <td colSpan={2}>
              <SliderInput
                id="cheesePriceElasticity"
                min={MARKET_SETTING_LIMITS.cheesePriceElasticity.min}
                max={MARKET_SETTING_LIMITS.cheesePriceElasticity.max}
                step={MARKET_SETTING_LIMITS.cheesePriceElasticity.step}
                value={marketSettings.cheesePriceElasticity}
                onChange={v => updateMarketSetting("cheesePriceElasticity", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.guildSurplusUseTip")}>
            <td />
            <td>
              <label htmlFor="guildSurplusUse">{t("simulation.guildSurplusUse")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="guildSurplusUse"
                value={marketSettings.guildSurplusUse}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      guildSurplusUse: e.target.value as GuildSurplusUseMode
                    })
                  )
                }
              >
                {GUILD_SURPLUS_USE_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.guildSurplusUse_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.guildSpendRateTip")}>
            <td />
            <td>{t("simulation.guildSpendRate")}</td>
            <td colSpan={2}>
              <SliderInput
                id="guildSpendRate"
                min={MARKET_SETTING_LIMITS.guildSpendRate.min}
                max={MARKET_SETTING_LIMITS.guildSpendRate.max}
                step={MARKET_SETTING_LIMITS.guildSpendRate.step}
                value={marketSettings.guildSpendRate}
                onChange={v => updateMarketSetting("guildSpendRate", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.guildReserveMonthsTip")}>
            <td />
            <td>{t("simulation.guildReserveMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="guildReserveMonths"
                min={MARKET_SETTING_LIMITS.guildReserveMonths.min}
                max={MARKET_SETTING_LIMITS.guildReserveMonths.max}
                step={MARKET_SETTING_LIMITS.guildReserveMonths.step}
                value={marketSettings.guildReserveMonths}
                onChange={v => updateMarketSetting("guildReserveMonths", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.candleDemandTip")}>
            <td />
            <td>
              <label htmlFor="candleDemand">{t("simulation.candleDemand")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="candleDemand"
                value={marketSettings.candleDemand}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      candleDemand: e.target.value as CandleDemandMode
                    })
                  )
                }
              >
                {CANDLE_DEMAND_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.candleDemand_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralTallowCandlesTip")}>
            <td />
            <td>
              <label htmlFor="ruralTallowCandles">{t("simulation.ruralTallowCandles")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="ruralTallowCandles"
                disabled={marketSettings.candleDemand !== "everyone"}
                value={marketSettings.ruralTallowCandles}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      ruralTallowCandles: e.target.value as RuralTallowCandlesMode
                    })
                  )
                }
              >
                {RURAL_TALLOW_CANDLES_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.ruralTallowCandles_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.candleKgPerPersonTip")}>
            <td />
            <td>{t("simulation.candleKgPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="candleKgPerPerson"
                min={MARKET_SETTING_LIMITS.candleKgPerPerson.min}
                max={MARKET_SETTING_LIMITS.candleKgPerPerson.max}
                step={MARKET_SETTING_LIMITS.candleKgPerPerson.step}
                value={marketSettings.candleKgPerPerson}
                onChange={v => updateMarketSetting("candleKgPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.waxCandleKgPerPersonTip")}>
            <td />
            <td>{t("simulation.waxCandleKgPerPerson")}</td>
            <td colSpan={2}>
              <SliderInput
                id="waxCandleKgPerPerson"
                min={MARKET_SETTING_LIMITS.waxCandleKgPerPerson.min}
                max={MARKET_SETTING_LIMITS.waxCandleKgPerPerson.max}
                step={MARKET_SETTING_LIMITS.waxCandleKgPerPerson.step}
                value={marketSettings.waxCandleKgPerPerson}
                onChange={v => updateMarketSetting("waxCandleKgPerPerson", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.ruralChandlersPerThousandTip")}>
            <td />
            <td>{t("simulation.ruralChandlersPerThousand")}</td>
            <td colSpan={2}>
              <SliderInput
                id="ruralChandlersPerThousand"
                min={MARKET_SETTING_LIMITS.ruralChandlersPerThousand.min}
                max={MARKET_SETTING_LIMITS.ruralChandlersPerThousand.max}
                step={MARKET_SETTING_LIMITS.ruralChandlersPerThousand.step}
                value={marketSettings.ruralChandlersPerThousand}
                onChange={v => updateMarketSetting("ruralChandlersPerThousand", v)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.wageSubsistenceMultipleTip")}>
            <td />
            <td>{t("simulation.wageSubsistenceMultiple")}</td>
            <td colSpan={2}>
              <SliderInput
                id="wageSubsistenceMultiple"
                min={MARKET_SETTING_LIMITS.wageSubsistenceMultiple.min}
                max={MARKET_SETTING_LIMITS.wageSubsistenceMultiple.max}
                step={MARKET_SETTING_LIMITS.wageSubsistenceMultiple.step}
                value={marketSettings.wageSubsistenceMultiple}
                onChange={v => updateMarketSetting("wageSubsistenceMultiple", v)}
              />
            </td>
          </tr>

          <tr>
            <td colSpan={4}>
              <p data-tip={t("simulation.craftsHeadingTip")}>{t("simulation.craftsHeading")}</p>
            </td>
          </tr>
          <tr data-tip={t("simulation.craftEmploymentShareTip")}>
            <td />
            <td>{t("simulation.craftEmploymentShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="craftEmploymentShare"
                min={CRAFT_EMPLOYMENT_SHARE_LIMITS.min * 100}
                max={CRAFT_EMPLOYMENT_SHARE_LIMITS.max * 100}
                step={CRAFT_EMPLOYMENT_SHARE_LIMITS.step * 100}
                value={Math.round(craftEmploymentShare * 100)}
                onChange={v => {
                  const share = Number(v) / 100;
                  if (Number.isFinite(share)) setCraftEmploymentShareState(setCraftEmploymentShare(share));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.craftServiceRatioTip")}>
            <td />
            <td>{t("simulation.craftServiceRatio")}</td>
            <td colSpan={2}>
              <SliderInput
                id="craftServiceRatio"
                min={CRAFT_SERVICE_RATIO_LIMITS.min}
                max={CRAFT_SERVICE_RATIO_LIMITS.max}
                step={CRAFT_SERVICE_RATIO_LIMITS.step}
                value={craftServiceRatio}
                onChange={v => {
                  const ratio = Number(v);
                  if (Number.isFinite(ratio)) setCraftServiceRatioState(setCraftServiceRatio(ratio));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.economySourceEraTip")}>
            <td />
            <td>
              <label htmlFor="economySourceEra">{t("simulation.economySourceEra")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="economySourceEra"
                value={economySourceEra}
                onChange={e => setEconomySourceEraState(setEconomySourceEra(e.target.value as EconomySourceEra))}
              >
                {ECONOMY_SOURCE_ERAS.map(era => (
                  <option key={era} value={era}>
                    {t(`simulation.economySourceEra_${era}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.treelessTownAleWoodlandTip")}>
            <td />
            <td>{t("simulation.treelessTownAleWoodland")}</td>
            <td colSpan={2}>
              <SliderInput
                id="treelessTownAleWoodland"
                min={TREELESS_TOWN_ALE_WOODLAND_LIMITS.min * 100}
                max={TREELESS_TOWN_ALE_WOODLAND_LIMITS.max * 100}
                step={TREELESS_TOWN_ALE_WOODLAND_LIMITS.step * 100}
                value={Math.round(treelessTownAleWoodland * 100)}
                onChange={v => {
                  const share = Number(v) / 100;
                  if (Number.isFinite(share)) setTreelessTownAleWoodlandState(setTreelessTownAleWoodland(share));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townAleTaxedShareTip")}>
            <td />
            <td>{t("simulation.townAleTaxedShare")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townAleTaxedShare"
                min={TOWN_ALE_TAXED_SHARE_LIMITS.min * 100}
                max={TOWN_ALE_TAXED_SHARE_LIMITS.max * 100}
                step={TOWN_ALE_TAXED_SHARE_LIMITS.step * 100}
                value={Math.round(townAleTaxedShare * 100)}
                onChange={v => {
                  const share = Number(v) / 100;
                  if (Number.isFinite(share)) setTownAleTaxedShareState(setTownAleTaxedShare(share));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townAlePoorLitersTip")}>
            <td />
            <td>{t("simulation.townAlePoorLiters")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townAlePoorLiters"
                min={TOWN_ALE_POOR_LITERS_LIMITS.min}
                max={TOWN_ALE_POOR_LITERS_LIMITS.max}
                step={TOWN_ALE_POOR_LITERS_LIMITS.step}
                value={townAlePoorLiters}
                onChange={v => {
                  const liters = Number(v);
                  if (Number.isFinite(liters)) setTownAlePoorLitersState(setTownAlePoorLiters(liters));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.householdHoneyKilogramsTip")}>
            <td />
            <td>{t("simulation.householdHoneyKilograms")}</td>
            <td colSpan={2}>
              <SliderInput
                id="householdHoneyKilograms"
                min={HOUSEHOLD_HONEY_KG_LIMITS.min}
                max={HOUSEHOLD_HONEY_KG_LIMITS.max}
                step={HOUSEHOLD_HONEY_KG_LIMITS.step}
                value={householdHoneyKilograms}
                onChange={v => {
                  const kilograms = Number(v);
                  if (Number.isFinite(kilograms))
                    setHouseholdHoneyKilogramsState(setHouseholdHoneyKilograms(kilograms));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townMeadLitersTip")}>
            <td />
            <td>{t("simulation.townMeadLiters")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townMeadLiters"
                min={TOWN_MEAD_LITERS_LIMITS.min}
                max={TOWN_MEAD_LITERS_LIMITS.max}
                step={TOWN_MEAD_LITERS_LIMITS.step}
                value={townMeadLiters}
                onChange={v => {
                  const liters = Number(v);
                  if (Number.isFinite(liters)) setTownMeadLitersState(setTownMeadLiters(liters));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townSoapKilogramsTip")}>
            <td />
            <td>{t("simulation.townSoapKilograms")}</td>
            <td colSpan={2}>
              <SliderInput
                id="townSoapKilograms"
                min={TOWN_SOAP_KG_LIMITS.min}
                max={TOWN_SOAP_KG_LIMITS.max}
                step={TOWN_SOAP_KG_LIMITS.step}
                value={townSoapKilograms}
                onChange={v => {
                  const kilograms = Number(v);
                  if (Number.isFinite(kilograms)) setTownSoapKilogramsState(setTownSoapKilograms(kilograms));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.craftCreditMonthsTip")}>
            <td />
            <td>{t("simulation.craftCreditMonths")}</td>
            <td colSpan={2}>
              <SliderInput
                id="craftCreditMonths"
                min={CRAFT_CREDIT_MONTHS_LIMITS.min}
                max={CRAFT_CREDIT_MONTHS_LIMITS.max}
                step={CRAFT_CREDIT_MONTHS_LIMITS.step}
                value={craftCreditMonths}
                onChange={v => {
                  const months = Number(v);
                  if (Number.isFinite(months)) setCraftCreditMonthsState(setCraftCreditMonths(months));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.townSurplusSweepTip")}>
            <td />
            <td>
              <label htmlFor="townSurplusSweep">{t("simulation.townSurplusSweep")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="townSurplusSweep"
                value={marketSettings.townSurplusSweep}
                onChange={e =>
                  setMarketSettingsState(
                    setMarketSettings({
                      townSurplusSweep: e.target.value as TownSurplusSweepMode
                    })
                  )
                }
              >
                {TOWN_SURPLUS_SWEEP_MODES.map(mode => (
                  <option key={mode} value={mode}>
                    {t(`simulation.townSurplusSweep_${mode}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.raisinStorageLossTip")}>
            <td />
            <td>{t("simulation.raisinStorageLoss")}</td>
            <td colSpan={2}>
              <SliderInput
                id="raisinStorageLoss"
                min={RAISIN_STORAGE_LOSS_LIMITS.min * 100}
                max={RAISIN_STORAGE_LOSS_LIMITS.max * 100}
                step={RAISIN_STORAGE_LOSS_LIMITS.step * 100}
                value={Math.round(raisinStorageLoss * 1000) / 10}
                onChange={v => {
                  const percent = Number(v);
                  if (Number.isFinite(percent)) setRaisinStorageLossState(setRaisinStorageLoss(percent / 100));
                }}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.containerReuseCostTip")}>
            <td />
            <td>{t("simulation.containerReuseCost")}</td>
            <td colSpan={2}>
              <SliderInput
                id="containerReuseCost"
                min={CONTAINER_REUSE_COST_LIMITS.min * 100}
                max={CONTAINER_REUSE_COST_LIMITS.max * 100}
                step={CONTAINER_REUSE_COST_LIMITS.step * 100}
                value={Math.round(containerReuseCost * 100)}
                onChange={v => {
                  const share = Number(v) / 100;
                  if (Number.isFinite(share)) setContainerReuseCostState(setContainerReuseCost(share));
                }}
              />
            </td>
          </tr>

          <tr>
            <td colSpan={4}>
              <p data-tip={t("simulation.systemsHeadingTip")}>{t("simulation.systemsHeading")}</p>
            </td>
          </tr>
          <tr data-tip={t("simulation.demographicsTip")}>
            <td>
              <LockIconButton id="simDemographics" value={String(simDemographics)} />
            </td>
            <td>
              <label htmlFor="simDemographics">{t("simulation.demographics")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="simDemographics"
                type="checkbox"
                checked={simDemographics}
                onChange={e => setStoredMapSetting("simDemographics", e.target.checked)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.dayRollbackTip")}>
            <td />
            <td>
              <label htmlFor="simDayRollback">{t("simulation.dayRollback")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="simDayRollback"
                type="checkbox"
                checked={options.simDayRollback}
                onChange={e => updateOption("simDayRollback", e.target.checked)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.manpowerLedgerTip")}>
            <td>
              <LockIconButton id="simManpower" value={String(simManpower)} />
            </td>
            <td>
              <label htmlFor="simManpower">{t("simulation.manpowerLedger")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="simManpower"
                type="checkbox"
                checked={simManpower}
                onChange={e => setStoredMapSetting("simManpower", e.target.checked)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.settlementGrowthTip")}>
            <td>
              <LockIconButton id="ruralUrbanMigration" value={String(ruralUrbanMigration)} />
            </td>
            <td>
              <label htmlFor="ruralUrbanMigration">{t("simulation.settlementGrowth")}</label>
            </td>
            <td colSpan={2}>
              <select
                id="ruralUrbanMigration"
                value={ruralUrbanMigration}
                onChange={e => setStoredMapSetting("ruralUrbanMigration", e.target.value as "independent" | "megacity")}
              >
                <option value="independent">{t("simulation.growthIndependent")}</option>
                <option value="megacity">{t("simulation.growthMegacity")}</option>
              </select>
            </td>
          </tr>
          <tr data-tip={t("simulation.militaryRecoveryTip")}>
            <td>
              <LockIconButton id="simMilitaryRecovery" value={String(simMilitaryRecovery)} />
            </td>
            <td>
              <label htmlFor="simMilitaryRecovery">{t("simulation.militaryRecovery")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="simMilitaryRecovery"
                type="checkbox"
                checked={simMilitaryRecovery}
                onChange={e => setStoredMapSetting("simMilitaryRecovery", e.target.checked)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.recruitQualityTip")}>
            <td>
              <LockIconButton id="recruitQualityEnabled" value={String(recruitQualityEnabled)} />
            </td>
            <td>
              <label htmlFor="recruitQualityEnabled">{t("simulation.recruitQuality")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="recruitQualityEnabled"
                type="checkbox"
                checked={recruitQualityEnabled}
                onChange={e => setStoredMapSetting("recruitQualityEnabled", e.target.checked)}
              />
            </td>
          </tr>
          <tr data-tip={t("simulation.femaleLevyTip")}>
            <td>
              <LockIconButton id="femaleLevyEnabled" value={String(femaleLevyEnabled)} />
            </td>
            <td>
              <label htmlFor="femaleLevyEnabled">{t("simulation.femaleLevy")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="femaleLevyEnabled"
                type="checkbox"
                checked={femaleLevyEnabled}
                onChange={e => setStoredMapSetting("femaleLevyEnabled", e.target.checked)}
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};
