import type { Character } from "@/extensions/characters/characterTypes";
import {
  ensureHoldingGovernance,
  getCurrentYear,
  getHoldingsLedger,
  getWorldContext,
  hasNobilityContext,
  setHoldingGovernance
} from "@/extensions/nobility/nobilityContext";
import {
  createDefaultHoldingGovernanceState,
  type DisasterStageLike,
  FOREST_ACCESS_POLICIES,
  type ForestAccessPolicy,
  GOVERNANCE_ACTION_IDS,
  type GovernanceActionId,
  type HoldingCellInfrastructureFloor,
  type HoldingProject,
  JUSTICE_POLICIES,
  type JusticePolicy,
  type NobleHoldingGovernanceState,
  REBELLION_STAGES,
  type RebellionStage
} from "./governanceTypes";

export type {
  DisasterStageLike,
  ForestAccessPolicy,
  GovernanceActionId,
  HoldingCellInfrastructureFloor,
  HoldingProject,
  JusticePolicy,
  NobleHoldingGovernanceState,
  RebellionStage
};
export {
  createDefaultHoldingGovernanceState,
  FOREST_ACCESS_POLICIES,
  GOVERNANCE_ACTION_IDS,
  JUSTICE_POLICIES,
  REBELLION_STAGES
};

export interface HolderGovernanceModifiers {
  projectCostMultiplier: number;
  opinionGainMultiplier: number;
  slowNegativeOpinionRecovery: boolean;
}

