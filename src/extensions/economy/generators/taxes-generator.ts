import {
  getDeals,
  getSimulationContext,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg, State } from "@/extensions/hostTypes";
import { gauss, measureTickStep, rn, TIME } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getAcademyBonus } from "./academyKnowledge";
import { postBurgCash, postStateCash, setStateCash } from "./accounts";
import { settleAllBurgDiscontent } from "./burgDiscontent";
import { getBurgHinterlands } from "./burgHinterlands";
import { getAllRemittedTownIds, getAllUprisingTownIds, settleAllBurgUnrest } from "./burgUnrest";
import { updateDiplomaticReliability } from "./chanceryDiplomacy";
import { applyCharacterLivingCosts } from "./characterLivingCosts";
import { payGuildStipends, payMarketStipends, payProvinceLordStipends } from "./characterStipends";
import { applyCivilAdministrationUpkeep } from "./civilAdministration";
import { applyAllDomainFiscalPolicies, getStateDomainPollTaxMultiplier } from "./domainFiscalPolicy";
import { updateReligiousUnrest } from "./ecclesiasticaUnrest";
import { getEconomyStartProfile } from "./economyStartMode";
import { takeReliefRemission } from "./famineRelief";
import { applyFiscalEvents } from "./fiscalEvents";
import {
  drawStateRuralHouseholdWealth,
  drawStateUrbanHouseholdWealth,
  getStateRuralHouseholdWealth,
  getStateUrbanHouseholdWealth,
  payStateHouseholds,
  resetRuralHouseholdWealthCycleTracking,
  stateHasBurgs,
  stateOwnsRuralLand
} from "./householdWealth";
import { CYCLES_PER_YEAR } from "./marketFlowBudget";
import { Markets } from "./markets-generator";
import type { Deal } from "./marketTypes";
import { getStateMilitaryUpkeep } from "./militaryLogistics";
import { nominal } from "./moneyScale";
import { settleRosterCash } from "./personalCash";
import { applyFormRevenueMix, getWarSubsidyDemand } from "./revenueMix";
import { getTownRightAccount, getTownRightOwner } from "./rightsOwnership";
import { recordStateFiscalReport } from "./stateFiscalReport";
import { getStateMoneyStocks } from "./stateMoneySupply";
import { applyTradeSanctionToIncome, refreshTradeSanctions } from "./tradeSanctions";
import { allocateTreasury, payMilitaryUpkeep } from "./treasuryAllocation";
import { applyWarFootingPoliticalCost, syncWarFootingFromDiplomacy } from "./warFooting";

type TaxBases = { salesTax: number; pollTax: number };

/**
 * pollTax ×3-rescaled 2026-08-06 together with the personal-stipend ladder
 * (characterStipends.ts, treasuryAllocation.ts, characterLivingCosts.ts) — domesticIncome
 * (pollTax × population) is the input the ruler-household and central-office stipend formulas
 * take their proportional share of, so pollTax has to grow with the same factor or only the
 * floor/cap-bound extremes (very poor/very rich states) would see any personal-pay change,
 * leaving the broad middle unaffected. salesTax is deliberately left untouched — it taxes trade
 * *value* from the separately-calibrated Goods economy (deal.tax), not a flat per-head levy, and
 * rescaling it would desync state revenue from goods-unit-scale.md's pricing calibration.
 */
const DEFAULT_TAX_BY_FORM: Record<string, TaxBases> = {
  Monarchy: { salesTax: 0.15, pollTax: 0.6 },
  Theocracy: { salesTax: 0.25, pollTax: 0.3 },
  Union: { salesTax: 0.07, pollTax: 0.39 },
  Republic: { salesTax: 0.05, pollTax: 0.45 },
  Anarchy: { salesTax: 0, pollTax: 0 }
};
const DEFAULT_TAX: TaxBases = DEFAULT_TAX_BY_FORM.Monarchy;

/**
 * `State.importDuty` is seeded as this share of the state's own `salesTax`, not an independent
 * gauss-jittered rate — a deliberately small starting point (docs/plan/economy-coupling-audit.md
 * L10's own risk note) since a naive full-size duty would make cross-border `unitProfit` swing
 * negative easily and could suppress inter-state trade volume more than intended. Revisit this
 * constant, not the duty's economic wiring, if cross-state trade volume needs recalibrating.
 */
const IMPORT_DUTY_SALES_TAX_SHARE = 0.5;

