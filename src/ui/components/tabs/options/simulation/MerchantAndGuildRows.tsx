import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import {
  CHARACTER_RESERVE_MODES,
  GUILD_MASTER_INCOME_MODES,
  GUILD_MASTER_SEAT_MODES,
  getMarketGenerationSpacing,
  HEIRLESS_ESTATE_MODES,
  MARKET_DISSOLVE_CARGO_MODES,
  MARKET_SETTING_LIMITS,
  MERCHANT_PROFIT_USES,
  STATE_BUDGET_INCOME_MODES
} from "@/simulation/marketSettings";
import { SliderInput } from "@/ui/components/SliderInput";
import { useMarketSettings } from "./marketSettingsContext";
import { HeadingRow, MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Founding of markets, merchant profit, reserves, estates and guild masters. */
export const MerchantAndGuildRows = () => {
  const { t } = useTranslation();
  const { marketSettings, updateMarketSetting } = useMarketSettings();
  const generationSpacing = getMarketGenerationSpacing(
    worldContext.graphWidth,
    worldContext.graphHeight,
    worldContext.pack?.burgs?.length ?? 0
  );
  return (
    <>
      <HeadingRow id="marketsHeading" />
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
      <MarketSliderRow setting="dissolveWealthShare" id="marketDissolveWealthShare" percent />
      <MarketSliderRow setting="dissolveMonths" id="marketDissolveMonths" />
      <MarketSelectRow setting="dissolveCargo" id="marketDissolveCargo" modes={MARKET_DISSOLVE_CARGO_MODES} />
      <MarketSliderRow setting="surplusReserveFactor" id="marketSurplusReserveFactor" />
      <MarketSliderRow setting="harvestReserveMonths" id="marketHarvestReserveMonths" />
      <MarketSliderRow setting="surplusRuralWeight" id="marketSurplusRuralWeight" percent />
      <MarketSliderRow setting="merchantProfitShare" percent />
      <MarketSelectRow setting="merchantProfitUse" modes={MERCHANT_PROFIT_USES} />
      <MarketSelectRow setting="characterReserve" modes={CHARACTER_RESERVE_MODES} />
      <MarketSliderRow setting="merchantReserveYears" />
      <MarketSliderRow setting="rulerReserveYears" />
      <MarketSliderRow setting="officeReserveYears" />
      <MarketSliderRow setting="commanderReserveYears" />
      <MarketSliderRow setting="commonReserveYears" />
      <MarketSelectRow setting="heirlessEstate" modes={HEIRLESS_ESTATE_MODES} />
      <MarketSliderRow setting="estateClaimMonths" />
      <MarketSelectRow setting="stateBudgetIncome" modes={STATE_BUDGET_INCOME_MODES} />
      <MarketSelectRow setting="guildMasterSeat" modes={GUILD_MASTER_SEAT_MODES} />
      <MarketSelectRow setting="guildMasterIncome" modes={GUILD_MASTER_INCOME_MODES} />
      <MarketSliderRow setting="guildMasterWorkshopShare" />
      <MarketSliderRow setting="guildMasterRetireRatio" />
    </>
  );
};