export interface HoldingGovernanceTickInput {
  currentYear: number;
  isAnnualBoundary: boolean;
  disasterStage?: DisasterStageLike;
  avgBurgSecurity?: number | null;
  holder?: Pick<Character, "skills" | "personality">;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Unmaterialized holdings run at neutral 1.0 modifiers (equivalent to 10-scale 10 / 1..100-scale 50).
 */
export function getHolderGovernanceModifiers(
  holder?: Pick<Character, "skills" | "personality">
): HolderGovernanceModifiers {
  if (!holder) {
    return {
      projectCostMultiplier: 1,
      opinionGainMultiplier: 1,
      slowNegativeOpinionRecovery: false
    };
  }
  const stewardship = holder.skills?.stewardship ?? 50;
  const diplomacy = holder.skills?.diplomacy ?? 50;
  const compassion = holder.personality?.compassion ?? 50;
  const greed = holder.personality?.greed ?? 50;
  return {
    projectCostMultiplier: clamp(1.2 - 0.02 * (stewardship / 5), 0.75, 1.15),
    opinionGainMultiplier: clamp(0.8 + 0.02 * (diplomacy / 5), 0.8, 1.25),
    slowNegativeOpinionRecovery: compassion < 30 || greed >= 75
  };
}

const CORVEE_ANNUAL_EFFECTS: Readonly<Record<0 | 1 | 2 | 3 | 4, readonly [number, number]>> = {
  0: [4, 2],
  1: [2, 1],
  2: [0, 0],
  3: [-5, -3],
  4: [-12, -8]
};

export function stepHoldingGovernanceState(
  state: NobleHoldingGovernanceState,
  context: HoldingGovernanceTickInput
): NobleHoldingGovernanceState {
  const modifiers = getHolderGovernanceModifiers(context.holder);
  let opinionPerYear = 0;
  let trustPerYear = 0;

  const [corveeOpinion, corveeTrust] = CORVEE_ANNUAL_EFFECTS[state.burdenCorvee] ?? [0, 0];
  opinionPerYear += corveeOpinion;
  trustPerYear += corveeTrust;

  if (state.customaryRentDelta < 0) {
    const units = -state.customaryRentDelta / 0.04;
    opinionPerYear += 4 * units;
    trustPerYear += 2 * units;
  } else if (state.customaryRentDelta > 0.08) {
    opinionPerYear -= 14;
    trustPerYear -= 9;
  } else if (state.customaryRentDelta > 0) {
    const units = state.customaryRentDelta / 0.04;
    opinionPerYear -= 6 * units;
    trustPerYear -= 4 * units;
  }

  if (state.millMultureOverride !== null) {
    if (state.millMultureOverride < 0.055) {
      opinionPerYear += 5;
      trustPerYear += 3;
    } else if (state.millMultureOverride > 0.07) {
      opinionPerYear -= 10;
      trustPerYear -= 7;
    }
  }

  if (state.forestAccessPolicy === "open") {
    opinionPerYear += 3;
  } else if (state.forestAccessPolicy === "enclosed") {
    opinionPerYear -= 6;
    trustPerYear -= 4;
  }

  if (state.justicePolicy === "fair") {
    opinionPerYear += 3;
    trustPerYear += 2;
  } else if (state.justicePolicy === "extortive") {
    opinionPerYear -= 7;
    trustPerYear -= 5;
  }

  let nextOpinion = clamp(state.opinion + opinionPerYear / 12, -100, 100);
  const nextTrust = clamp(state.customaryTrust + trustPerYear / 12, 0, 100);

  const trustFactor = 1.3 - 0.6 * (nextTrust / 100);
  let deltaUnrestPerYear = nextOpinion < 0 ? (-nextOpinion / 15) * trustFactor : -(nextOpinion / 25);

  const relievedThisYear = state.lastDisasterReliefYear === context.currentYear;
  const disasterMultiplier = relievedThisYear
    ? 1
    : context.disasterStage === "severe"
      ? 2
      : context.disasterStage === "active"
        ? 1.5
        : 1;
  if (deltaUnrestPerYear > 0) deltaUnrestPerYear *= disasterMultiplier;
  // Unrelieved famine/drought adds baseline unrest pressure even on previously calm holdings (Phase 6 calibration).
  if (!relievedThisYear) {
    if (context.disasterStage === "severe") deltaUnrestPerYear += 10 * trustFactor;
    else if (context.disasterStage === "active") deltaUnrestPerYear += 4 * trustFactor;
  }
  if (relievedThisYear) deltaUnrestPerYear -= 8;

  if (
    context.avgBurgSecurity !== null &&
    context.avgBurgSecurity !== undefined &&
    context.avgBurgSecurity >= 60 &&
    context.disasterStage !== "active" &&
    context.disasterStage !== "severe"
  ) {
    deltaUnrestPerYear -= 3;
  }

  const nextUnrest = clamp(state.unrest + deltaUnrestPerYear / 12, 0, 100);

  if (context.isAnnualBoundary) {
    if (nextOpinion > 0) nextOpinion *= 0.9;
    else if (nextOpinion < 0) nextOpinion *= modifiers.slowNegativeOpinionRecovery ? 0.95 : 0.9;
  }

  return {
    ...state,
    opinion: round3(clamp(nextOpinion, -100, 100)),
    customaryTrust: round3(nextTrust),
    unrest: round3(nextUnrest),
    activeProjects: state.activeProjects.map(project => ({
      ...project,
      remainingMonths: Math.max(0, project.remainingMonths - 1)
    }))
  };
}

export function applyHoldingRaidPenaltyToState(state: NobleHoldingGovernanceState): NobleHoldingGovernanceState {
  return {
    ...state,
    customaryTrust: round3(clamp(state.customaryTrust - 12, 0, 100)),
    opinion: round3(clamp(state.opinion - 15, -100, 100)),
    unrest: round3(clamp(state.unrest + 15, 0, 100))
  };
}

export function applyHoldingRaidPenalty(holdingId: number): boolean {
  if (!hasNobilityContext()) return false;
  const current = ensureHoldingGovernance(holdingId);
  setHoldingGovernance(holdingId, applyHoldingRaidPenaltyToState(current));
  return true;
}

export function tickHoldingGovernance(options: { isAnnualBoundary: boolean }): boolean {
  if (!hasNobilityContext()) return false;
  const holdings = getHoldingsLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
  if (!holdings.length) return false;

  const world = getWorldContext();
  const pack = world.pack;
  const currentYear = getCurrentYear();
  const charactersById = new Map((pack.characters ?? []).filter(Boolean).map(c => [c.i, c]));

  for (const holding of holdings) {
    const state = pack.states?.[holding.stateId];
    const disasterStage = (state as { droughtStage?: DisasterStageLike } | undefined)?.droughtStage;
    let securitySum = 0;
    let securityCount = 0;
    for (const burgId of holding.burgIds) {
      const burg = pack.burgs?.[burgId];
      if (!burg || burg.removed) continue;
      const security = (burg as { security?: number }).security;
      if (typeof security === "number" && Number.isFinite(security)) {
        securitySum += security;
        securityCount += 1;
      }
    }
    const avgBurgSecurity = securityCount > 0 ? securitySum / securityCount : null;
    const holder = holding.holderCharacterId !== undefined ? charactersById.get(holding.holderCharacterId) : undefined;
    const current = ensureHoldingGovernance(holding.id);
    const next = stepHoldingGovernanceState(current, {
      currentYear,
      isAnnualBoundary: options.isAnnualBoundary,
      disasterStage,
      avgBurgSecurity,
      holder
    });
    setHoldingGovernance(holding.id, next);
  }
  return true;
}