/**
 * PR-17b (docs/plan/department-budget-spending-effects.md §3.1) — Stewardship's funding effect.
 * A fully-neglected Stewardship (departmentServiceLevel.stewardship sustained at 0) raises
 * effective administrative upkeep by up to this many share-points and shrinks the administration
 * tax-efficiency bonus by up to this fraction. Kept small relative to economyStartMode.ts's
 * stateAdministrativeUpkeepShare (already 0.88-0.95 in the realistic/subsistence profiles) so a
 * starved Stewardship erodes a state further without being able to push upkeep past
 * STEWARDSHIP_UPKEEP_SHARE_CEILING on its own. Deliberately lagged one cycle — this cycle's
 * allocateTreasury() call (later in collectTaxes()) updates departmentServiceLevel for *next*
 * cycle, so today's neglect cannot be undone by a same-cycle "spend more" reaction.
 */
const STEWARDSHIP_UPKEEP_PENALTY_MAX_SHARE_POINTS = 0.05;
const STEWARDSHIP_UPKEEP_SHARE_CEILING = 0.98;
const STEWARDSHIP_TAX_EFFICIENCY_PENALTY_MAX = 0.15;

// Gold from Shipbuilding's trade-voyage ships (fmg:shipbuilding-voyage-income), buffered
// here until the next collectTaxes()/foldBufferedStateIncome() fold-in — mirrors how `deals`
// represents "income since the last cycle" rather than a running total, so it composes cleanly
// with a treasury that now carries forward between cycles instead of resetting. See
// docs/plan/ships.md ("航海訓練・偽装通商・諜報（暫定案）").
/**
 * A State keeps about this many years of its domestic income as a reserve; above it, a share of
 * the excess is spent each cycle as public payroll in its towns (docs/plan/initial-wealth-calibration.md
 * §5.2). Without this the treasury only grew and the households it taxed only shrank. Used by the
 * legacy `perHead` reserve floor; `incomeOnly` takes the years from Simulation settings.
 */
const STATE_RESERVE_YEARS = 2;
const STATE_SURPLUS_SPEND_SHARE = 0.25;
/**
 * A State's reserve never exceeds this share of the money held inside it. The population-based
 * floor rose with every new head while the money stock shrank, so the treasury came to hold three
 * quarters of all coin and spent none of it (docs/plan/money-supply-mint.md §4.4).
 */
export const STATE_RESERVE_MONEY_SHARE_CAP = 0.3;

/**
 * Records this cycle's income and returns the State's yearly income: the mean of its last twelve
 * cycles (fewer on a new map) times twelve (docs/plan/state-reserve-annual-income.md).
 */
export function recordReserveIncome(state: { reserveIncomeMonths?: number[] }, cycleIncome: number): number {
  const months = state.reserveIncomeMonths ?? [];
  months.push(rn(Math.max(0, cycleIncome), 2));
  if (months.length > CYCLES_PER_YEAR) months.splice(0, months.length - CYCLES_PER_YEAR);
  state.reserveIncomeMonths = months;
  return (months.reduce((sum, value) => sum + value, 0) / months.length) * CYCLES_PER_YEAR;
}

const _voyageIncomeByState = new Map<number, number>();
// Procurement spends between fold-ins must be buffered here and folded into the next
// carry-forward update, since they happen outside collectTaxes()/foldBufferedStateIncome().
const _strategicProcurementExpenseByState = new Map<number, number>();

export function registerVoyageIncome(stateId: number, amount: number): void {
  _voyageIncomeByState.set(stateId, (_voyageIncomeByState.get(stateId) ?? 0) + amount);
}

export function clearVoyageIncome(): void {
  _voyageIncomeByState.clear();
}

export function registerStrategicProcurementExpense(stateId: number, amount: number): void {
  if (!stateId || !(amount > 0)) return;
  _strategicProcurementExpenseByState.set(stateId, (_strategicProcurementExpenseByState.get(stateId) ?? 0) + amount);
}

export function clearStrategicProcurementExpenses(): void {
  _strategicProcurementExpenseByState.clear();
}

export class TaxesModule {
  private get worldContext() {
    return getWorldContext();
  }

