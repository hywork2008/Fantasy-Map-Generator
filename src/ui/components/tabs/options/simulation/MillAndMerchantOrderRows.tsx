import {
  FOREST_TAR_KILN_MODES,
  HAND_QUERN_SUPPRESSION_MODES,
  HARVEST_TITHE_MODES,
  HARVEST_TITHE_PAYMENT_MODES,
  MERCHANT_PRODUCTION_ORDER_MODES,
  MINE_ROYALTY_OWNER_MODES
} from "@/simulation/marketSettings";
import { useMarketSettings } from "./marketSettingsContext";
import { MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Mills, lords and tithes, trade distances and merchant orders. */
export const MillAndMerchantOrderRows = () => {
  const { marketSettings } = useMarketSettings();
  return (
    <>
      <MarketSliderRow setting="millMultureShare" />
      <MarketSliderRow setting="millSacksPerMonth" />
      <MarketSliderRow setting="millPlanSacksPerMonth" />
      <MarketSliderRow setting="villageBrookMinFlux" />
      <MarketSliderRow setting="millReplanTolerance" />
      <MarketSliderRow setting="flourStockDemandMonths" />
      <MarketSliderRow setting="townBreadDietShare" />
      <MarketSliderRow setting="handQuernKgPerHour" />
      <MarketSelectRow setting="handQuernSuppression" modes={HAND_QUERN_SUPPRESSION_MODES} />
      <MarketSliderRow setting="homeQuernShare" />
      <MarketSliderRow setting="handQuernSuppressedShare" />
      <MarketSliderRow setting="millMinTownPeople" />
      <MarketSliderRow setting="windmillMinMeanUtilization" />
      <MarketSliderRow setting="lordPurseMonthlySpend" />
      <MarketSliderRow setting="lordArtShare" />
      <MarketSliderRow setting="churchArtPiecesPerMillion" />
      <MarketSliderRow setting="jewelryResaleShare" />
      <MarketSliderRow setting="tapestryResaleShare" />
      <MarketSliderRow setting="pictureResaleShare" />
      <MarketSliderRow setting="earlyPictureResaleShare" />
      <MarketSliderRow setting="collectionSaleMonths" />
      <MarketSliderRow setting="courtPainterPay" />
      <MarketSliderRow setting="deadPainterResaleFactor" />
      <MarketSliderRow setting="lordsRentIncomeShare" />
      <MarketSliderRow setting="landTaxHarvestShare" />
      <MarketSelectRow setting="harvestTithe" modes={HARVEST_TITHE_MODES} />
      <MarketSelectRow
        setting="harvestTithePayment"
        modes={HARVEST_TITHE_PAYMENT_MODES}
        disabled={marketSettings.harvestTithe !== "on"}
      />
      <MarketSliderRow setting="localHouseMaxTradeDays" />
      <MarketSliderRow setting="regionalHouseMaxTradeDays" />
      <MarketSliderRow setting="majorHouseMaxTradeDays" />
      <MarketSliderRow setting="woolClothMaxTradeDays" />
      <MarketSliderRow setting="metalMaxTradeDays" />
      <MarketSliderRow setting="charcoalMaxTradeDays" />
      <MarketSelectRow setting="merchantProductionOrders" modes={MERCHANT_PRODUCTION_ORDER_MODES} />
      <MarketSelectRow setting="forestTarKilns" modes={FOREST_TAR_KILN_MODES} />
      <MarketSliderRow setting="tarKilnBarrelsPerHousehold" />
      <MarketSliderRow setting="tarKilnReserveMonths" />
      <MarketSliderRow setting="ruralPotteryKgPerPerson" />
      <MarketSliderRow setting="villageKilnTownShare" />
      <MarketSelectRow setting="mineRoyaltyOwner" modes={MINE_ROYALTY_OWNER_MODES} />
      <MarketSliderRow setting="merchantOrderShare" />
      <MarketSliderRow setting="merchantOrderLaborShare" />
      <MarketSliderRow setting="merchantOrderMinMargin" />
      <MarketSliderRow setting="warSubsidyUrbanShare" />
      <MarketSliderRow setting="warSubsidyRuralShare" />
      <MarketSliderRow setting="townWorkshopProfitShare" />
    </>
  );
};
