import { useTranslation } from "react-i18next";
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
  type HayCatchUpMode,
  HERD_OFFTAKE_SPREAD_MODES,
  LEAN_CONDITION_MODES,
  LEAN_CULL_MODES,
  LEAN_DEATH_MODES,
  RURAL_REST_DAYS_MODES,
  RURAL_WORK_YEAR_MODES,
  type RuralRestDaysMode,
  type RuralWorkYearMode,
  SALT_IMPORT_MODES,
  setMarketSettings,
  URBAN_HARVEST_HELP_MODES
} from "@/simulation/marketSettings";
import { useMarketSettings } from "./marketSettingsContext";
import { MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Salt, rural work and livestock feed. */
export const SaltAndFeedRows = () => {
  const { t } = useTranslation();
  const { marketSettings } = useMarketSettings();
  return (
    <>
      <MarketSelectRow setting="saltImports" modes={SALT_IMPORT_MODES} />
      <MarketSliderRow setting="saltReserveMonths" />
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
      <MarketSelectRow setting="urbanHarvestHelp" modes={URBAN_HARVEST_HELP_MODES} />
      <MarketSliderRow setting="urbanHarvestHelpShare" />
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
      <MarketSliderRow setting="hayCatchUpMonths" />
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
      <MarketSliderRow setting="ruralWorkDaysPerYear" />
      <MarketSliderRow setting="ruralChoreDaysPerAdult" />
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
};