  /**
   * Seeds salesTax, pollTax, importDuty, and a start-mode public reserve for any non-neutral
   * State that does not have rates yet. Idempotent — never overwrites an already-set or
   * user-edited rate / treasury. importDuty is gated independently of salesTax/pollTax/treasury
   * so a map saved before docs/plan/economy-coupling-audit.md L10 existed — which already has
   * salesTax set, so the block above never re-enters — still gets importDuty backfilled from its
   * own (possibly user-edited) salesTax on the next call, the same load-time backfill pattern
   * `index.tsx`'s `registerMapReinitHook` already uses for this method as a whole.
   *
   * `seedMissingTreasuries` (the economy's initialization, economyInitialization.ts) also gives the start reserve to
   * a State that keeps its rates but whose treasury was cleared. The load-time backfill leaves it off: a State made
   * in play without a treasury must not receive money from nowhere.
   */
  defineTaxRates({ seedMissingTreasuries = false }: { seedMissingTreasuries?: boolean } = {}): void {
    const seedTreasury = (state: State) => {
      const population = (state.rural || 0) + (state.urban || 0);
      const profile = getEconomyStartProfile(this.worldContext.options);
      setStateCash(state, rn(population * profile.stateTreasuryPerPopulation, 2), "state.seed");
    };
    for (const state of this.worldContext.pack.states) {
      if (!state.i) continue;

      if (state.salesTax === undefined) {
        const { salesTax, pollTax } = DEFAULT_TAX_BY_FORM[state.form || ""] || DEFAULT_TAX;
        state.salesTax = rn(gauss(salesTax, salesTax * 0.15, salesTax * 0.5, salesTax * 1.5, 4), 2);
        state.pollTax = rn(gauss(pollTax, pollTax * 0.15, pollTax * 0.5, pollTax * 1.5, 4), 2);
        seedTreasury(state);
      } else if (seedMissingTreasuries && state.treasury === undefined && !state.removed) seedTreasury(state);

      if (state.importDuty === undefined) {
        state.importDuty = rn(state.salesTax * IMPORT_DUTY_SALES_TAX_SHARE, 2);
      }
    }
  }

