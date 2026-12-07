import {
  getSimulationCharacters as getCharacters,
  hasCharactersContext
} from "@/extensions/characters/charactersContext";
import type { Character, CharacterRole } from "@/extensions/characters/characterTypes";
import type { State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { resultError, type SimulationMessage } from "@/simulation/viewPort";
import { postCharacterCash, setStateCash } from "./accounts";
import { payToCreditPool, resolveCapitalMarket } from "./creditPool";
import { DEBT_DEFAULT_RATE_PENALTY } from "./debtDefault";

/**
 * Multi-ledger PR-10/PR-11/PR-12 — named moneylender syndicate + rate negotiation + banker role.
 *
 * Capital-market Manager + Rival Merchants act as the visible face of the anonymous
 * credit pool: interest / repayments can skim into their personal wealth, and effective
 * interest rates rise with greed and fall with assembly support.
 *
 * PR-12 tags the primary syndicate member with a state-scoped Banker role for UI/dialog.
 *
 * The pool stock remains institutional; named lenders do not each hold separate ledgers yet.
 */

/** PR-12 dedicated banker role on the primary moneylender (not a central office). */
export const BANKER_ROLE_SOURCE = "economy";
export const BANKER_ROLE_KIND = "stateBanker";
export const BANKER_ROLE_LABEL = "Banker";

/** Keep in sync with fiscalEvents.PUBLIC_DEBT_INTEREST_RATE (avoid circular import). */
export const BASE_PUBLIC_DEBT_INTEREST_RATE = 0.02;

/** Share of creditor payments that leave the pool into named lender wealth. */
export const MONEYLENDER_PERSONAL_SHARE = 0.4;

/** Max relative interest premium from high-greed syndicate (e.g. +50% at greed 100). */
export const INTEREST_GREED_PREMIUM_MAX = 0.5;

/** Max relative interest discount from high assembly support. */
export const INTEREST_SUPPORT_DISCOUNT_MAX = 0.2;

/** Form multipliers on base public-debt interest. */
export const INTEREST_FORM_MULTIPLIER: Record<string, number> = {
  Republic: 0.9, // urban credit markets
  Monarchy: 1.0,
  Union: 1.05,
  Theocracy: 1.1,
  Anarchy: 1.35
};

export interface MoneylenderMember {
  characterId: number;
  name: string;
  weight: number;
  greed: number;
}

export interface MoneylenderSyndicate {
  members: MoneylenderMember[];
  /** Weighted-average greed 0–100 (50 if empty). */
  averageGreed: number;
  primary?: MoneylenderMember;
}

/**
 * Resolve living capital-market manager + rivals as this state's moneylender syndicate.
 * Weights favor greed and existing personal wealth (richer lenders underwrite more).
 */
export function resolveMoneylenderSyndicate(state: Pick<State, "capital" | "i">): MoneylenderSyndicate {
  if (!hasCharactersContext()) return { members: [], averageGreed: 50 };

  const market = resolveCapitalMarket(state);
  if (!market) return { members: [], averageGreed: 50 };

  const characters = getCharacters();
  const ids = [market.managerCharacterId, ...(market.rivalCharacterIds ?? [])].filter(
    (id): id is number => typeof id === "number"
  );

  const members: MoneylenderMember[] = [];
  for (const id of ids) {
    const character = characters.find(c => c.i === id && !c.dead);
    if (!character) continue;
    const greed = character.personality?.greed ?? 50;
    const wealth = Math.max(0, character.wealth || 0);
    // Greed dominates; wealth soft-caps so paupers still appear with low weight.
    const weight = rn(Math.max(0.1, (0.5 + greed / 100) * (1 + Math.min(wealth, 50) / 50)), 3);
    members.push({
      characterId: character.i,
      name: character.name || `Merchant ${character.i}`,
      weight,
      greed
    });
  }

  members.sort((a, b) => b.weight - a.weight || b.greed - a.greed);

  let weightSum = 0;
  let greedSum = 0;
  for (const m of members) {
    weightSum += m.weight;
    greedSum += m.greed * m.weight;
  }
  const averageGreed = weightSum > 0 ? rn(greedSum / weightSum, 1) : 50;

  return {
    members,
    averageGreed,
    primary: members[0]
  };
}

/** PR-11 negotiation step size (relative). */
export const DEBT_RATE_NEGOTIATION_STEP = 0.05;
/** Clamp for debtRateNegotiation. */
export const DEBT_RATE_NEGOTIATION_MIN = -0.25;
export const DEBT_RATE_NEGOTIATION_MAX = 0.25;
/** L2 bribe paid to syndicate when pressing for a lower rate. */
export const DEBT_RATE_NEGOTIATE_BRIBE = 2;

/**
 * Effective monthly interest rate on publicDebt for this state (PR-10/PR-11).
 * Base rate × form × greed premium × support discount × negotiation × default penalty.
 */
export function getStateDebtInterestRate(
  state: Pick<State, "form" | "capital" | "i" | "councilSupport" | "debtRateNegotiation" | "debtInDefault">
): number {
  const formMult = INTEREST_FORM_MULTIPLIER[state.form || ""] ?? INTEREST_FORM_MULTIPLIER.Monarchy;
  const syndicate = resolveMoneylenderSyndicate(state);
  const greedFactor = 1 + ((syndicate.averageGreed - 50) / 50) * INTEREST_GREED_PREMIUM_MAX;
  const support = state.councilSupport ?? 50;
  const supportFactor = 1 - ((support - 50) / 50) * INTEREST_SUPPORT_DISCOUNT_MAX;
  const negotiation =
    1 + Math.max(DEBT_RATE_NEGOTIATION_MIN, Math.min(DEBT_RATE_NEGOTIATION_MAX, state.debtRateNegotiation || 0));
  const defaultPenalty = state.debtInDefault ? 1 + DEBT_DEFAULT_RATE_PENALTY : 1;
  const rate =
    BASE_PUBLIC_DEBT_INTEREST_RATE *
    formMult *
    Math.max(0.5, greedFactor) *
    Math.max(0.7, supportFactor) *
    negotiation *
    defaultPenalty;
  return rn(rate, 4);
}

export interface RateNegotiationResult {
  ok: boolean;
  rate?: number;
  negotiation?: number;
  bribePaid?: number;
  error?: string;
  text?: SimulationMessage;
}

/**
 * PR-11: ruler presses syndicate for cheaper (−1) or accepts harsher (+1) credit terms.
 * Lowering the rate costs a small L2 bribe distributed as creditor goodwill; success is
 * harder when average greed is high or assembly support is weak.
 */
export function negotiateDebtInterestRate(state: State, direction: 1 | -1): RateNegotiationResult {
  if (!state.i) return { ok: false, ...resultError("messages.economyActions.invalidState", "Invalid state") };
  if (state.debtInDefault) {
    return {
      ok: false,
      ...resultError("messages.economyActions.cannotRenegotiateInDefault", "Cannot renegotiate terms while in default")
    };
  }

  const current = state.debtRateNegotiation || 0;
  if (direction < 0 && current <= DEBT_RATE_NEGOTIATION_MIN + 0.001) {
    return {
      ok: false,
      ...resultError("messages.economyActions.alreadyCheapestTerms", "Already at the cheapest negotiated terms")
    };
  }
  if (direction > 0 && current >= DEBT_RATE_NEGOTIATION_MAX - 0.001) {
    return {
      ok: false,
      ...resultError("messages.economyActions.alreadyHarshestTerms", "Already at the harshest negotiated terms")
    };
  }

  let bribePaid = 0;
  if (direction < 0) {
    // Press for lower rate: need cash + not-too-greedy syndicate.
    const cash = state.treasury || 0;
    if (cash < DEBT_RATE_NEGOTIATE_BRIBE) {
      return {
        ok: false,
        ...resultError(
          "messages.economyActions.needBribe",
          `Need ${DEBT_RATE_NEGOTIATE_BRIBE} SP in the public treasury to bribe creditors`,
          { amount: DEBT_RATE_NEGOTIATE_BRIBE }
        )
      };
    }
    const syndicate = resolveMoneylenderSyndicate(state);
    const support = state.councilSupport ?? 50;
    // Success chance proxy: fail if greed very high and support low (deterministic on ids).
    const hardness = syndicate.averageGreed - support;
    if (hardness > 40 && syndicate.members.length > 0) {
      // Still take a half bribe as a failed attempt cost.
      const failCost = rn(DEBT_RATE_NEGOTIATE_BRIBE / 2, 2);
      setStateCash(state, rn(cash - failCost, 2), "moneylender.failCost");
      return {
        ok: false,
        ...resultError(
          "messages.economyActions.creditorsRefuseCheaperTerms",
          "Creditors refuse cheaper terms (high greed / weak assembly)."
        ),
        bribePaid: failCost
      };
    }
    setStateCash(state, rn(cash - DEBT_RATE_NEGOTIATE_BRIBE, 2), "moneylender.bribe");
    bribePaid = DEBT_RATE_NEGOTIATE_BRIBE;
    // Bribe: personal cut to syndicate, remainder into institutional pool.
    const payout = splitCreditorPayout(state, bribePaid);
    if (payout.toPool > 0) payToCreditPool(state, payout.toPool);
  }

  const next = rn(
    Math.max(
      DEBT_RATE_NEGOTIATION_MIN,
      Math.min(DEBT_RATE_NEGOTIATION_MAX, current + direction * DEBT_RATE_NEGOTIATION_STEP)
    ),
    3
  );
  state.debtRateNegotiation = next;
  state.debtInterestRate = getStateDebtInterestRate(state);
  return { ok: true, rate: state.debtInterestRate, negotiation: next, bribePaid };
}

export interface CreditorPayoutResult {
  toPool: number;
  toLenders: number;
  perLender: { characterId: number; amount: number }[];
  primaryName: string | null;
}

/**
 * Split a creditor payment: institutional pool keep vs named lender personal wealth.
 * Caller has already moved cash out of L2 (or tax-farm already deducted).
 * `toPool` is the amount that should remain / be added to creditPoolBalance.
 */
export function splitCreditorPayout(
  state: Pick<State, "capital" | "i">,
  amount: number,
  personalShare = MONEYLENDER_PERSONAL_SHARE
): CreditorPayoutResult {
  const pay = Math.max(0, amount);
  const syndicate = resolveMoneylenderSyndicate(state);
  const primaryName = syndicate.primary?.name ?? null;

  if (!(pay > 0) || syndicate.members.length === 0 || !(personalShare > 0)) {
    return { toPool: pay, toLenders: 0, perLender: [], primaryName };
  }

  const toLenders = rn(pay * personalShare, 2);
  const perLender: { characterId: number; amount: number }[] = [];

  if (!(toLenders > 0)) {
    return { toPool: pay, toLenders: 0, perLender: [], primaryName };
  }

  const weightSum = syndicate.members.reduce((s, m) => s + m.weight, 0);
  if (!(weightSum > 0) || !hasCharactersContext()) {
    return { toPool: pay, toLenders: 0, perLender: [], primaryName };
  }

  const characters = getCharacters();
  let distributed = 0;
  for (let i = 0; i < syndicate.members.length; i++) {
    const member = syndicate.members[i]!;
    const isLast = i === syndicate.members.length - 1;
    const share = isLast ? rn(toLenders - distributed, 2) : rn(toLenders * (member.weight / weightSum), 2);
    if (!(share > 0)) continue;
    const character = characters.find(c => c.i === member.characterId && !c.dead);
    if (!character) continue;
    postCharacterCash(character, share, "credit.creditorPayout");
    perLender.push({ characterId: member.characterId, amount: share });
    distributed = rn(distributed + share, 2);
  }

  // Undistributed remainder stays in the pool.
  const actualToLenders = distributed;
  const actualToPool = rn(pay - actualToLenders, 2);
  return { toPool: actualToPool, toLenders: actualToLenders, perLender, primaryName };
}

export function isStateBankerRole(role: CharacterRole): boolean {
  return role.source === BANKER_ROLE_SOURCE && role.kind === BANKER_ROLE_KIND && role.entityType === "state";
}

function createStateBankerRole(stateId: number): CharacterRole {
  return {
    source: BANKER_ROLE_SOURCE,
    kind: BANKER_ROLE_KIND,
    entityType: "state",
    entityId: stateId,
    label: BANKER_ROLE_LABEL
  };
}

/**
 * PR-12: tag the primary syndicate member as this state's Banker (soft role, not CENTRAL_OFFICE).
 * Clears the role from other living characters who held it for this state.
 */
export function ensureStateBankerRole(state: State): Character | null {
  if (!state.i || !hasCharactersContext()) return null;
  const syndicate = resolveMoneylenderSyndicate(state);
  const primary = syndicate.primary;
  if (!primary) return null;

  const characters = getCharacters();
  const primaryChar = characters.find(c => c.i === primary.characterId && !c.dead);
  if (!primaryChar) return null;

  for (const character of characters) {
    if (!character.roles?.length) continue;
    if (character.i === primaryChar.i) continue;
    character.roles = character.roles.filter(role => !(isStateBankerRole(role) && role.entityId === state.i));
  }

  primaryChar.roles ??= [];
  if (!primaryChar.roles.some(role => isStateBankerRole(role) && role.entityId === state.i)) {
    primaryChar.roles.push(createStateBankerRole(state.i));
  }
  return primaryChar;
}

/**
 * Snapshot primary creditor onto the state for UI (no cash movement).
 * PR-12 also ensures the Banker role is assigned.
 */
export function updateMoneylenderSnapshot(state: State): void {
  const syndicate = resolveMoneylenderSyndicate(state);
  state.primaryMoneylenderId = syndicate.primary?.characterId;
  state.primaryMoneylenderName = syndicate.primary?.name;
  state.debtInterestRate = getStateDebtInterestRate(state);
  ensureStateBankerRole(state);
}

export function getPrimaryMoneylenderLabel(state: Pick<State, "primaryMoneylenderName" | "capital" | "i">): string {
  if (state.primaryMoneylenderName) return state.primaryMoneylenderName;
  const primary = resolveMoneylenderSyndicate(state).primary;
  return primary?.name ?? "Anonymous creditors";
}

/** Living character holding the Banker role for this state, if any. */
export function resolveStateBanker(state: Pick<State, "i" | "primaryMoneylenderId" | "capital">): Character | null {
  if (!hasCharactersContext()) return null;
  const characters = getCharacters();
  if (state.i) {
    const byRole = characters.find(
      c => !c.dead && c.roles?.some(role => isStateBankerRole(role) && role.entityId === state.i)
    );
    if (byRole) return byRole;
  }
  if (state.primaryMoneylenderId !== undefined) {
    return characters.find(c => c.i === state.primaryMoneylenderId && !c.dead) ?? null;
  }
  const primaryId = resolveMoneylenderSyndicate(state).primary?.characterId;
  if (primaryId === undefined) return null;
  return characters.find(c => c.i === primaryId && !c.dead) ?? null;
}
