/**
 * The economy's monthly settlement, in order (docs/plan/economy/advance-time-economy-pipeline.md Phase 1).
 *
 * `production.settle` runs this list once per settlement. The month's food consumption, food production and grain
 * arbitrage run earlier, in the `economy.foodCalendar` tick system; Production.produce() is one step here and its
 * own order is PRODUCTION_CYCLE_STEPS (production-generator.ts). monthlySettlement.test.ts prints the two together
 * as the one order of a month.
 *
 * Fast-Forward replaces this list with applyFastForwardEconomySettlement() (simulation.ts).
 */
import { getSimulationCharacters, hasCharactersContext } from "../characters/charactersContext";
import { rn } from "../hostUtils";
import { settleCraftCredit } from "./generators/craftCredit";
import { settleMonthlyFoodConsumption } from "./generators/foodLedgerConsumption";
import { settleForestGlasshouses } from "./generators/forestGlasshouses";
import { settleMonthlyHeating } from "./generators/heating";
import {
  payOutMarketSurplus,
  spendRuralHouseholdsInTowns,
  spendUrbanHouseholdSurplus
} from "./generators/householdWealth";
import { InnStays } from "./generators/innStays";
import { Markets } from "./generators/markets-generator";
import { MerchantTradeCapital } from "./generators/merchantTradeCapital";
import { MetallurgWork } from "./generators/metallurgWork";
import { MineOperations } from "./generators/mineOperations";
import { Production } from "./generators/production-generator";
import { runSettlementSteps, type SettlementEntry, type SettlementRunContext } from "./generators/settlementSteps";
import { spoilSummerHides } from "./generators/slaughter";
import { SmelterOperations } from "./generators/smelterOperations";
import { refreshStateEconomySummaries } from "./generators/stateEconomySummary";
import { Taxes } from "./generators/taxes-generator";
import { payTownWorks } from "./generators/townWorks";

/**
 * calendarMonth: the settlement owed for a calendar month; the food calendar has already settled its food.
 * producerRefresh: a settlement asked for between months by a producer change (`production.settle` without a
 * payload); it settles food consumption itself and skips the steps that belong to a month only.
 */
export type MonthlySettlementKind = "calendarMonth" | "producerRefresh";

/** What the settlement needs from the extension entry (simulation.ts) without importing it. */
export interface MonthlySettlementHost {
  readonly synchronizePlayerCommerce: () => void;
  readonly requestMetallurgMaterials: () => void;
}

interface MonthlySettlementContext extends SettlementRunContext {
  readonly kind: MonthlySettlementKind;
  /** The livestock feed period of a calendar month (undefined for producerRefresh). */
  readonly feedPeriod: number | undefined;
  readonly host: MonthlySettlementHost;
}

const calendarMonth = (c: MonthlySettlementContext) => c.kind === "calendarMonth";

/** Pays a living merchant; false when there is none (the payer keeps the money). */
function creditMerchant(characterId: number, amount: number): boolean {
  const merchant = hasCharactersContext()
    ? getSimulationCharacters().find(c => c.i === characterId && !c.dead)
    : undefined;
  if (!merchant) return false;
  merchant.wealth = rn((merchant.wealth || 0) + amount, 2);
  return true;
}

