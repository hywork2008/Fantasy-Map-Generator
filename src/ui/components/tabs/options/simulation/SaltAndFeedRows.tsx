import {
  BYPRODUCT_FARMGATE_MODES,
  FEED_CRISIS_BUDGET_MODES,
  FEED_SHORTFALL_RESPONSE_MODES,
  FEED_SHORTFALL_TIMING_MODES,
  FODDER_VALUE_MODES,
  FOOTWEAR_DEMAND_MODES,
  GRAIN_FEED_MODES,
  HAY_CATCH_UP_MODES,
  HAY_PLAN_HERD_MODES,
  HERD_OFFTAKE_SPREAD_MODES,
  LEAN_CONDITION_MODES,
  LEAN_CULL_MODES,
  LEAN_DEATH_MODES,
  RURAL_REST_DAYS_MODES,
  RURAL_WORK_YEAR_MODES,
  SALT_IMPORT_MODES,
  URBAN_HARVEST_HELP_MODES
} from "@/simulation/marketSettings";
import { MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Salt, rural work and livestock feed. */
export const SaltAndFeedRows = () => (
  <>
    <MarketSelectRow setting="saltImports" modes={SALT_IMPORT_MODES} />
    <MarketSliderRow setting="saltReserveMonths" />
    <MarketSliderRow setting="solarSaltVariability" />
    <MarketSliderRow setting="saltCreditMonths" />
    <MarketSliderRow setting="saltworksRentShare" />
    <MarketSliderRow setting="inlandHerbageSodium" />
    <MarketSliderRow setting="coastalHerbageSodium" />
    <MarketSliderRow setting="seaSprayDecayKm" />
    <MarketSliderRow setting="aridHerbageSodium" />
    <MarketSliderRow setting="saltLickShare" />
    <MarketSliderRow setting="livestockSaltReserveMonths" />
    <MarketSliderRow setting="saltMilkLoss" />
    <MarketSliderRow setting="saltMaxCarcassLoss" />
    <MarketSliderRow setting="saltBirthLoss" />
    <MarketSliderRow setting="saltCullThreshold" />
    <MarketSliderRow setting="saltDeathMonths" />
    <MarketSelectRow setting="footwearDemand" modes={FOOTWEAR_DEMAND_MODES} />
    <MarketSliderRow setting="footwearPairsPerPerson" />
    <MarketSliderRow setting="leatherGoodsShare" />
    <MarketSliderRow setting="sheepGoatLeatherShare" />
    <MarketSelectRow setting="urbanHarvestHelp" modes={URBAN_HARVEST_HELP_MODES} />
    <MarketSliderRow setting="urbanHarvestHelpShare" />
    <MarketSelectRow setting="hayCatchUp" modes={HAY_CATCH_UP_MODES} />
    <MarketSliderRow setting="hayCatchUpMonths" />
    <MarketSelectRow setting="ruralWorkYear" modes={RURAL_WORK_YEAR_MODES} />
    <MarketSliderRow setting="ruralWorkDaysPerYear" />
    <MarketSliderRow setting="ruralChoreDaysPerAdult" />
    <MarketSelectRow setting="ruralRestDays" modes={RURAL_REST_DAYS_MODES} />
    <MarketSliderRow setting="ruralRestDaysCustom" />
    <MarketSelectRow setting="grainFeed" modes={GRAIN_FEED_MODES} />
    <MarketSelectRow setting="feedShortfallResponse" modes={FEED_SHORTFALL_RESPONSE_MODES} />
    <MarketSelectRow setting="feedShortfallTiming" modes={FEED_SHORTFALL_TIMING_MODES} />
    <MarketSliderRow setting="feedShortfallWorkShare" />
    <MarketSelectRow setting="leanCondition" modes={LEAN_CONDITION_MODES} />
    <MarketSliderRow setting="leanReserveMonths" />
    <MarketSliderRow setting="leanMaxCarcassLoss" />
    <MarketSliderRow setting="leanRefeedShare" />
    <MarketSliderRow setting="leanMilkLoss" />
    <MarketSelectRow setting="leanCull" modes={LEAN_CULL_MODES} />
    <MarketSliderRow setting="leanCullThreshold" />
    <MarketSelectRow setting="leanDeaths" modes={LEAN_DEATH_MODES} />
    <MarketSelectRow setting="fodderValue" modes={FODDER_VALUE_MODES} />
    <MarketSelectRow setting="feedCrisisBudget" modes={FEED_CRISIS_BUDGET_MODES} />
    <MarketSliderRow setting="feedCrisisCashShare" />
    <MarketSelectRow setting="hayPlanHerd" modes={HAY_PLAN_HERD_MODES} />
    <MarketSelectRow setting="herdOfftakeSpread" modes={HERD_OFFTAKE_SPREAD_MODES} />
    <MarketSelectRow setting="byproductFarmgate" modes={BYPRODUCT_FARMGATE_MODES} />
  </>
);
