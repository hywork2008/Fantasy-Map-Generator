import { getCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import { getWorldContext } from "@/extensions/economy/economyContext";
import { peekCreditPoolBalance } from "@/extensions/economy/generators/creditPool";
import { sumForeignDebtPrincipal } from "@/extensions/economy/generators/foreignDebt";
import { getPrimaryMoneylenderLabel } from "@/extensions/economy/generators/moneylenders";
import { getPublicWorksSettlements } from "@/extensions/economy/generators/publicWorks";
import {
  getTreasuryAllocationSnapshots,
  sumDepartmentBalances
} from "@/extensions/economy/generators/treasuryAllocation";
import { setTreasuryOverviewState, type TreasuryOverviewRow } from "@/extensions/economy/store/treasuryOverviewState";
import type { State } from "@/extensions/hostTypes";
import { openDialog } from "@/extensions/hostUi";
import { rn } from "@/extensions/hostUtils";
import { getRulerId } from "@/extensions/nobility/nobilityContext";

/**
 * Debug/transparency view over every State's last treasury department allocation
 * (docs/plan/state-treasury-department-budget.md §3/§4/§7) plus multi-ledger PR-1 stocks
 * (docs/plan/multi-ledger-fiscal-architecture.md): public treasury vs ruler personal wealth.
 * Reads the snapshot allocateTreasury() already computed during the last collectTaxes() cycle —
 * it does not recompute allocation live (side effects: stipends, militaryDiscontent).
 */
export function open(): void {
  openDialog("treasuryOverview");
  refreshTreasuryOverview();
}

function resolveRulerPersonalWealth(state: State): number {
  if (!state.i || !hasCharactersContext()) return 0;
  const rulerId = getRulerId(state);
  if (rulerId === undefined) return 0;
  const ruler = getCharacters().find(character => character.i === rulerId && !character.dead);
  return rn(ruler?.wealth || 0, 2);
}

export function refreshTreasuryOverview(): void {
  const world = getWorldContext();
  const states = world.pack.states ?? [];

  const publicWorksByState = new Map(getPublicWorksSettlements().map(settlement => [settlement.stateId, settlement]));

  const rows: TreasuryOverviewRow[] = [];
  for (const snapshot of getTreasuryAllocationSnapshots()) {
    const state = states[snapshot.stateId];
    if (!state?.i || state.removed) continue;

    const nominalDepartments = rn(
      snapshot.marshalcy +
        snapshot.chancery +
        snapshot.stewardship +
        snapshot.spymastery +
        snapshot.ecclesiastica +
        snapshot.publicWorks,
      2
    );
    const publicWorks = publicWorksByState.get(state.i);

    rows.push({
      id: state.i,
      stateName: state.name || `State ${state.i}`,
      form: state.form || "—",
      domesticIncome: rn(snapshot.domesticIncome, 2),
      publicTreasury: rn(state.treasury || 0, 2),
      householdPurse: rn(state.householdPurse || 0, 2),
      rulerPersonal: resolveRulerPersonalWealth(state),
      nominalDepartments,
      departmentBalancesStock: sumDepartmentBalances(state.departmentBalances),
      household: snapshot.household,
      officeStipendsPaid: snapshot.officeStipendsPaid,
      marshalcy: snapshot.marshalcy,
      militaryFundingRatio: snapshot.militaryFundingRatio,
      militaryDiscontent: rn(state.militaryDiscontent || 0, 2),
      warFooting: Boolean(state.warFooting),
      militaryMobilizationBoost: rn(state.militaryMobilizationBoost || 0, 3),
      publicDebt: rn(state.publicDebt || 0, 2),
      creditPoolBalance: peekCreditPoolBalance(state),
      primaryMoneylenderName: getPrimaryMoneylenderLabel(state),
      debtInterestRate: rn(state.debtInterestRate || 0, 4),
      debtInDefault: Boolean(state.debtInDefault),
      debtCoupRisk: Boolean(state.debtCoupRisk),
      councilSupport: rn(state.councilSupport ?? 0, 1),
      councilLastDebtVoteYes: state.councilLastDebtVoteYes !== undefined ? rn(state.councilLastDebtVoteYes, 3) : 0,
      lastTaxFarmLeak: rn(state.lastTaxFarmLeak || 0, 2),
      domainPollTaxMultiplier: rn(state.domainPollTaxMultiplier ?? 1, 3),
      foreignDebt: sumForeignDebtPrincipal(state),
      foreignDebtInDefault: Boolean(state.foreignDebtInDefault),
      coupLegitimacy: rn(state.coupLegitimacy ?? 0, 1),
      civilUnrest: Boolean(state.civilUnrest),
      creditRating: state.creditRating || "—",
      tradeSanctionMult: rn(state.tradeSanctionMult ?? 1, 3),
      legitimacyWarActive: Boolean(state.legitimacyWarActive),
      councilSessionNumber: state.councilSessionNumber || 0,
      chancery: snapshot.chancery,
      stewardship: snapshot.stewardship,
      spymastery: snapshot.spymastery,
      ecclesiastica: snapshot.ecclesiastica,
      publicWorks: snapshot.publicWorks,
      publicWorksBalance: rn(state.departmentBalances?.publicWorks ?? 0, 2),
      publicWorksSpent: rn(publicWorks?.spent ?? 0, 2),
      roadsPaved: publicWorks?.roadsPaved ?? 0,
      chanceryServiceLevel: rn(state.departmentServiceLevel?.chancery ?? 1, 3),
      stewardshipServiceLevel: rn(state.departmentServiceLevel?.stewardship ?? 1, 3),
      spymasteryServiceLevel: rn(state.departmentServiceLevel?.spymastery ?? 1, 3),
      ecclesiasticaServiceLevel: rn(state.departmentServiceLevel?.ecclesiastica ?? 1, 3),
      publicWorksServiceLevel: rn(state.departmentServiceLevel?.publicWorks ?? 1, 3),
      chanceryBudgetMultiplier: rn(state.departmentBudgetMultiplier?.chancery ?? 1, 2),
      stewardshipBudgetMultiplier: rn(state.departmentBudgetMultiplier?.stewardship ?? 1, 2),
      spymasteryBudgetMultiplier: rn(state.departmentBudgetMultiplier?.spymastery ?? 1, 2),
      ecclesiasticaBudgetMultiplier: rn(state.departmentBudgetMultiplier?.ecclesiastica ?? 1, 2),
      publicWorksBudgetMultiplier: rn(state.departmentBudgetMultiplier?.publicWorks ?? 1, 2),
      departmentBalanceRemit: rn(snapshot.departmentBalanceRemit, 2),
      diplomaticReliability: rn(state.diplomaticReliability ?? 100, 1),
      religiousUnrest: rn(state.religiousUnrest || 0, 1),
      droughtStage: state.droughtStage || "calm",
      droughtSeverity: rn(state.droughtSeverity || 0, 3),
      lastDisasterRelief: rn(state.lastDisasterRelief || 0, 2)
    });
  }

  rows.sort((a, b) => b.publicTreasury - a.publicTreasury || b.marshalcy - a.marshalcy);
  setTreasuryOverviewState({ rows });
}
