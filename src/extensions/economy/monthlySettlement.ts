/**
 * The economy's monthly settlement, in order (docs/plan/economy/advance-time-economy-pipeline.md Phase 1).
 *
 * `production.settle` runs this list once per calendar month owed. The `economy.foodCalendar` tick system only counts
 * the months crossed; the food calendar (FOOD_CALENDAR) is the list's first group (Phase 6). Production.produce() is
 * one step here and its own order is PRODUCTION_CYCLE_STEPS (production/productionCycle.ts). monthlySettlement.test.ts
 * prints the two together as the one order of a month.
 *
 * Fast-Forward runs the food calendar for each month for real and replaces the rest of the list with
 * applyFastForwardEconomySettlement() (simulation.ts).
 *
 * A new monthly step goes here, not into a tick system (docs/simulation/advance-time.md §6.1).
 */

import { getSimulationCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import { runWithSimulationRandom } from "@/extensions/hostCore";
import { getAppServices, getWorldContext, withSettlementMonth } from "./context/economyApi";
import { postCharacterCash } from "./generators/accounts";
import { reanchorBurgWorks } from "./generators/burgWorksMarkets";
import { ConstructionOperations } from "./generators/constructionEmployment";
import { settleCraftCredit } from "./generators/craftCredit";
import { recordQuarterlyNonFoodDemand } from "./generators/faunaPopulation";
import { settleMonthlyFoodConsumption } from "./generators/foodLedgerConsumption";
import { FoodProduction } from "./generators/foodProduction";
import { settleForestGlasshouses } from "./generators/forestGlasshouses";
import { settleForestTarKilns } from "./generators/forestTarKilns";
import { GuildTreasury } from "./generators/guildTreasury";
import { settleMonthlyHeating } from "./generators/heating";
import {
  payOutMarketSurplus,
  spendRuralHouseholdsInTowns,
  spendUrbanHouseholdSurplus
} from "./generators/householdWealth";
import { InnStays } from "./generators/innStays";
import { scheduleLivestockFeedPeriods } from "./generators/livestockFeedSchedule";
import { livestockFeedPeriod } from "./generators/livestockFeedState";
import { Markets } from "./generators/markets-generator";
import { MerchantTradeCapital } from "./generators/merchantTradeCapital";
import { MetallurgWork } from "./generators/metallurgWork";
import { MineOperations } from "./generators/mineOperations";
import { settleNavyWageArrears } from "./generators/navyTrade";
import { Production } from "./generators/production-generator";
import {
  runSettlementSteps,
  type SettlementEntry,
  type SettlementGroup,
  type SettlementRunContext
} from "./generators/settlementSteps";
import { recordStapleBillPaid, spoilSummerHides } from "./generators/slaughter";
import { SmelterOperations } from "./generators/smelterOperations";
import { refreshStateEconomySummaries } from "./generators/stateEconomySummary";
import { Taxes } from "./generators/taxes-generator";
import { payTownWorks } from "./generators/townWorks";
import { UrbanLaborIntake } from "./generators/urbanLaborIntake";

/**
 * The payload of `production.settle`: which settlement to run.
 * calendarMonth: the settlement owed for the calendar month `month` (1-12), which has just ended.
 * fastForward: the food calendar of `monthsElapsed` months from `firstMonth` on, then
 * applyFastForwardEconomySettlement() for all of them in place of the other monthly steps
 * (docs/plan/advance-time-fast-forward.md §4.3(b)).
 * There is no settlement between months: a producer change waits for the next calendar month
 * (docs/plan/economy/advance-time-economy-pipeline.md Phase 2).
 */
export type SettlementRequest =
  | { readonly kind: "calendarMonth"; readonly month: number }
  | { readonly kind: "fastForward"; readonly firstMonth: number; readonly monthsElapsed: number };

export type CalendarMonthRequest = Extract<SettlementRequest, { kind: "calendarMonth" }>;
export type FastForwardRequest = Extract<SettlementRequest, { kind: "fastForward" }>;

const isCalendarMonth = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= 12;

const hasOnlyKeys = (value: object, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key));

/** The request a `production.settle` payload names, or null when the payload is not one. */
export function parseSettlementRequest(value: unknown): SettlementRequest | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const request = value as Record<string, unknown>;
  switch (request.kind) {
    case "calendarMonth": {
      if (!hasOnlyKeys(request, ["kind", "month"]) || !isCalendarMonth(request.month)) return null;
      return { kind: "calendarMonth", month: request.month };
    }
    case "fastForward": {
      const { firstMonth, monthsElapsed } = request;
      if (!hasOnlyKeys(request, ["kind", "firstMonth", "monthsElapsed"]) || !isCalendarMonth(firstMonth)) return null;
      return Number.isSafeInteger(monthsElapsed) && Number(monthsElapsed) > 0
        ? { kind: "fastForward", firstMonth, monthsElapsed: Number(monthsElapsed) }
        : null;
    }
    default:
      return null;
  }
}

/** What the settlement needs from the extension entry (simulation.ts) without importing it. */
export interface MonthlySettlementHost {
  readonly synchronizePlayerCommerce: () => void;
  readonly requestMetallurgMaterials: () => void;
  readonly compactLivestockLots: () => void;
}

