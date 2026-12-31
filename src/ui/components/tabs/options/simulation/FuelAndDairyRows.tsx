import {
  BEDDING_CASH_RESERVE_MODES,
  CELL_CHEESE_SALE_MODES,
  CHEESE_REFERENCE_PRICE_MODES,
  DAIRY_DEMAND_MODES,
  FUEL_CHOICE_MODES,
  PEAT_CUT_PLAN_MODES,
  RURAL_DAIRY_USE_MODES,
  STATE_RESERVE_FLOOR_MODES
} from "@/simulation/marketSettings";
import { MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Fuel, dairy, state reserves and rural stocks. */
export const FuelAndDairyRows = () => (
  <>
    <MarketSelectRow setting="fuelChoice" modes={FUEL_CHOICE_MODES} />
    <MarketSliderRow setting="fuelPriceElasticity" />
    <MarketSelectRow setting="peatCutPlan" modes={PEAT_CUT_PLAN_MODES} />
    <MarketSelectRow setting="cellCheeseSale" modes={CELL_CHEESE_SALE_MODES} />
    <MarketSelectRow setting="ruralDairyUse" modes={RURAL_DAIRY_USE_MODES} />
    <MarketSliderRow setting="cheeseMakingDaysPerMilkLot" />
    <MarketSliderRow setting="ruralCheeseEatShare" />
    <MarketSelectRow setting="dairyDemand" modes={DAIRY_DEMAND_MODES} />
    <MarketSelectRow setting="cheeseReferencePrice" modes={CHEESE_REFERENCE_PRICE_MODES} />
    <MarketSelectRow setting="beddingCashReserve" modes={BEDDING_CASH_RESERVE_MODES} />
    <MarketSelectRow setting="stateReserveFloor" modes={STATE_RESERVE_FLOOR_MODES} />
    <MarketSliderRow setting="stateReserveYears" />
    <MarketSliderRow setting="townGrainDietShare" />
    <MarketSliderRow setting="stapleCarryoverMonths" />
    <MarketSliderRow setting="farmGrainCarryoverMonths" />
    <MarketSliderRow setting="ruralGoodsStockMonths" />
  </>
);