export const MONTHLY_SETTLEMENT_STEPS: readonly SettlementEntry<MonthlySettlementContext>[] = [
  { id: "Production.produce", tick: "production:produce", run: c => Production.produce(c.feedPeriod) },
  { id: "settleMonthlyHeating", tick: "production:householdHeating", run: () => settleMonthlyHeating() },
  { id: "spoilSummerHides", tick: "production:summerHides", run: () => spoilSummerHides() },
  { id: "settleForestGlasshouses", tick: "production:forestGlasshouses", run: () => settleForestGlasshouses() },
  // Completed forge Goods are transferred from market stock to the queue before the next
  // planning pass refreshes maintenance and consumable demand.
  {
    id: "MetallurgWork.fulfillFromMarkets",
    tick: "production:metallurgFulfillment",
    run: () => MetallurgWork.fulfillFromMarkets()
  },
  { id: "MetallurgWork.settleMonthly", tick: "production:metallurgWork", run: () => MetallurgWork.settleMonthly() },
  {
    id: "requestMetallurgMaterials",
    tick: "production:metallurgProcurement",
    run: c => c.host.requestMetallurgMaterials()
  },
  {
    id: "MetallurgWork.refreshMaterialForecasts",
    tick: "production:metallurgForecast",
    run: () => MetallurgWork.refreshMaterialForecasts()
  },
  { id: "InnStays.settleMonthly", tick: "production:innStays", run: () => InnStays.settleMonthly() },
  // A calendar month's food was settled by economy.foodCalendar before this settlement was queued.
  {
    id: "settleMonthlyFoodConsumption",
    tick: "production:foodConsumption",
    when: c => !calendarMonth(c),
    run: () => settleMonthlyFoodConsumption()
  },
  { id: "spendUrbanHouseholdSurplus", tick: "production:householdSpending", run: () => spendUrbanHouseholdSurplus() },
  { id: "spendRuralHouseholdsInTowns", tick: "production:ruralSpending", run: () => spendRuralHouseholdsInTowns() },
  // Settle consigned craft goods sold during this cycle's demand steps before craft-credit
  // repayment and market surplus payout, sharing cash pro-rata with rural payables due now
  // so workshops recover working capital without starving farm repayments. The first settlement
  // of the month runs in the production cycle's start (PRODUCTION_CYCLE_STEPS).
  {
    id: "Markets.settleCraftConsignments",
    tick: "production:craftConsignmentsPostDemand",
    run: () => Markets.settleCraftConsignments({ shareCashWithRuralPayables: true })
  },
  { id: "settleCraftCredit", tick: "production:craftCredit", run: () => settleCraftCredit() },
  // Houses ask investors for what they lacked, and give idle capital back
  // (long-distance-merchant-reach-capital.md §5.2). Only on a month's settlement (its food was
  // settled by the food calendar), not on one a producer change asked for between months.
  {
    id: "MerchantTradeCapital.settleCapitalAccounts",
    tick: "production:tradeCapital",
    when: calendarMonth,
    run: () => MerchantTradeCapital.settleCapitalAccounts(creditMerchant)
  },
  { id: "payOutMarketSurplus", tick: "production:marketPayout", run: () => payOutMarketSurplus(creditMerchant) },
  { id: "payTownWorks", tick: "production:townWorks", run: () => payTownWorks() },
  { id: "Taxes.collectTaxes", tick: "production:taxes", run: () => Taxes.collectTaxes() },
  // Once a month, after the month's money has moved (docs/plan/market-founding-viability.md §3.2).
  {
    id: "Markets.dissolveUnviableMarkets",
    tick: "production:marketDissolution",
    when: calendarMonth,
    run: () => {
      if (Markets.dissolveUnviableMarkets().length && MineOperations.reanchorOperations()) SmelterOperations.generate();
    }
  },
  {
    id: "refreshStateEconomySummaries",
    tick: "production:stateSummaries",
    run: () => refreshStateEconomySummaries()
  },
  { id: "synchronizePlayerCommerce", tick: "production:playerCommerce", run: c => c.host.synchronizePlayerCommerce() }
];

/** Runs one monthly settlement (`production.settle` without the Fast-Forward payload). */
export function runMonthlySettlement(
  kind: MonthlySettlementKind,
  feedPeriod: number | undefined,
  host: MonthlySettlementHost
): void {
  runSettlementSteps(MONTHLY_SETTLEMENT_STEPS, {
    kind,
    feedPeriod: kind === "calendarMonth" ? feedPeriod : undefined,
    host
  });
}