interface MonthlySettlementContext extends SettlementRunContext {
  /** The calendar month being settled (1-12). */
  readonly month: number;
  readonly host: MonthlySettlementHost;
}

/** Pays a living merchant; false when there is none (the payer keeps the money). */
function creditMerchant(characterId: number, amount: number): boolean {
  const merchant = hasCharactersContext()
    ? getSimulationCharacters().find(c => c.i === characterId && !c.dead)
    : undefined;
  if (!merchant) return false;
  postCharacterCash(merchant, amount, "settlement.merchant");
  return true;
}

const isQuarterEnd = (c: MonthlySettlementContext) => c.month % 3 === 0;

/**
 * The month's food, before its production. Its random draws keep the `economy.foodCalendar` stream, so they do not
 * shift the production settlement's. Months of one multi-month step (only the legacy `simulation.advance`) share
 * the clock and so repeat that stream.
 */
const FOOD_CALENDAR: SettlementGroup<MonthlySettlementContext> = {
  id: "foodCalendar",
  around: run => runWithSimulationRandom("economy.foodCalendar", run),
  steps: [
    // Households finish the month before its harvest arrives, rather than overfilling storage first.
    {
      id: "settleMonthlyFoodConsumption",
      moves: ["granary", "goods", "market", "burg", "urbanHousehold", "ruralHousehold", "lordPurse"],
      tick: "food:consumption",
      run: c => settleMonthlyFoodConsumption(c.month)
    },
    { id: "recordStapleBillPaid", run: () => recordStapleBillPaid() },
    {
      id: "FoodProduction.generateMonthlyLedger",
      moves: ["granary", "goods", "market", "ruralHousehold", "lordPurse"],
      tick: "food:production",
      run: c => FoodProduction.generateMonthlyLedger(c.month, livestockFeedPeriod())
    },
    // Merchants carry grain on the price gap after the month's harvest and shortfall imports
    // (docs/plan/grain-price-integration.md §9.3).
    {
      id: "Markets.settleGrainArbitrage",
      moves: ["granary", "goods", "market"],
      tick: "food:grainArbitrage",
      run: () => Markets.settleGrainArbitrage()
    },
    // A quarterly import update may raise capacity above a construction ceiling: re-clamp after the harvest.
    {
      id: "ConstructionOperations.constrainEffectiveCapacity",
      when: isQuarterEnd,
      run: () => ConstructionOperations.constrainEffectiveCapacity()
    },
    {
      id: "UrbanLaborIntake.raidBanditFood",
      moves: ["granary", "goods"],
      when: isQuarterEnd,
      run: () => UrbanLaborIntake.raidBanditFood(getWorldContext(), getAppServices().rng)
    },
    { id: "recordQuarterlyNonFoodDemand", when: isQuarterEnd, run: () => recordQuarterlyNonFoodDemand() },
    // Merge old market lots and retire consumed shipments (save size).
    { id: "compactLivestockLots", tick: "livestock:compactLots", run: c => c.host.compactLivestockLots() },
    // Only the livestock sales' running number moves on here (livestockDispatchPeriod()).
    { id: "scheduleLivestockFeedPeriods", run: () => scheduleLivestockFeedPeriods(1) }
  ]
};

