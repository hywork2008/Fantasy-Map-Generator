import { BYPRODUCT_EXPORT_MODES, MARKET_TOLL_OWNER_MODES, WOOL_EXPORT_MODES } from "@/simulation/marketSettings";
import { MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Tallow, soap and leather use, byproduct and wool exports, and trade tolls. */
export const ByproductTradeRows = () => (
  <>
    <MarketSliderRow setting="shipbuildingTallowPerTar" />
    <MarketSliderRow setting="fullingSoapBarrelsPerLot" />
    <MarketSliderRow setting="bellowsLeatherPerLot" />
    <MarketSliderRow setting="byproductPriceStockMonths" />
    <MarketSliderRow setting="tallowPriceAdjustmentRate" />
    <MarketSelectRow setting="byproductExport" modes={BYPRODUCT_EXPORT_MODES} />
    <MarketSliderRow setting="byproductExportReserveMonths" />
    <MarketSliderRow setting="byproductExportShare" />
    <MarketSliderRow setting="byproductReturnMonths" />
    <MarketSliderRow setting="byproductKeepMonths" />
    <MarketSliderRow setting="byproductExcessSpoil" />
    <MarketSelectRow setting="beeswaxExport" modes={BYPRODUCT_EXPORT_MODES} />
    <MarketSelectRow setting="woolExport" modes={WOOL_EXPORT_MODES} />
    <MarketSliderRow setting="woolExportPriceShare" />
    <MarketSliderRow setting="woolExportDomesticMonths" />
    <MarketSliderRow setting="homeWoolKeepMonths" />
    <MarketSliderRow setting="domesticTradeToll" />
    <MarketSliderRow setting="tradeBuyerCreditMonths" />
    <MarketSliderRow setting="craftSaleToll" />
    <MarketSelectRow setting="marketTollOwner" modes={MARKET_TOLL_OWNER_MODES} />
  </>
);
