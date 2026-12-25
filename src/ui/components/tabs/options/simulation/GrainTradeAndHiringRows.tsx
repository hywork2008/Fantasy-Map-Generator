import {
  CRAFT_SALE_PAYMENT_MODES,
  GRAIN_ARBITRAGE_MODES,
  GRAIN_CHURCH_ALMS_MODES,
  GRAIN_DEARTH_EMBARGO_MODES,
  GRAIN_DEBT_REPAYMENT_MODES,
  GRAIN_MERCHANT_CREDIT_BASES,
  GRAIN_PRICE_DEMAND_MODES,
  GRAIN_PURCHASE_CAP_MODES,
  GRAIN_REPAYMENT_MODES,
  GRAIN_TOWN_RELIEF_MODES,
  GRAIN_TRADE_FINANCE_MODES,
  GRAIN_VILLAGE_LIMIT_MODES,
  HAY_PAYMENT_MODES,
  HAY_TRADE_MODES,
  HIRING_BASIS_MODES,
  MINE_HIRING_BASIS_MODES
} from "@/simulation/marketSettings";
import { isMineHaulageFreightEnabled, setMineHaulageFreightEnabled } from "@/simulation/mineHaulageSettings";
import { MarketSelectRow, MarketSliderRow, StoredCheckboxRow } from "./settingRows";

/** Trade in hay and grain, freight, and hiring at mines and smelters. */
export const GrainTradeAndHiringRows = () => (
  <>
    <MarketSelectRow setting="hayTrade" modes={HAY_TRADE_MODES} />
    <MarketSelectRow setting="hayPayment" modes={HAY_PAYMENT_MODES} />
    <MarketSelectRow setting="craftSalePayment" modes={CRAFT_SALE_PAYMENT_MODES} />
    <MarketSelectRow setting="grainRepayment" modes={GRAIN_REPAYMENT_MODES} />
    <MarketSelectRow setting="grainPurchaseCap" modes={GRAIN_PURCHASE_CAP_MODES} />
    <MarketSelectRow setting="grainArbitrage" modes={GRAIN_ARBITRAGE_MODES} />
    <MarketSelectRow setting="grainDearthEmbargo" modes={GRAIN_DEARTH_EMBARGO_MODES} />
    <MarketSelectRow setting="grainVillageLimit" modes={GRAIN_VILLAGE_LIMIT_MODES} />
    <MarketSelectRow setting="grainTradeFinance" modes={GRAIN_TRADE_FINANCE_MODES} />
    <MarketSelectRow setting="grainPriceDemand" modes={GRAIN_PRICE_DEMAND_MODES} />
    <MarketSliderRow setting="grainUnpaidDemandMonths" />
    <MarketSliderRow setting="grainMerchantUnpaidLimit" />
    <MarketSelectRow setting="grainDebtRepayment" modes={GRAIN_DEBT_REPAYMENT_MODES} />
    <MarketSelectRow setting="grainChurchAlms" modes={GRAIN_CHURCH_ALMS_MODES} />
    <MarketSliderRow setting="churchAlmsShare" />
    <MarketSelectRow setting="grainTownRelief" modes={GRAIN_TOWN_RELIEF_MODES} />
    <MarketSliderRow setting="grainReliefPriceMultiple" />
    <MarketSelectRow setting="grainMerchantCreditBasis" modes={GRAIN_MERCHANT_CREDIT_BASES} />
    <MarketSliderRow setting="grainMerchantCreditMonths" />
    <MarketSliderRow setting="grainTransitLossPerYear" />
    <MarketSliderRow setting="landFreightPercentPerKm" />
    <MarketSliderRow setting="seaFreightFactor" />
    <MarketSliderRow setting="riverFreightFactor" />
    <StoredCheckboxRow
      id="mineHaulageFreight"
      read={isMineHaulageFreightEnabled}
      write={setMineHaulageFreightEnabled}
    />
    <MarketSliderRow setting="extractionHiringPriceMonths" />
    <MarketSliderRow setting="extractionCrewReviewMonths" />
    <MarketSelectRow setting="smelterHiringBasis" modes={HIRING_BASIS_MODES} />
    <MarketSliderRow setting="smelterHiringStockMonths" />
    <MarketSliderRow setting="smelterHiringFloorStockMonths" />
    <MarketSelectRow setting="mineHiringBasis" modes={MINE_HIRING_BASIS_MODES} />
    <MarketSliderRow setting="mineHiringStockMonths" />
    <MarketSliderRow setting="mineHiringFloorStockMonths" />
  </>
);