  /**
   * Folds this generation cycle's deals plus poll tax into every non-neutral state's treasury,
   * which is now a carry-forward stock rather than a from-scratch recalculation (docs/temp/profits.md
   * decision #1). The economy deals slice is cleared at the start of each Production.produce() cycle
   * (production-generator.ts), so the deals loop below only ever sees the current cycle's deals —
   * this method is NOT idempotent and must only be called once per production cycle (every existing
   * call site pairs it 1:1 with a preceding Production.produce()/produceIncrementally()). Callers
   * that need to expose buffered voyage-income/procurement-expense adjustments outside of a
   * production cycle must call foldBufferedStateIncome() instead, not this method.
   */
  collectTaxes(): void {
    TIME && console.time("collectTaxes");
    const { states, burgs } = this.worldContext.pack;
    const deals = getDeals();
    const openingTreasuryByState = new Map<number, number>();
    const salesTaxByState = new Map<number, number>();
    const importDutyByState = new Map<number, number>();
    // Towns in uprising withhold their taxes from the State, and towns whose petition the ruler
    // answered with a remission pay no poll tax (docs/plan/famine-relief-and-discontent.md §4.8).
    const uprisingTowns = getAllUprisingTownIds();
    const remittedTowns = getAllRemittedTownIds();
    const pollExempt = new Map<number, "uprising" | "remitted">();
    for (const burgId of remittedTowns) pollExempt.set(burgId, "remitted");
    for (const burgId of uprisingTowns) pollExempt.set(burgId, "uprising");
    const exemptOwner = pollExempt.size ? getBurgHinterlands() : undefined;
    const withheldSalesTaxByState = new Map<number, number>();
    // L2 Phase 2/3: a fresh rural poll-tax bookkeeping baseline for this cycle's state loop below
    // — see householdWealth.ts's doc comment for why a border-straddling Market's catchment needs
    // this reset every cycle.
    resetRuralHouseholdWealthCycleTracking();
    for (const state of states) {
      if (state?.i) openingTreasuryByState.set(state.i, state.treasury || 0);
    }

    // PR-15: reset trade-sanction counters and refresh multipliers from prior-cycle FX default.
    for (const state of states) {
      if (!state?.i) continue;
      state.lastTradeSanctionBlocked = 0;
      refreshTradeSanctions(state);
    }

    for (const deal of deals) {
      // A town workshop's sale to its own market (the only burg-to-market deals) pays the market
      // toll, which goes to the owner of the town's market right when that is not the ruler
      // (docs/plan/lords-domain.md §4.4).
      const tollAccount =
        deal.tax && deal.sellerType === "burg" && deal.buyerType === "market" ? marketTollAccount(deal.seller) : null;
      if (tollAccount) {
        tollAccount.change(deal.tax);
        continue;
      }
      const sellerStateId = deal.tax ? this.getSellerStateId(deal, burgs) : undefined;
      const sellerState = sellerStateId ? states[sellerStateId] : undefined;
      const rebel =
        deal.tax && deal.sellerType === "burg" && uprisingTowns.has(deal.seller) ? burgs[deal.seller] : null;
      if (rebel && sellerStateId) {
        // The town's sales came to it net of the tax; in uprising the tax stays in its treasury.
        postBurgCash(rebel, deal.tax, "uprising.withheldSalesTax");
        withheldSalesTaxByState.set(sellerStateId, rn((withheldSalesTaxByState.get(sellerStateId) ?? 0) + deal.tax, 2));
      } else if (deal.tax && sellerStateId && sellerState) {
        // PR-15: foreign-debt sanctions haircut deal-tax receipts.
        const keptTax = applyTradeSanctionToIncome(sellerState, deal.tax);
        postStateCash(sellerState, keptTax, "tax.dealTax");
        salesTaxByState.set(sellerStateId, rn((salesTaxByState.get(sellerStateId) ?? 0) + keptTax, 2));
      }

      // Import duty (docs/plan/economy-coupling-audit.md L10) is collected by the *buyer's*
      // state, independently of deal.tax above (the seller's own sales tax) — a cross-border
      // deal pays both, into two different treasuries. Domestic deals never carry importTax
      // (Markets.getImportDuty() returns 0 when exporter/importer share a state), so this is a
      // no-op for the overwhelming majority of deals.
      const buyerStateId = deal.importTax ? this.getBuyerStateId(deal, burgs) : undefined;
      const buyerState = buyerStateId ? states[buyerStateId] : undefined;
      if (deal.importTax && buyerStateId && buyerState) {
        const keptDuty = applyTradeSanctionToIncome(buyerState, deal.importTax);
        postStateCash(buyerState, keptDuty, "tax.dealDuty");
        importDutyByState.set(buyerStateId, rn((importDutyByState.get(buyerStateId) ?? 0) + keptDuty, 2));
      }
    }

    const moneyStocks = getStateMoneyStocks();
    for (const state of states) {
      if (!state.i) continue;
      const voyageIncome = _voyageIncomeByState.get(state.i) ?? 0;
      const procurementExpense = _strategicProcurementExpenseByState.get(state.i) ?? 0;
      const militaryUpkeep = getStateMilitaryUpkeep(state);
      // PR-17b: last cycle's Stewardship service level (this cycle's allocateTreasury() call,
      // below, updates it for next cycle — see the constants' doc comment for the lag rationale).
      const stewardshipServiceLevel = state.departmentServiceLevel?.stewardship ?? 1;
      const stewardshipShortfall = Math.max(0, 1 - stewardshipServiceLevel);
      // Better-staffed notaries/judges/clerks at the capital collect the household levy more
      // completely (less unrecorded evasion) — docs/plan/knowledge-guild-system.md §9 Phase 3.
      // A neglected Stewardship erodes this same efficiency (PR-17b).
      const administrationBonus =
        getAcademyBonus(state.capital ?? 0, "administration") *
        (1 - stewardshipShortfall * STEWARDSHIP_TAX_EFFICIENCY_PENALTY_MAX);
      // PR-12: domain levy intensity across province seats scales poll-tax collection.
      const domainPollMult = getStateDomainPollTaxMultiplier(state);
      state.domainPollTaxMultiplier = domainPollMult;
      const pollTaxRatePerHead = (state.pollTax || 0) * administrationBonus * domainPollMult;
      // L2 Phase 2/3 (docs/plan/economy-coupling-audit.md): poll tax is a transfer out of the
      // population's own pooled wallet (BurgMarketLedger.householdWealth / FoodLedger.
      // ruralHouseholdWealth), not pure creation — urban and rural population draw from separate
      // wallet pools (householdWealth.ts), so each is capped independently. A State with no Burg
      // (urban leg) or no owned rural land (rural leg) at all has no such wallet to draw from — it
      // keeps the pre-Phase-2 creation model for that leg rather than losing the revenue outright.
      // Frontier tax holiday & settlement subsidies:
      // Cells incorporated within 1-10 years are 100% tax-exempt and receive an annual subsidy.
      // Cells incorporated within 11-15 years receive 50% tax relief.
      // After 16 years, full standard taxation applies.
      const sim = getSimulationContext();
      const currentYear = getSimulationYear();
      const frontier = sim?.frontier;
      const cells = this.worldContext.pack.cells;

      let taxableRuralPopulation = 0;
      let frontierSettlementSubsidyTotal = 0;
      // A town in uprising or with a remission, and its hinterland (§4.8), pay no poll tax, the
      // lord's levy riding on it.
      const exempt = { uprising: { rural: 0, urban: 0, towns: 0 }, remitted: { rural: 0, urban: 0, towns: 0 } };
      const exemptOf = (cellId: number) => (exemptOwner ? pollExempt.get(exemptOwner[cellId]) : undefined);

      if (cells?.state && frontier?.incorporatedYearByCell && currentYear !== undefined) {
        for (let cellId = 0; cellId < cells.i.length; cellId++) {
          if (cells.state[cellId] !== state.i) continue;
          const pop = cells.pop[cellId] ?? 0;
          if (pop <= 0) continue;

          let taxable = pop;
          const incYear = frontier.incorporatedYearByCell[cellId];
          if (incYear !== undefined) {
            const elapsed = currentYear - incYear;
            if (elapsed <= 10) {
              // 1-10 years: 100% exempt + 1.5 gold annual settlement subsidy per cell
              frontierSettlementSubsidyTotal += nominal(1.5);
              continue;
            } else if (elapsed <= 15) {
              // 11-15 years: 50% tax relief
              taxable = pop * 0.5;
            }
          }
          const kind = exemptOf(cellId);
          if (kind) exempt[kind].rural += taxable;
          else taxableRuralPopulation += taxable;
        }
      } else {
        if (exemptOwner && cells?.state) {
          for (let cellId = 0; cellId < exemptOwner.length; cellId++) {
            const kind = cells.state[cellId] === state.i ? exemptOf(cellId) : undefined;
            if (kind) exempt[kind].rural += Math.max(0, cells.pop[cellId] ?? 0);
          }
        }
        const ruralShare = Math.min(
          1,
          (state.rural || 0) / Math.max(1e-9, exempt.uprising.rural + exempt.remitted.rural)
        );
        exempt.uprising.rural *= ruralShare;
        exempt.remitted.rural *= ruralShare;
        taxableRuralPopulation = Math.max(0, (state.rural || 0) - exempt.uprising.rural - exempt.remitted.rural);
      }
      const exemptBurgs = new Set<number>();
      for (const [burgId, kind] of pollExempt) {
        const burg = burgs[burgId];
        if (burg?.state !== state.i) continue;
        exemptBurgs.add(burgId);
        exempt[kind].towns++;
        exempt[kind].urban += Math.max(0, burg.population ?? 0);
      }
      const urbanShare = Math.min(
        1,
        (state.urban || 0) / Math.max(1e-9, exempt.uprising.urban + exempt.remitted.urban)
      );
      exempt.uprising.urban *= urbanShare;
      exempt.remitted.urban *= urbanShare;

      // Famine remission forgoes this year's poll tax up to its credit, town and country alike
      // (docs/plan/famine-relief-and-discontent.md §4.3); nothing moves, the households keep it.
      const grossUrbanPollTax =
        pollTaxRatePerHead * Math.max(0, (state.urban || 0) - exempt.uprising.urban - exempt.remitted.urban);
      const grossRuralPollTax = pollTaxRatePerHead * taxableRuralPopulation;
      const grossPollTax = grossUrbanPollTax + grossRuralPollTax;
      const remitted = takeReliefRemission(state, grossPollTax);
      const pollTaxKept = grossPollTax > 0 ? 1 - remitted / grossPollTax : 1;
      const urbanPollTaxDemand = grossUrbanPollTax * pollTaxKept;
      const ruralPollTaxDemand = grossRuralPollTax * pollTaxKept;
      const urbanPollTaxRevenue = stateHasBurgs(state.i)
        ? drawStateUrbanHouseholdWealth(state.i, urbanPollTaxDemand, exemptBurgs)
        : urbanPollTaxDemand;
      const ruralPollTaxRevenue = stateOwnsRuralLand(state.i)
        ? drawStateRuralHouseholdWealth(state.i, ruralPollTaxDemand)
        : ruralPollTaxDemand;
      const pollTaxRevenue = rn(urbanPollTaxRevenue + ruralPollTaxRevenue, 2);
      const withheldSalesTax = withheldSalesTaxByState.get(state.i) ?? 0;
      if (exempt.uprising.towns > 0 || exempt.remitted.towns > 0 || withheldSalesTax > 0) {
        state.uprisingWithheld = {
          pollTax: rn(pollTaxRatePerHead * (exempt.uprising.urban + exempt.uprising.rural), 2),
          salesTax: withheldSalesTax,
          towns: exempt.uprising.towns,
          remittedPollTax: rn(pollTaxRatePerHead * (exempt.remitted.urban + exempt.remitted.rural), 2),
          remittedTowns: exempt.remitted.towns
        };
      } else delete state.uprisingWithheld;
      // PR-15: voyage income is trade-exposed; poll tax stays domestic.
      const voyageKept = applyTradeSanctionToIncome(state, voyageIncome);
      const rawDomesticIncome = pollTaxRevenue + voyageKept;
      // Credit L2 first so multi-ledger household purse (L2→L1) can draw this cycle's revenue.
      postStateCash(state, rawDomesticIncome, "tax.domesticIncome");
      if (frontierSettlementSubsidyTotal > 0) {
        setStateCash(
          state,
          rn(Math.max(0, (state.treasury || 0) - frontierSettlementSubsidyTotal), 2),
          "tax.frontierSubsidy"
        );
      }
      // Courts, scribes, tax farmers, messengers, and routine local administration consume
      // ordinary peace-time income before it becomes discretionary Treasury growth. This is
      // deliberately a real cash sink, not a cosmetic cap; a State that cannot cover it has
      // less cash for its departments and military in the same cycle. PR-17b: a neglected
      // Stewardship raises this share (clamped below STEWARDSHIP_UPKEEP_SHARE_CEILING) — a
      // starved civil service collects revenue less cleanly and administration itself gets
      // costlier, not cheaper.
      const profile = getEconomyStartProfile(this.worldContext.options);
      const administrativeUpkeepShare = Math.min(
        STEWARDSHIP_UPKEEP_SHARE_CEILING,
        profile.stateAdministrativeUpkeepShare + stewardshipShortfall * STEWARDSHIP_UPKEEP_PENALTY_MAX_SHARE_POINTS
      );
      const administrativeUpkeepTotal = rn(rawDomesticIncome * administrativeUpkeepShare, 2);
      // civilAdministration.ts (docs/plan/civil-administration-burg-state-split.md): splits the
      // total into 5 named components and re-attributes the locally-flavored ones to the state's
      // own burgs (cash-limited there), instead of the old single opaque state.treasury deduction.
      // Does not change administrativeUpkeepShare or budgetIncome below — the department-sizing
      // math stays keyed to the original flat-percentage model; the state simply keeps more real
      // cash whenever its burgs absorb part of the cost, which shows up as treasury growth rather
      // than a bigger nominal department budget.
      const civilAdministration = measureTickStep("taxes:civilAdministration", () =>
        applyCivilAdministrationUpkeep(state, administrativeUpkeepTotal, burgs)
      );
      // PR-6 form revenue mix: wartime Monarchy subsidy, Theocracy tithe, Anarchy plunder share.
      // The wartime subsidy is the tax on movables: a year's tenth of the towns' household cash and
      // fifteenth of the countryside's, one twelfth a month (docs/plan/workshop-toll-war-subsidy.md §2.2).
      const levyWarSubsidy = () => {
        const demand = getWarSubsidyDemand(
          state,
          stateHasBurgs(state.i) ? getStateUrbanHouseholdWealth(state.i) : 0,
          stateOwnsRuralLand(state.i) ? getStateRuralHouseholdWealth(state.i) : 0
        );
        return (
          drawStateUrbanHouseholdWealth(state.i, demand.urban) + drawStateRuralHouseholdWealth(state.i, demand.rural)
        );
      };
      const mix = measureTickStep("taxes:formRevenueMix", () =>
        applyFormRevenueMix(state, rawDomesticIncome, levyWarSubsidy)
      );
      // PR-7: council failure / tax farm / public debt — may scale income and move L2 cash.
      const events = measureTickStep("taxes:fiscalEvents", () => applyFiscalEvents(state, mix.adjustedDomesticIncome));
      // The court, the officers and the departments are paid from all the crown's revenue: the
      // poll tax and, with `stateBudgetIncome` allRevenue, the sales tax and import duty already in
      // the treasury (docs/plan/state-budget-income.md).
      const tradeRevenue =
        getMarketSettings().stateBudgetIncome === "allRevenue"
          ? (salesTaxByState.get(state.i) ?? 0) + (importDutyByState.get(state.i) ?? 0)
          : 0;
      const budgetIncome = rn(
        (mix.adjustedDomesticIncome + tradeRevenue) * (1 - administrativeUpkeepShare) * events.incomeScale,
        2
      );
      // PR-7: AI war footing sync from diplomacy (unless player-locked), then court cost.
      syncWarFootingFromDiplomacy(state);
      // Field commanders cash-settle inside allocateTreasury (L3a.marshalcy → L2, PR-5).
      // War footing reweights department shares (PR-6) when state.warFooting is set.
      const allocation = measureTickStep("taxes:allocateTreasury", () => allocateTreasury(state, budgetIncome));
      // PR-17g: Chancery's freshly-updated service level feeds diplomatic reliability this cycle.
      updateDiplomaticReliability(state);
      // PR-17h: Ecclesiastica's freshly-updated service level feeds religious unrest this cycle.
      updateReligiousUnrest(state);
      applyWarFootingPoliticalCost(state);
      // Troop upkeep: L3a.marshalcy first, then L2 remainder (multi-ledger PR-5). Need is
      // recomputed here so it matches the same military snapshot collectTaxes already used.
      const militarySpend = measureTickStep("taxes:militaryUpkeep", () => payMilitaryUpkeep(state, militaryUpkeep));
      // Strategic procurement stays an L2-only expense for now (not a marshalcy institutional line).
      let paidProcurement = 0;
      if (procurementExpense > 0) {
        paidProcurement = Math.min(procurementExpense, state.treasury || 0);
        setStateCash(state, rn(Math.max(0, (state.treasury || 0) - procurementExpense), 2), "tax.procurement");
      }

      // Province lords are paid from their own seated Burg's treasury, not state.treasury
      // (docs/plan/state-treasury-department-budget.md §7 item 7) — no deduction here.
      measureTickStep("taxes:provinceLordStipends", () => payProvinceLordStipends(state));

      // Above its reserve a State spends: public works, court and garrison payroll in its towns.
      const cycleIncome =
        rawDomesticIncome + (salesTaxByState.get(state.i) ?? 0) + (importDutyByState.get(state.i) ?? 0);
      const annualIncome = recordReserveIncome(state, cycleIncome);
      const stateMoney = moneyStocks.get(state.i)?.money;
      const reserveSettings = getMarketSettings();
      const reserveTarget = Math.min(
        reserveSettings.stateReserveFloor === "incomeOnly"
          ? annualIncome * reserveSettings.stateReserveYears
          : Math.max(
              annualIncome * STATE_RESERVE_YEARS,
              ((state.urban || 0) + (state.rural || 0)) * profile.stateTreasuryPerPopulation
            ),
        stateMoney === undefined ? Infinity : stateMoney * STATE_RESERVE_MONEY_SHARE_CAP
      );
      const surplus = Math.max(0, (state.treasury || 0) - reserveTarget);
      let publicSpending = 0;
      if (surplus > 0) {
        const spend = rn(surplus * STATE_SURPLUS_SPEND_SHARE, 2);
        measureTickStep("taxes:publicSpending", () => {
          if (payStateHouseholds(state.i, spend) > 0) {
            postStateCash(state, -spend, "tax.spend");
            publicSpending = spend;
          }
        });
      }

      const openingTreasury = openingTreasuryByState.get(state.i) ?? 0;
      const income = {
        salesTax: salesTaxByState.get(state.i) ?? 0,
        // L10: this state's own duty on goods it imported from another state's markets this cycle.
        importDuty: importDutyByState.get(state.i) ?? 0,
        pollTax: pollTaxRevenue,
        voyageIncome: voyageKept,
        wartimeSubsidy: mix.wartimeSubsidy,
        publicDebtIssued: events.debtIssued,
        foreignDebtIssued: events.foreignDebtIssued,
        // PR-17a: overflow remitted L3a → L2 when a non-marshalcy department balance hit its cap.
        departmentBalanceRemit: allocation.departmentBalanceRemit
      };
      const expenses = {
        // civilAdministration.ts: administrativeUpkeep's former single total, split into 5 named
        // components (docs/plan/civil-administration-burg-state-split.md). Only the
        // state.treasury-side amounts appear here — courts/scribesNotaries/taxFarmers/
        // routineLocalAdministration are already net of whatever the state's own burgs absorbed.
        courts: civilAdministration.courts,
        scribesNotaries: civilAdministration.scribesNotaries,
        taxFarmers: civilAdministration.taxFarmers,
        messengers: civilAdministration.messengers,
        routineLocalAdministration: civilAdministration.routineLocalAdministration,
        councilClawback: mix.adjustedDomesticIncome * (1 - events.incomeScale),
        taxFarmLeak: events.taxFarmLeak,
        publicDebtInterest: events.debtInterestPaid,
        publicDebtRepaid: events.debtRepaid,
        foreignDebtInterest: events.foreignDebtInterest,
        householdTransfer: allocation.householdPurseCredit,
        // PR-17e: departmentTransfer's single combined total split into a per-department
        // breakdown (docs/plan/department-budget-spending-effects.md §5) — sums to what
        // departmentBalancesCredit reported before this PR.
        marshalcyTransfer: allocation.departmentActualCredit.marshalcy,
        chanceryTransfer: allocation.departmentActualCredit.chancery,
        stewardshipTransfer: allocation.departmentActualCredit.stewardship,
        spymasteryTransfer: allocation.departmentActualCredit.spymastery,
        ecclesiasticaTransfer: allocation.departmentActualCredit.ecclesiastica,
        publicWorksTransfer: allocation.departmentActualCredit.publicWorks,
        militaryUpkeep: militarySpend.fromTreasury,
        strategicProcurement: paidProcurement,
        publicSpending,
        titheTransfer: mix.titheToEcclesiastica,
        plunderTransfer: mix.plunderToRuler
      };
      const incomeTotal = Object.values(income).reduce((sum, value) => sum + value, 0);
      const expenseTotal = Object.values(expenses).reduce((sum, value) => sum + value, 0);
      const closingTreasury = state.treasury || 0;
      const unclassified = rn(closingTreasury - openingTreasury - incomeTotal + expenseTotal, 2);
      recordStateFiscalReport({
        stateId: state.i,
        openingTreasury,
        closingTreasury,
        income: { ...income, unclassifiedIncome: Math.max(unclassified, 0) },
        expenses: { ...expenses, unclassified: unclassified < 0 ? -unclassified : 0 }
      });
    }
    // PR-7 domain policies (extract / fortify) after all province lord stipends this cycle.
    measureTickStep("taxes:domainFiscalPolicies", () => applyAllDomainFiscalPolicies());
    // L9: burg discontent from food / tax / war, after levy costs and ecclesiastica service
    // levels for this cycle are already on the records.
    measureTickStep("taxes:burgDiscontent", () => settleAllBurgDiscontent());
    // §4.8: petitions and uprisings from the discontent just settled; the stages withhold next cycle's taxes.
    measureTickStep("taxes:burgUnrest", () => settleAllBurgUnrest());
    _voyageIncomeByState.clear();
    _strategicProcurementExpenseByState.clear();

    // Guild/Market roles are paid from their own domain-guild/market treasuries, not
    // state.treasury — global passes, not part of the per-state loop above.
    measureTickStep("taxes:guildStipends", () => payGuildStipends());
    measureTickStep("taxes:marketStipends", () => payMarketStipends());

    settleRosterCash();

    // After all personal stipends: consume lifestyle (+ soft wealth upkeep) from Character.wealth
    // so purses do not grow unbounded. Order matters — pay first, then spend.
    measureTickStep("taxes:characterLivingCosts", () => applyCharacterLivingCosts());

    TIME && console.timeEnd("collectTaxes");
  }

