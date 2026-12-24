import {
  CANDLE_DEMAND_MODES,
  DAIRY_TRADITION_SOURCE_MODES,
  GUILD_SURPLUS_USE_MODES,
  RURAL_TALLOW_CANDLES_MODES
} from "@/simulation/marketSettings";
import { useMarketSettings } from "./marketSettingsContext";
import { MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Staple prices, dairy tradition, guild spending and candles. */
export const StapleGuildAndCandleRows = () => {
  const { marketSettings } = useMarketSettings();
  return (
    <>
      <MarketSliderRow setting="stapleSeasonalRisePerMonth" />
      <MarketSliderRow setting="staplePriceCeiling" />
      <MarketSliderRow setting="staplePriceFloor" />
      <MarketSliderRow setting="stapleSurplusElasticity" />
      <MarketSliderRow setting="harvestVariability" />
      <MarketSelectRow setting="dairyTraditionSource" modes={DAIRY_TRADITION_SOURCE_MODES} />
      <MarketSliderRow setting="dairyTraditionHalfLifeYears" />
      <MarketSliderRow setting="animalProteinCapGramsPerDay" />
      <MarketSliderRow setting="cheeseStorageLossPerMonth" />
      <MarketSliderRow setting="cheesePriceElasticity" />
      <MarketSelectRow setting="guildSurplusUse" modes={GUILD_SURPLUS_USE_MODES} />
      <MarketSliderRow setting="guildSpendRate" />
      <MarketSliderRow setting="guildReserveMonths" />
      <MarketSelectRow setting="candleDemand" modes={CANDLE_DEMAND_MODES} />
      <MarketSelectRow
        setting="ruralTallowCandles"
        modes={RURAL_TALLOW_CANDLES_MODES}
        disabled={marketSettings.candleDemand !== "everyone"}
      />
      <MarketSliderRow setting="candleKgPerPerson" />
      <MarketSliderRow setting="waxCandleKgPerPerson" />
      <MarketSliderRow setting="ruralChandlersPerThousand" />
      <MarketSliderRow setting="wageSubsistenceMultiple" />
    </>
  );
};
