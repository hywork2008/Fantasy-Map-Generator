/** The yearly decision of the lords whom no player leads. */

import { ensureHoldingGovernance, getCurrentYear, hasNobilityContext } from "@/extensions/nobility/nobilityContext";
import type { GovernanceActionId, NobleHoldingGovernanceState } from "../governanceTypes";
import type { NobleHolding } from "../types";
import type { GovernanceActionOptions, GovernanceLaborMode } from "./actionTypes";
import { executeGovernanceAction } from "./executeAction";
import { getGranaryReserveUnits } from "./granary";
import { getDisasterStageForHolding, getHolderCharacter } from "./holdingSurroundings";
import { readLedger, withLedgerSnapshot } from "./ledgerSnapshot";

/** Personality thresholds: unmaterialized lords sit at 50 and must read as neutral. */
const COMPASSIONATE = 60;
const HONORABLE = 65;

/** A neutral lord invests in peacetime about one year in this many. */
const NEUTRAL_INVESTMENT_PERIOD_YEARS = 3;

/** The traits that decide what a lord does; a lord who was never simulated sits at 50. */
interface LordTemper {
  readonly compassion: number;
  readonly greed: number;
  readonly honor: number;
}

/** 1. Crisis relief for compassionate / honorable lords (a neutral, unmaterialized lord is neither). */
function relieveCrisis(holding: NobleHolding, gov: NobleHoldingGovernanceState, lord: LordTemper): boolean {
  const { compassion, honor } = lord;
  const disaster = getDisasterStageForHolding(holding);
  const inCrisis = disaster === "watch" || disaster === "active" || disaster === "severe";
  // Rent remission halves a year's rent: kept for an actual famine, not a watch.
  const inFamine = disaster === "active" || disaster === "severe";
  const merciful = compassion >= COMPASSIONATE || honor >= HONORABLE;
  if (inCrisis && merciful) {
    if (getGranaryReserveUnits(gov) > 0) {
      if (executeGovernanceAction(holding.id, "granary_relief", { granaryMode: "release" }).ok) return true;
    }
    if (inFamine) {
      if (executeGovernanceAction(holding.id, "set_rent_and_remission", { remission: true }).ok) return true;
    }
  }
  return false;
}

/** 2. Greedy / callous lords extract wealth when unrest is still tolerable. */
function squeezeTenants(holding: NobleHolding, gov: NobleHoldingGovernanceState, lord: LordTemper): boolean {
  const { greed, compassion } = lord;
  if (greed >= 70 && compassion < 45 && gov.unrest < 60) {
    if (gov.justicePolicy !== "extortive") {
      if (executeGovernanceAction(holding.id, "set_manorial_justice", { justicePolicy: "extortive" }).ok) return true;
    }
    if (executeGovernanceAction(holding.id, "levy_extra_tallage").ok) return true;
  }
  return false;
}

/** 3. Unrest containment: patrol or ease corvee. */
function calmUnrest(holding: NobleHolding, gov: NobleHoldingGovernanceState): boolean {
  if (gov.unrest >= 40) {
    if (executeGovernanceAction(holding.id, "patrol_and_fortify").ok) return true;
    if (gov.burdenCorvee > 1) {
      if (executeGovernanceAction(holding.id, "set_corvee_commutation", { burdenCorvee: 1 }).ok) return true;
    }
  }
  return false;
}

/**
 * 4. Peacetime investments: a compassionate or greedy lord acts on his bent every year; a neutral
 * one only every few years (staggered by holding), so lords' purses do not drain to the
 * peasantry realm-wide each year.
 */
function investInPeace(holding: NobleHolding, gov: NobleHoldingGovernanceState, lord: LordTemper): boolean {
  const { compassion, greed } = lord;
  const decided = compassion >= COMPASSIONATE || greed >= 65;
  if (!decided && (holding.id + getCurrentYear()) % NEUTRAL_INVESTMENT_PERIOD_YEARS !== 0) return false;
  const laborMode: GovernanceLaborMode = greed >= 65 && gov.burdenCorvee > 0 ? "corvee" : "paid";
  const candidates: [GovernanceActionId, GovernanceActionOptions][] =
    compassion >= COMPASSIONATE
      ? [
          ["build_levee", { laborMode, requestCoHolderContribution: true }],
          ["chartered_assart", {}],
          ["agtech_patronage", {}],
          ["granary_relief", { granaryMode: "stockpile" }]
        ]
      : [
          ["build_levee", { laborMode, requestCoHolderContribution: true }],
          ["build_irrigation", { laborMode, requestCoHolderContribution: true }],
          ["dig_drainage", { laborMode, requestCoHolderContribution: true }],
          ["agtech_patronage", {}]
        ];

  for (const [actionId, opts] of candidates) {
    if (executeGovernanceAction(holding.id, actionId, opts).ok) return true;
  }
  return false;
}

/** At most one action a year, the most pressing first. */
function decideForHolding(holding: NobleHolding, gov: NobleHoldingGovernanceState): boolean {
  const personality = getHolderCharacter(holding)?.personality;
  const lord: LordTemper = {
    compassion: personality?.compassion ?? 50,
    greed: personality?.greed ?? 50,
    honor: personality?.honor ?? 50
  };
  return (
    relieveCrisis(holding, gov, lord) ||
    squeezeTenants(holding, gov, lord) ||
    calmUnrest(holding, gov) ||
    investInPeace(holding, gov, lord)
  );
}

function runAiHoldingGovernanceAnnualPass(playerCharacterId: number | null): number {
  const holdings = readLedger().filter(
    h =>
      h.retiredYear === undefined &&
      h.holderKind !== "crown" &&
      (playerCharacterId === null || h.holderCharacterId !== playerCharacterId)
  );
  let acted = 0;

  for (const holding of holdings) {
    const gov = ensureHoldingGovernance(holding.id);
    if (gov.activeProjects.length > 0) continue;
    if (decideForHolding(holding, gov)) acted += 1;
  }

  return acted;
}

/**
 * Annual AI decision pass: each non-player holding chooses at most one governance action
 * based on lord personality (unmaterialized = 50) and local conditions (§7.4).
 */
export function runAiHoldingGovernanceAnnual(playerCharacterId: number | null = null): number {
  if (!hasNobilityContext()) return 0;
  return withLedgerSnapshot(() => runAiHoldingGovernanceAnnualPass(playerCharacterId));
}