  /**
   * Folds only the buffered Shipbuilding voyage-income / strategic-procurement adjustments into
   * state treasuries. Unlike collectTaxes(), this must NOT re-sum the current cycle's deal taxes
   * or re-apply poll tax / military upkeep — those are only valid once per production cycle
   * (collectTaxes() is always called immediately after Production.produce(), which is the only
   * place `deals` gets cleared). Safe to call any number of times between production cycles —
   * e.g. once per ship hull per tick from the Shipbuilding voyage-income event — since the
   * underlying buffers are drained on read, same as collectTaxes()'s own handling of them.
   */
  foldBufferedStateIncome(): void {
    const { states } = this.worldContext.pack;

    for (const state of states) {
      if (!state.i) continue;
      const voyageIncome = _voyageIncomeByState.get(state.i) ?? 0;
      const procurementExpense = _strategicProcurementExpenseByState.get(state.i) ?? 0;
      if (!voyageIncome && !procurementExpense) continue;
      setStateCash(state, rn(Math.max(0, (state.treasury || 0) + voyageIncome - procurementExpense), 2), "tax.voyage");
    }

    _voyageIncomeByState.clear();
    _strategicProcurementExpenseByState.clear();
  }

  private getSellerStateId(deal: Deal, burgs: Burg[]): number | undefined {
    if (deal.sellerType === "burg") return burgs[deal.seller]?.state;

    const market = Markets.get(deal.seller);
    if (!market) return undefined;
    return burgs[market.centerBurgId]?.state;
  }

  /** Mirrors getSellerStateId for the buyer side — deal.importTax's collection target (L10). */
  private getBuyerStateId(deal: Deal, burgs: Burg[]): number | undefined {
    if (deal.buyerType === "burg") return burgs[deal.buyer]?.state;

    const market = Markets.get(deal.buyer);
    if (!market) return undefined;
    return burgs[market.centerBurgId]?.state;
  }
}

export const Taxes = new TaxesModule();

/** The market right's account for a town's toll, or null when the ruler holds it (the state path). */
function marketTollAccount(burgId: number) {
  if (getMarketSettings().marketTollOwner !== "marketOwner") return null;
  const owner = getTownRightOwner("market", burgId);
  if (!owner || owner.kind === "state") return null;
  return getTownRightAccount("market", burgId);
}
