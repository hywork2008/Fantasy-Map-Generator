import type { State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { resultError, type SimulationMessage } from "@/simulation/viewPort";
import { postStateCash, setStateCash } from "./accounts";
import { isCouncilLineApproved } from "./councilBudget";
import { getCreditPoolBalance, lendFromCreditPool, payCreditorsWithSyndicate } from "./creditPool";
import { canIssueDebtWhileNotInDefault } from "./debtDefault";
import { PUBLIC_DEBT_CAP, WAR_DEBT_ISSUE_AMOUNT } from "./fiscalEvents";
import { splitCreditorPayout } from "./moneylenders";
import { nominal } from "./moneyScale";

/**
 * Multi-ledger PR-8/PR-9 — ruler-facing public debt issue / repay hooks.
 * Issues draw from the anonymous credit pool; repayments return cash to the pool.
 */

export const PUBLIC_DEBT_PLAYER_ISSUE_AMOUNT = WAR_DEBT_ISSUE_AMOUNT;
export const PUBLIC_DEBT_PLAYER_REPAY_AMOUNT = 15;

export interface PublicDebtActionResult {
  ok: boolean;
  amount: number;
  error?: string;
  text?: SimulationMessage;
  publicDebt?: number;
  treasury?: number;
  creditPool?: number;
}

/**
 * Issue public debt into L2 funded by the credit pool (moneylenders), if council allows.
 * Available to Republic/Monarchy/Union (polities that historically floated credit).
 */
export function issuePublicDebt(
  state: State,
  amount = nominal(PUBLIC_DEBT_PLAYER_ISSUE_AMOUNT)
): PublicDebtActionResult {
  if (!state.i)
    return { ok: false, amount: 0, ...resultError("messages.economyActions.invalidState", "Invalid state") };
  const form = state.form || "Monarchy";
  if (form === "Anarchy" || form === "Theocracy") {
    return {
      ok: false,
      amount: 0,
      ...resultError(
        "messages.economyActions.formForbidsPublicDebt",
        `${form} does not float ordinary public debt from this HUD`,
        { form: { section: "stateGroups", name: form } }
      )
    };
  }
  if (!isCouncilLineApproved(state, "debtIssue")) {
    return {
      ok: false,
      amount: 0,
      ...resultError(
        "messages.economyActions.assemblyNotApprovedDebtIssue",
        "Assembly has not approved the debt-issue budget line"
      )
    };
  }
  if (!canIssueDebtWhileNotInDefault(state)) {
    return {
      ok: false,
      amount: 0,
      ...resultError(
        "messages.economyActions.inDefaultCreditorsRefuse",
        "In default — creditors refuse new loans until interest is current"
      )
    };
  }
  const room = rn(nominal(PUBLIC_DEBT_CAP) - (state.publicDebt || 0), 2);
  if (!(room > 0))
    return {
      ok: false,
      amount: 0,
      ...resultError("messages.economyActions.publicDebtAtCap", "Public debt is at the cap")
    };

  const want = rn(Math.min(amount, room, nominal(PUBLIC_DEBT_PLAYER_ISSUE_AMOUNT)), 2);
  if (!(want > 0))
    return { ok: false, amount: 0, ...resultError("messages.economyActions.nothingToIssue", "Nothing to issue") };

  const poolAvail = getCreditPoolBalance(state);
  if (!(poolAvail > 0)) {
    return {
      ok: false,
      amount: 0,
      ...resultError("messages.economyActions.creditPoolEmpty", "Credit pool is empty — moneylenders will not lend")
    };
  }

  const { lent } = lendFromCreditPool(state, want);
  if (!(lent > 0)) {
    return {
      ok: false,
      amount: 0,
      ...resultError("messages.economyActions.creditPoolCannotFund", "Credit pool could not fund this issue")
    };
  }

  state.publicDebt = rn((state.publicDebt || 0) + lent, 2);
  postStateCash(state, lent, "debt.borrow");
  return {
    ok: true,
    amount: lent,
    publicDebt: state.publicDebt,
    treasury: state.treasury,
    creditPool: state.creditPoolBalance
  };
}

/**
 * Repay public debt principal from L2 into the credit pool.
 */
export function repayPublicDebt(
  state: State,
  amount = nominal(PUBLIC_DEBT_PLAYER_REPAY_AMOUNT)
): PublicDebtActionResult {
  if (!state.i)
    return { ok: false, amount: 0, ...resultError("messages.economyActions.invalidState", "Invalid state") };
  const debt = state.publicDebt || 0;
  if (!(debt > 0))
    return {
      ok: false,
      amount: 0,
      ...resultError("messages.economyActions.noPublicDebtToRepay", "No public debt to repay")
    };
  const cash = state.treasury || 0;
  if (!(cash > 0))
    return {
      ok: false,
      amount: 0,
      ...resultError("messages.economyActions.publicTreasuryEmpty", "Public treasury is empty")
    };

  const paid = rn(Math.min(amount, debt, cash, nominal(PUBLIC_DEBT_PLAYER_REPAY_AMOUNT)), 2);
  if (!(paid > 0))
    return { ok: false, amount: 0, ...resultError("messages.economyActions.nothingToRepay", "Nothing to repay") };

  state.publicDebt = rn(debt - paid, 2);
  setStateCash(state, rn(cash - paid, 2), "debt.repay");
  payCreditorsWithSyndicate(state, paid, splitCreditorPayout);
  return {
    ok: true,
    amount: paid,
    publicDebt: state.publicDebt,
    treasury: state.treasury,
    creditPool: state.creditPoolBalance
  };
}
