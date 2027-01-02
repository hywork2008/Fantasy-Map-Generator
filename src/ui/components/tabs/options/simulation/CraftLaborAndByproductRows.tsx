import {
  BYPRODUCT_PRICING_MODES,
  HOUSEHOLD_GOOD_VALUE_MODES,
  RAW_GOOD_DEMAND_MODES,
  WAX_SURPLUS_MODES
} from "@/simulation/marketSettings";
import { MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Labour per craft product or service, and prices and uses of byproducts. */
export const CraftLaborAndByproductRows = () => (
  <>
    <MarketSliderRow setting="summerHideLoss" />
    <MarketSliderRow setting="bootsLaborDaysPerPair" />
    <MarketSliderRow setting="tailorLaborDaysPerWardrobe" />
    <MarketSliderRow setting="spinningLaborDaysPerKg" />
    <MarketSliderRow setting="smithIronLaborDaysPerKg" />
    <MarketSliderRow setting="landedCostFloorMargin" />
    <MarketSliderRow setting="breadSellingLaborDaysPer100Kg" />
    <MarketSliderRow setting="aleSellingLaborDaysPer1000L" />
    <MarketSliderRow setting="barrelSellingLaborDaysPerBarrel" />
    <MarketSliderRow setting="clothesMendingLaborDaysPerWardrobe" />
    <MarketSliderRow setting="shoeMendingLaborDaysPerPair" />
    <MarketSliderRow setting="shoeShopLaborDaysPerPair" />
    <MarketSliderRow setting="laundryOutsourcedShare" />
    <MarketSliderRow setting="laundryLaborDaysPerPiece" />
    <MarketSliderRow setting="barberLaborDaysPerVisit" />
    <MarketSliderRow setting="waterCarriedLitersPerPersonDay" />
    <MarketSliderRow setting="waterCarryingLaborDaysPer1000L" />
    <MarketSliderRow setting="portageLaborDaysPerTonne" />
    <MarketSelectRow setting="byproductPricing" modes={BYPRODUCT_PRICING_MODES} />
    <MarketSelectRow setting="rawGoodDemand" modes={RAW_GOOD_DEMAND_MODES} />
    <MarketSelectRow setting="beeswaxPricing" modes={BYPRODUCT_PRICING_MODES} />
    <MarketSelectRow setting="waxSurplus" modes={WAX_SURPLUS_MODES} />
    <MarketSliderRow setting="waxKeepMonths" />
    <MarketSliderRow setting="waxTitheRate" />
    <MarketSliderRow setting="ruralShoemakersPerThousand" />
    <MarketSelectRow setting="householdGoodValues" modes={HOUSEHOLD_GOOD_VALUE_MODES} />
    <MarketSliderRow setting="curryingTallowKgPerHide" />
    <MarketSliderRow setting="tallowLiveWeightShare" />
    <MarketSliderRow setting="sheepSalveTallowKg" />
    <MarketSliderRow setting="cartGreaseTallowKg" />
    <MarketSliderRow setting="oxCartGreaseTallowKg" />
    <MarketSliderRow setting="farmHarnessLeatherPerHead" />
  </>
);