export const MONTHLY_SETTLEMENT_STEPS: readonly SettlementEntry<MonthlySettlementContext>[] = [
  FOOD_CALENDAR,
  { id: "Production.produce", tick: "production:produce", run: () => Production.produce() },
  {
    id: "settleMonthlyHeating",
    moves: ["goods", "market", "urbanHousehold", "ruralHousehold"],
    tick: "production:householdHeating",
    run: () => settleMonthlyHeating()
  },
  { id: "spoilSummerHides", moves: ["goods"], tick: "production:summerHides", run: () => spoilSummerHides() },
  {
    id: "settleForestGlasshouses",
    moves: ["goods", "market", "ruralHousehold"],
    tick: "production:forestGlasshouses",
    run: () => settleForestGlasshouses()
  },
  {
    id: "settleForestTarKilns",
    moves: ["goods", "market", "ruralHousehold"],
    tick: "production:forestTarKilns",
    run: () => settleForestTarKilns()
  },
  // Completed forge Goods are transferred from market stock to the queue before the next
  // planning pass refreshes maintenance and consumable demand.
  {
    id: "MetallurgWork.fulfillFromMarkets",
    // The orders' owners (States, towns' households) buy the finished Goods from the markets.
    moves: ["goods", "market", "state", "urbanHousehold"],
    tick: "production:metallurgFulfillment",
    run: () => MetallurgWork.fulfillFromMarkets()
  },
  { id: "MetallurgWork.settleMonthly", tick: "production:metallurgWork", run: () => MetallurgWork.settleMonthly() },
  {
    id: "requestMetallurgMaterials",
    // A State buying from a market's stock pays that market (strategicProcurement.ts procureExactUnits), and the
    // carriers of what it sends for (carrier-freight-payment.md): their town households take the freight.
    moves: ["goods", "state", "burg", "market", "urbanHousehold"],
    tick: "production:metallurgProcurement",
    run: c => c.host.requestMetallurgMaterials()
  },
  {
    id: "MetallurgWork.refreshMaterialForecasts",
    tick: "production:metallurgForecast",
    run: () => MetallurgWork.refreshMaterialForecasts()
  },
  { id: "InnStays.settleMonthly", tick: "production:innStays", run: () => InnStays.settleMonthly() },
  {
    id: "spendUrbanHouseholdSurplus",
    moves: ["urbanHousehold", "burg"],
    tick: "production:householdSpending",
    run: () => spendUrbanHouseholdSurplus()
  },
  {
    id: "spendRuralHouseholdsInTowns",
    moves: ["ruralHousehold", "urbanHousehold", "burg"],
    tick: "production:ruralSpending",
    run: () => spendRuralHouseholdsInTowns()
  },
  // With `townSurplusSweep` monthly, towns' treasuries above their comfortable level go to their
  // markets and States here, after the month's household spending has come in, so the market can
  // pay the consignments below within the month (docs/plan/town-purse-intra-month.md §6).
  {
    id: "GuildTreasury.settleMonthly",
    moves: ["burg", "market", "state"],
    tick: "production:townSurplusSweep",
    run: () => GuildTreasury.settleMonthly()
  },
  // Settle consigned craft goods sold during this cycle's demand steps before craft-credit
  // repayment and market surplus payout, sharing cash pro-rata with rural payables due now
  // so workshops recover working capital without starving farm repayments. The first settlement
  // of the month runs in the production cycle's start (PRODUCTION_CYCLE_STEPS).
  {
    id: "Markets.settleCraftConsignments",
    moves: ["market", "burg"],
    tick: "production:craftConsignmentsPostDemand",
    run: () => Markets.settleCraftConsignments({ shareCashWithRuralPayables: true })
  },
  {
    id: "settleCraftCredit",
    moves: ["market", "burg", "urbanHousehold"],
    tick: "production:craftCredit",
    run: () => settleCraftCredit()
  },
  // Houses ask investors for what they lacked, and give idle capital back
  // (long-distance-merchant-reach-capital.md §5.2).
  {
    id: "MerchantTradeCapital.settleCapitalAccounts",
    moves: ["tradeCapital", "market", "character"],
    tick: "production:tradeCapital",
    run: () => MerchantTradeCapital.settleCapitalAccounts(creditMerchant)
  },
  {
    id: "payOutMarketSurplus",
    moves: ["market", "tradeCapital", "urbanHousehold", "ruralHousehold", "character", "lordPurse"],
    tick: "production:marketPayout",
    run: () => payOutMarketSurplus(creditMerchant)
  },
  { id: "payTownWorks", moves: ["burg", "urbanHousehold"], tick: "production:townWorks", run: () => payTownWorks() },
  {
    id: "Taxes.collectTaxes",
    moves: [
      "state",
      "statePurse",
      "department",
      "burg",
      "lordPurse",
      "character",
      "guild",
      "market",
      "tradeCapital",
      "urbanHousehold",
      "ruralHousehold",
      "goods"
    ],
    tick: "production:taxes",
    run: () => Taxes.collectTaxes()
  },
  // The treasury holds the month's revenue now (docs/plan/economy/navy-wage-rounding.md).
  {
    id: "settleNavyWageArrears",
    moves: ["state", "urbanHousehold"],
    tick: "production:navyWageArrears",
    run: () => settleNavyWageArrears()
  },
  // Once a month, after the month's money has moved (docs/plan/market-founding-viability.md §3.2).
  {
    id: "Markets.dissolveUnviableMarkets",
    // lordPurse: the dissolved market's parish purses follow it (readdressMarketHoldings).
    moves: ["market", "tradeCapital", "tradeEscrow", "ruralHousehold", "goods", "granary", "lordPurse"],
    tick: "production:marketDissolution",
    run: () => {
      if (!Markets.dissolveUnviableMarkets().length) return;
      reanchorBurgWorks();
      if (MineOperations.reanchorOperations()) SmelterOperations.generate();
    }
  },
  {
    id: "refreshStateEconomySummaries",
    tick: "production:stateSummaries",
    run: () => refreshStateEconomySummaries()
  },
  { id: "synchronizePlayerCommerce", tick: "production:playerCommerce", run: c => c.host.synchronizePlayerCommerce() }
];

/** Runs one calendar month's settlement (`production.settle` with a calendarMonth request). */
export function runMonthlySettlement(request: CalendarMonthRequest, host: MonthlySettlementHost): void {
  withSettlementMonth(request.month, () =>
    runSettlementSteps(MONTHLY_SETTLEMENT_STEPS, { month: request.month, host })
  );
}

/** Fast-Forward: the food calendar of every month owed, for real. */
export function runFoodCalendarMonths(request: FastForwardRequest, host: MonthlySettlementHost): void {
  for (let i = 0; i < request.monthsElapsed; i++) {
    const month = ((request.firstMonth - 1 + i) % 12) + 1;
    withSettlementMonth(month, () => runSettlementSteps([FOOD_CALENDAR], { month, host }));
  }
}
