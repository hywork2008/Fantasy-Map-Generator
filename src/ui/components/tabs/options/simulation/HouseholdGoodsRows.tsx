import {
  FREE_GOODS_TOWN_PAYMENT_MODES,
  HOUSEHOLD_GOODS_PAYMENT_MODES,
  RURAL_TOWN_SPENDING_MODES
} from "@/simulation/marketSettings";
import { MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Household purchases, tools, arms and metal goods. */
export const HouseholdGoodsRows = () => (
  <>
    <MarketSelectRow setting="householdGoodsPayment" modes={HOUSEHOLD_GOODS_PAYMENT_MODES} />
    <MarketSliderRow setting="ruralGoodsCreditMonths" />
    <MarketSliderRow setting="townGoodsCreditMonths" />
    <MarketSliderRow setting="wineBuyerShare" />
    <MarketSliderRow setting="wineBuyerLiters" />
    <MarketSliderRow setting="ruralHoneyEatShare" />
    <MarketSelectRow setting="freeGoodsTownPayment" modes={FREE_GOODS_TOWN_PAYMENT_MODES} />
    <MarketSelectRow setting="ruralTownSpending" modes={RURAL_TOWN_SPENDING_MODES} />
    <MarketSliderRow setting="ruralPurseMonths" />
    <MarketSliderRow setting="urbanHouseholdReserveMonths" />
    <MarketSliderRow setting="coldElderDeathRate" />
    <MarketSliderRow setting="blanketRestoreMonths" />
    <MarketSliderRow setting="clothesLifetimeMonths" />
    <MarketSliderRow setting="clothesRestoreMonths" />
    <MarketSliderRow setting="heldTextileHarmShare" />
    <MarketSliderRow setting="blanketColdWeight" />
    <MarketSliderRow setting="clothesColdWeight" />
    <MarketSliderRow setting="bodyReserveLoss" />
    <MarketSliderRow setting="bodyReserveRecovery" />
    <MarketSliderRow setting="weaknessDeathMultiple" />
    <MarketSliderRow setting="hungerDeathRate" />
    <MarketSliderRow setting="hungerDeathStartMonths" />
    <MarketSliderRow setting="landPoorFamilyShare" />
    <MarketSliderRow setting="landPoorBoughtShare" />
    <MarketSliderRow setting="landPoorBearablePrice" />
    <MarketSliderRow setting="townPoorShare" />
    <MarketSliderRow setting="townPoorBoughtShare" />
    <MarketSliderRow setting="hungerFlightRate" />
    <MarketSliderRow setting="refugeeDeathRate" />
    <MarketSliderRow setting="refugeeMealShare" />
    <MarketSliderRow setting="refugeeAlmsKeepMonths" />
    <MarketSliderRow setting="refugeeSicknessRate" />
    <MarketSliderRow setting="hungerWorkLoss" />
    <MarketSliderRow setting="coldWorkLoss" />
    <MarketSliderRow setting="ruralSpendElasticityAbove" />
    <MarketSliderRow setting="ruralSpendElasticityBelow" />
    <MarketSliderRow setting="ruralTownNeedStapleKg" />
    <MarketSliderRow setting="ruralTownServices" />
    <MarketSliderRow setting="ruralTownPaymentShare" />
    <MarketSliderRow setting="ruralImputedRent" />
    <MarketSliderRow setting="farmToolKgPerHectare" />
    <MarketSliderRow setting="farmToolShortfallLabour" />
    <MarketSliderRow setting="ironToolsKnownDemandShare" />
    <MarketSliderRow setting="ironToolsDemonstratedDemandShare" />
    <MarketSliderRow setting="townToolsKgPerPerson" />
    <MarketSliderRow setting="townToolShortfallLabour" />
    <MarketSliderRow setting="townToolShortfallTechnique" />
    <MarketSliderRow setting="startToolsStockMonths" />
    <MarketSliderRow setting="startToolsTreasuryShare" />
    <MarketSliderRow setting="armsKgPerSoldier" />
    <MarketSliderRow setting="militiaArmsKgPerPerson" />
    <MarketSliderRow setting="armsLifetimeYears" />
    <MarketSliderRow setting="armsBuildUpYears" />
    <MarketSliderRow setting="harnessLifetimeYears" />
    <MarketSliderRow setting="townLeadKgPerPerson" />
    <MarketSliderRow setting="parishLeadKgPerPerson" />
    <MarketSliderRow setting="townMasonryKgPerPerson" />
    <MarketSliderRow setting="townPewterKgPerPerson" />
    <MarketSliderRow setting="bronzeCastingsKgPerPerson" />
  </>
);
