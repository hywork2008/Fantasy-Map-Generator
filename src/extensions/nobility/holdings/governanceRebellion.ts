/**
 * 5-stage domain rebellion state machine (with hysteresis), tenant flight, tax refusal / royal
 * appeal, and uprising resolution (suppression, Charter of Liberties concession, and 2-stage
 * defection / commune independence / crown confiscation).
 *
 * Design: docs/plan/nobility-roster-ui-and-domain-governance.md §5, §9 decision 4.
 */

import { adjustSolidarity } from "@/extensions/characters/backstoryProfile";
import type { Character } from "@/extensions/characters/characterTypes";
import { getMarketCellColumn, getMarkets, isEconomyContextReady } from "@/extensions/economy/economyContext";
import { postStateCash } from "@/extensions/economy/generators/accounts";
import { clampBurgDiscontent } from "@/extensions/economy/generators/burgDiscontent";
import type { Market } from "@/extensions/economy/generators/marketTypes";
import { nominal } from "@/extensions/economy/generators/moneyScale";
import { getRightOwnerAccount } from "@/extensions/economy/generators/rightsOwnership";
import { creditRuralHouseholdWealth } from "@/extensions/economy/generators/ruralHouseholdWealth";
import { transferCellsBetweenStates } from "@/extensions/hostCore";
import type { Burg, State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import {
  deleteHoldingGovernance,
  ensureHoldingGovernance,
  getCurrentYear,
  getHoldingGovernance,
  getHoldingsLedger,
  getRulerId,
  getWorldContext,
  hasNobilityContext,
  setHoldingGovernance
} from "@/extensions/nobility/nobilityContext";
import { findLivingCharacter } from "./characterLookup";
import { getGranaryReserveUnits, getHoldingCellIds, releaseGranaryReserve } from "./governanceActions";
import type { NobleHoldingGovernanceState, RebellionStage } from "./governanceTypes";
import { vacateHoldingHolder } from "./holderVacancy";
import type { NobleHolding } from "./types";

const STAGE_ORDER: readonly RebellionStage[] = ["compliant", "grumbling", "evasion", "taxRefusal", "uprising"];

export const HYSTERESIS_CALM_MONTHS = 12;
export const TAX_REFUSAL_ESCALATION_MONTHS = 24;
export const UPRISING_DEFECTION_MONTHS = 12;
export const CHARTER_LOCK_YEARS = 5;

export interface UprisingResolutionResult {
  ok: boolean;
  holdingId: number;
  outcome: "suppressed" | "conceded" | "defected_foreign" | "commune" | "crown_confiscated" | "none";
  targetStateId?: number;
  reparationsPaid?: number;
  message: string;
}

export interface ForeignDefectionCandidate {
  neighborStateId: number;
  relation: string;
  eligibleCellIds: number[];
  score: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function stageIndex(stage: RebellionStage): number {
  return STAGE_ORDER.indexOf(stage);
}

/** Collection multiplier applied to a holding's rent based on its current rebellion stage (§5.1). */
export function getRebellionRentCollectionMultiplier(stage: RebellionStage): number {
  switch (stage) {
    case "compliant":
      return 1;
    case "grumbling":
      return 0.95;
    case "evasion":
      return 0.85;
    case "taxRefusal":
      return 0.5;
    case "uprising":
      return 0;
  }
}

/** True when the holding qualifies for the §5.1 "Good Lord" bonus. */
export function isGoodLordBonusActive(
  gov: Pick<NobleHoldingGovernanceState, "rebellionStage" | "opinion" | "customaryTrust">
): boolean {
  return gov.rebellionStage === "compliant" && gov.opinion >= 40 && gov.customaryTrust >= 70;
}

/**
 * Pure 1-month state machine step for `rebellionStage` with 10-point hysteresis and 12-month
 * de-escalation cooldown (§5.1).
 */
export function advanceRebellionStage(state: NobleHoldingGovernanceState): NobleHoldingGovernanceState {
  const { unrest, opinion } = state;
  let stage = state.rebellionStage;
  let calmMonths = state.calmMonthsInStage;
  let taxRefusalMonths = state.taxRefusalMonths ?? 0;
  const uprisingMonths = state.uprisingMonths ?? 0;

  if (stage === "uprising") {
    return {
      ...state,
      calmMonthsInStage: 0,
      uprisingMonths: uprisingMonths + 1
    };
  }

  // 1. Check escalation thresholds (highest first).
  const worseningTaxRefusal = stage === "taxRefusal" && (unrest >= 65 || opinion <= -65);
  const nextTaxRefusalMonths = worseningTaxRefusal
    ? taxRefusalMonths + 1
    : stage === "taxRefusal"
      ? taxRefusalMonths
      : 0;

  if (unrest >= 85 || nextTaxRefusalMonths >= TAX_REFUSAL_ESCALATION_MONTHS) {
    return {
      ...state,
      rebellionStage: "uprising",
      calmMonthsInStage: 0,
      taxRefusalMonths: nextTaxRefusalMonths,
      uprisingMonths: 1,
      uprisingDamageApplied: false
    };
  }

  let escalatedStage: RebellionStage = stage;
  if (unrest >= 65 || opinion <= -65) {
    if (stageIndex("taxRefusal") > stageIndex(escalatedStage)) escalatedStage = "taxRefusal";
  } else if (unrest >= 45 || opinion <= -45) {
    if (stageIndex("evasion") > stageIndex(escalatedStage)) escalatedStage = "evasion";
  } else if (unrest >= 25 || opinion <= -20) {
    if (stageIndex("grumbling") > stageIndex(escalatedStage)) escalatedStage = "grumbling";
  }

  if (escalatedStage !== stage) {
    return {
      ...state,
      rebellionStage: escalatedStage,
      calmMonthsInStage: 0,
      taxRefusalMonths: escalatedStage === "taxRefusal" ? 1 : 0,
      uprisingMonths: 0
    };
  }

  // 2. Check de-escalation hysteresis (10 points below promotion threshold for 12 consecutive months).
  const meetsCalmCondition =
    (stage === "taxRefusal" && unrest < 55 && opinion > -45) ||
    (stage === "evasion" && unrest < 35 && opinion > -30) ||
    (stage === "grumbling" && unrest < 15 && opinion > -10);

  if (stage === "compliant") {
    calmMonths = 0;
    taxRefusalMonths = 0;
  } else if (meetsCalmCondition) {
    calmMonths += 1;
    if (calmMonths >= HYSTERESIS_CALM_MONTHS) {
      stage = STAGE_ORDER[Math.max(0, stageIndex(stage) - 1)] ?? "compliant";
      calmMonths = 0;
      taxRefusalMonths = 0;
    }
  } else {
    calmMonths = 0;
    taxRefusalMonths = nextTaxRefusalMonths;
  }

  return {
    ...state,
    rebellionStage: stage,
    calmMonthsInStage: calmMonths,
    taxRefusalMonths,
    uprisingMonths: 0
  };
}

function estimateHoldingAnnualRent(holding: NobleHolding): number {
  const { pack } = getWorldContext();
  let popSum = 0;
  for (const cellId of getHoldingCellIds(holding)) {
    const bp = holding.cellIds.includes(cellId)
      ? 10_000
      : (holding.shares?.find(s => s.cellId === cellId)?.basisPoints ?? 0);
    popSum += Math.max(0, pack.cells.pop?.[cellId] ?? 0) * (bp / 10_000);
  }
  const moneyScale = isEconomyContextReady() ? nominal(1) : 1;
  return rn(Math.max(10 * moneyScale, popSum * 6 * moneyScale), 2);
}

function findPrimaryMarketForHolding(holding: NobleHolding): Market | undefined {
  if (!isEconomyContextReady()) return undefined;
  const { pack } = getWorldContext();
  for (const burgId of holding.burgIds) {
    const burg = pack.burgs?.[burgId] as Burg | undefined;
    if (burg?.i && !burg.removed && burg.market) {
      const market = getMarkets().find(m => m.i === burg.market);
      if (market) return market;
    }
  }
  const col = getMarketCellColumn();
  for (const cellId of getHoldingCellIds(holding)) {
    const marketId = col[cellId];
    if (marketId) {
      const market = getMarkets().find(m => m.i === marketId);
      if (market) return market;
    }
  }
  return undefined;
}

function getLiveBurgsForHolding(holding: NobleHolding): Burg[] {
  const { pack } = getWorldContext();
  const burgs: Burg[] = [];
  for (const burgId of holding.burgIds) {
    const burg = pack.burgs?.[burgId] as Burg | undefined;
    if (burg?.i && !burg.removed) burgs.push(burg);
  }
  return burgs;
}

function getCharacterById(characterId: number | undefined): Character | undefined {
  return findLivingCharacter(characterId);
}

/** Moves 2%-6% of rural cell population to neighboring lower-unrest land cells during `evasion`. */
function applyTenantFlight(holding: NobleHolding, gov: NobleHoldingGovernanceState): number {
  const { pack } = getWorldContext();
  const cells = pack.cells;
  if (!cells?.pop || !cells?.c) return 0;

  const holdingCells = new Set(getHoldingCellIds(holding));
  // 2% at unrest 45 -> 6% at unrest 85+
  const flightRate = clamp(0.02 + ((gov.unrest - 45) / 40) * 0.04, 0.02, 0.06);
  let totalMoved = 0;

  for (const cellId of holdingCells) {
    const pop = Math.max(0, cells.pop[cellId] ?? 0);
    if (!(pop > 0.05)) continue;
    const neighbors = (cells.c[cellId] ?? []).filter(
      n => (cells.h?.[n] ?? 0) >= 20 && !holdingCells.has(n) && (cells.state?.[n] ?? 0) > 0
    );
    if (!neighbors.length) continue;
    // Prefer destination cell with a town or the lowest unrest / first deterministic neighbor.
    const dest = neighbors.sort(
      (a, b) => ((cells.burg?.[b] ?? 0) > 0 ? 1 : 0) - ((cells.burg?.[a] ?? 0) > 0 ? 1 : 0) || a - b
    )[0]!;
    const moved = rn(pop * flightRate, 3);
    if (!(moved > 0)) continue;
    cells.pop[cellId] = rn(Math.max(0, pop - moved), 3);
    cells.pop[dest] = rn((cells.pop[dest] ?? 0) + moved, 3);
    totalMoved = rn(totalMoved + moved, 3);
  }

  return totalMoved;
}

/**
 * Evaluates eligible cells and neighboring states for Stage-2 foreign defection (§5.2, §9 decision 4):
 * - Exclusive ownership or strict majority share (basisPoints > 5000)
 * - Does not contain the state's capital cell
 * - Land-adjacent to at least one living foreign state cell
 * Does NOT depend on `holding.frontier`.
 */
export function findForeignDefectionCandidates(holding: NobleHolding): ForeignDefectionCandidate[] {
  const { pack } = getWorldContext();
  const cells = pack.cells;
  const states = pack.states ?? [];
  const state = states[holding.stateId];
  if (!cells?.c || !cells?.state || !state?.i) return [];

  const capitalBurg = state.capital ? pack.burgs?.[state.capital] : undefined;
  const capitalCellId = capitalBurg?.cell ?? -1;

  // Cells where this holding holds exclusive or strict majority (> 5000 bp) control.
  const majorityCells: number[] = [];
  for (const cellId of holding.cellIds) {
    if (cellId !== capitalCellId && cells.state[cellId] === holding.stateId) {
      majorityCells.push(cellId);
    }
  }
  for (const share of holding.shares ?? []) {
    if (
      share.basisPoints > 5000 &&
      share.cellId !== capitalCellId &&
      cells.state[share.cellId] === holding.stateId &&
      !majorityCells.includes(share.cellId)
    ) {
      majorityCells.push(share.cellId);
    }
  }
  if (!majorityCells.length) return [];

  const cellsByNeighbor = new Map<number, Set<number>>();
  for (const cellId of majorityCells) {
    for (const neighbor of cells.c[cellId] ?? []) {
      if ((cells.h?.[neighbor] ?? 0) < 20) continue;
      const neighborStateId = cells.state[neighbor] ?? 0;
      if (neighborStateId <= 0 || neighborStateId === holding.stateId) continue;
      const neighborState = states[neighborStateId];
      if (!neighborState?.i || neighborState.removed) continue;
      const set = cellsByNeighbor.get(neighborStateId) ?? new Set<number>();
      set.add(cellId);
      cellsByNeighbor.set(neighborStateId, set);
    }
  }

  if (!cellsByNeighbor.size) return [];

  const candidates: ForeignDefectionCandidate[] = [];
  for (const [neighborStateId] of cellsByNeighbor) {
    const neighborState = states[neighborStateId]!;
    const relation = String(state.diplomacy?.[neighborStateId] ?? "Neutral");
    let score = 0;
    if (relation === "Enemy") score += 40;
    else if (relation === "Rival") score += 30;
    else if (relation === "Suspicion") score += 15;
    else if (relation === "Neutral") score += 10;
    else if (relation === "Friendly") score += 2;
    else if (relation === "Ally") score += 1;

    // Culture & religion affinity bonus on the holding's cells.
    const sampleCell = majorityCells[0]!;
    if (cells.culture?.[sampleCell] !== undefined && cells.culture[sampleCell] === neighborState.culture) score += 20;
    // States carry no religion of their own: the neighbor's is the faith held at its capital.
    const neighborCapitalCell = neighborState.capital ? pack.burgs?.[neighborState.capital]?.cell : undefined;
    const neighborReligion = neighborCapitalCell !== undefined ? cells.religion?.[neighborCapitalCell] : undefined;
    const holdingReligion = cells.religion?.[sampleCell];
    if (holdingReligion !== undefined && holdingReligion > 0 && holdingReligion === neighborReligion) score += 10;

    candidates.push({
      neighborStateId,
      relation,
      eligibleCellIds: [...majorityCells],
      score
    });
  }

  return candidates.sort((a, b) => b.score - a.score || a.neighborStateId - b.neighborStateId);
}

function decideForeignDefectionAcceptance(neighborState: State, relation: string): boolean {
  if (relation !== "Ally" && relation !== "Friendly") return true;
  const rulerId = getRulerId(neighborState);
  const ruler = getCharacterById(rulerId);
  const boldness = ruler?.personality?.boldness ?? 50;
  const greed = ruler?.personality?.greed ?? 50;
  const honor = ruler?.personality?.honor ?? 50;
  // Friendly/Ally rulers refuse defection unless opportunistic (low honor and bold/greedy).
  return honor < 55 && (boldness >= 60 || greed >= 65);
}

/**
 * Route 1: Military suppression of an active uprising (§5.2 #1).
 * Inflicts 5% rural population loss, -25 customaryTrust, and resets to unrest=45 (evasion).
 */
export function suppressHoldingUprising(holdingId: number): UprisingResolutionResult {
  if (!hasNobilityContext()) {
    return { ok: false, holdingId, outcome: "none", message: "Nobility context unavailable." };
  }
  const holding = getHoldingsLedger().find(h => h.id === holdingId && h.retiredYear === undefined);
  if (!holding || holding.holderKind === "crown") {
    return { ok: false, holdingId, outcome: "none", message: "Holding not found." };
  }
  const gov = ensureHoldingGovernance(holding.id);
  if (gov.rebellionStage !== "uprising") {
    return { ok: false, holdingId, outcome: "none", message: "Holding is not in uprising." };
  }

  const { pack } = getWorldContext();
  if (pack.cells?.pop) {
    for (const cellId of getHoldingCellIds(holding)) {
      const pop = Math.max(0, pack.cells.pop[cellId] ?? 0);
      pack.cells.pop[cellId] = rn(pop * 0.95, 3);
    }
  }

  setHoldingGovernance(holding.id, {
    ...gov,
    customaryTrust: round3(clamp(gov.customaryTrust - 25, 0, 100)),
    unrest: 45,
    rebellionStage: "evasion",
    calmMonthsInStage: 0,
    uprisingMonths: 0,
    uprisingDamageApplied: false
  });

  return {
    ok: true,
    holdingId: holding.id,
    outcome: "suppressed",
    message: "Uprising suppressed by force."
  };
}

/**
 * Route 2: Concession & Charter of Liberties (§5.2 #2).
 * Commutes corvee, lowers rent, sets fair justice, pays reparations to rural households (money-conserving),
 * calms unrest to 20 (grumbling), and locks concessions for 5 years.
 */
export function concedeHoldingUprising(holdingId: number): UprisingResolutionResult {
  if (!hasNobilityContext()) {
    return { ok: false, holdingId, outcome: "none", message: "Nobility context unavailable." };
  }
  const holding = getHoldingsLedger().find(h => h.id === holdingId && h.retiredYear === undefined);
  if (!holding || holding.holderKind === "crown") {
    return { ok: false, holdingId, outcome: "none", message: "Holding not found." };
  }
  const gov = ensureHoldingGovernance(holding.id);
  if (gov.rebellionStage !== "uprising") {
    return { ok: false, holdingId, outcome: "none", message: "Holding is not in uprising." };
  }

  const currentYear = getCurrentYear();
  let reparationsPaid = 0;
  if (isEconomyContextReady()) {
    const targetReparation = rn(estimateHoldingAnnualRent(holding) * 0.25, 2);
    const lordAccount = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
    const market = findPrimaryMarketForHolding(holding);
    if (lordAccount && market?.foodLedger && targetReparation > 0) {
      reparationsPaid = rn(Math.min(Math.max(0, lordAccount.balance), targetReparation), 2);
      if (reparationsPaid > 0) {
        lordAccount.change(-reparationsPaid, "governance.charterReparation");
        creditRuralHouseholdWealth(market, reparationsPaid, "governance.charterReparation");
      }
    }
  }

  setHoldingGovernance(holding.id, {
    ...gov,
    burdenCorvee: 0,
    customaryRentDelta: round3(Math.min(gov.customaryRentDelta, -0.04)),
    justicePolicy: "fair",
    unrest: 20,
    rebellionStage: "grumbling",
    calmMonthsInStage: 0,
    uprisingMonths: 0,
    uprisingDamageApplied: false,
    charterLockedUntilYear: Math.max(gov.charterLockedUntilYear ?? 0, currentYear + CHARTER_LOCK_YEARS)
  });

  return {
    ok: true,
    holdingId: holding.id,
    outcome: "conceded",
    reparationsPaid,
    message: "Charter of Liberties granted."
  };
}

/**
 * Route 3: Unresolved uprising defection / commune independence / crown confiscation (§5.2 #3).
 * Stage 1 (default): domestic commune conversion (if seatBurgId > 0) or crown confiscation.
 * Stage 2 (when `allowForeignDefection: true`): majority-held, non-capital, land-bordering cells
 * may defect to a neighboring state subject to neighbor ruler acceptance.
 *
 * Every route ends the lord's appointment in the roster (the ledger re-derives holders from it).
 * A confiscated holding joins the state's existing crown demesne rather than becoming a second one.
 */
export function resolveUprisingDefection(
  holdingId: number,
  options: { allowForeignDefection?: boolean } = {}
): UprisingResolutionResult {
  if (!hasNobilityContext()) {
    return { ok: false, holdingId, outcome: "none", message: "Nobility context unavailable." };
  }
  const ledger = getHoldingsLedger();
  const holding = ledger.find(h => h.id === holdingId && h.retiredYear === undefined);
  if (!holding || holding.holderKind === "crown") {
    return { ok: false, holdingId, outcome: "none", message: "Holding not found." };
  }
  const gov = ensureHoldingGovernance(holding.id);
  const world = getWorldContext();
  const { pack } = world;
  const year = getCurrentYear();

  if (options.allowForeignDefection) {
    const candidates = findForeignDefectionCandidates(holding);
    const best = candidates[0];
    const neighborState = best ? pack.states?.[best.neighborStateId] : undefined;
    if (
      best &&
      neighborState?.i &&
      !neighborState.removed &&
      decideForeignDefectionAcceptance(neighborState, best.relation)
    ) {
      // One ownership transaction: cells, provinces, burgs and the political aggregates borders use.
      const transfer = transferCellsBetweenStates(world, best.eligibleCellIds, holding.stateId, best.neighborStateId);
      if (transfer.cellIds.length) {
        const originState = pack.states?.[holding.stateId];
        vacateHoldingHolder(holding, year);
        if (originState)
          escheatHoldingPurse(holding, getRightOwnerAccount({ kind: "state", id: originState.i }, originState.i));
        // Both states re-allocate their changed territory on the next ledger refresh.
        retireHolding(holding, gov, year);
        return {
          ok: true,
          holdingId: holding.id,
          outcome: "defected_foreign",
          targetStateId: best.neighborStateId,
          message: `Holding defected to state ${best.neighborStateId}.`
        };
      }
    }
  }

  // Stage 1 domestic fallback: autonomous commune if it has a live seat burg, otherwise crown confiscation.
  vacateHoldingHolder(holding, year);
  const seatBurg = holding.seatBurgId ? (pack.burgs?.[holding.seatBurgId] as Burg | undefined) : undefined;
  const canBecomeCommune = Boolean(seatBurg?.i && !seatBurg.removed);
  const calmed: NobleHoldingGovernanceState = {
    ...gov,
    opinion: 0,
    unrest: 15,
    rebellionStage: "compliant",
    calmMonthsInStage: 0,
    taxRefusalMonths: 0,
    uprisingMonths: 0,
    uprisingDamageApplied: false
  };

  if (canBecomeCommune) {
    holding.holderKind = "commune";
    holding.tenure = "urbanJurisdiction";
    escheatHoldingPurse(holding, getRightOwnerAccount({ kind: "burg", id: seatBurg!.i! }, holding.stateId));
    setHoldingGovernance(holding.id, calmed);
  } else {
    const crown = ledger.find(
      h =>
        h.id !== holding.id && h.stateId === holding.stateId && h.retiredYear === undefined && h.holderKind === "crown"
    );
    escheatHoldingPurse(holding, getRightOwnerAccount({ kind: "state", id: holding.stateId }, holding.stateId));
    if (crown) {
      mergeHoldingInto(crown, holding);
      retireHolding(holding, calmed, year);
    } else {
      holding.holderKind = "crown";
      holding.tenure = "demesne";
      setHoldingGovernance(holding.id, calmed);
    }
  }

  return {
    ok: true,
    holdingId: holding.id,
    outcome: canBecomeCommune ? "commune" : "crown_confiscated",
    message: canBecomeCommune ? "Holding established an autonomous commune." : "Holding confiscated by the crown."
  };
}

/**
 * Moves a lordless holding's own purse (`holding:<id>`, used while no living lord holds it) to the
 * account that takes the holding over, so no money is left in a purse nobody can reach.
 * Call after `vacateHoldingHolder` and before the holding changes kind or retires.
 */
function escheatHoldingPurse(holding: NobleHolding, recipient: ReturnType<typeof getRightOwnerAccount>): void {
  if (!recipient || !isEconomyContextReady()) return;
  const purse = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
  const balance = purse ? rn(Math.max(0, purse.balance), 2) : 0;
  if (!purse || !(balance > 0)) return;
  purse.change(-balance, "governance.escheat");
  recipient.change(balance, "governance.escheat");
}

/** Adds a confiscated holding's land, shares, towns and fees to the crown demesne. */
function mergeHoldingInto(crown: NobleHolding, holding: NobleHolding): void {
  for (const cellId of holding.cellIds) if (!crown.cellIds.includes(cellId)) crown.cellIds.push(cellId);
  if (holding.shares?.length) {
    const shares = new Map((crown.shares ?? []).map(s => [s.cellId, s.basisPoints]));
    for (const share of holding.shares) {
      if (crown.cellIds.includes(share.cellId)) continue;
      shares.set(share.cellId, Math.min(10_000, (shares.get(share.cellId) ?? 0) + share.basisPoints));
    }
    crown.shares = [...shares].map(([cellId, basisPoints]) => ({ cellId, basisPoints }));
  }
  for (const burgId of holding.burgIds) if (!crown.burgIds.includes(burgId)) crown.burgIds.push(burgId);
  for (const provinceId of holding.provinceIds) {
    if (!crown.provinceIds.includes(provinceId)) crown.provinceIds.push(provinceId);
  }
  crown.knightFees += holding.knightFees;
}

/** Retires a holding that left the ledger, returning its granary reserve to the market first. */
function retireHolding(holding: NobleHolding, gov: NobleHoldingGovernanceState, year: number): void {
  if (getGranaryReserveUnits(gov) > 0) releaseGranaryReserve(holding, gov, 1);
  holding.retiredYear = year;
  deleteHoldingGovernance([holding.id]);
}

/**
 * Monthly/annual rebellion driver called after `tickHoldingGovernance()` in `nobility.frontierGovernance`.
 */
export function tickHoldingGovernanceRebellion(options: {
  isAnnualBoundary: boolean;
  playerCharacterId?: number | null;
  allowForeignDefection?: boolean;
}): boolean {
  if (!hasNobilityContext()) return false;
  const holdings = getHoldingsLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
  if (!holdings.length) return false;

  const { pack } = getWorldContext();
  let changed = false;

  for (const holding of holdings) {
    const prev = getHoldingGovernance(holding.id);
    if (!prev) continue;
    let next = advanceRebellionStage(prev);
    if (
      next.rebellionStage !== prev.rebellionStage ||
      next.calmMonthsInStage !== prev.calmMonthsInStage ||
      next.taxRefusalMonths !== prev.taxRefusalMonths ||
      next.uprisingMonths !== prev.uprisingMonths
    ) {
      changed = true;
    }

    // Cancel corvee & reclamation projects on evasion+; cancel all projects on uprising.
    if (next.rebellionStage === "evasion" || next.rebellionStage === "taxRefusal") {
      const filtered = next.activeProjects.filter(
        p => p.laborMode !== "corvee" && p.actionId !== "chartered_assart" && p.actionId !== "forced_reclamation"
      );
      if (filtered.length !== next.activeProjects.length) {
        next = { ...next, activeProjects: filtered };
        changed = true;
      }
    } else if (next.rebellionStage === "uprising" && next.activeProjects.length > 0) {
      next = { ...next, activeProjects: [] };
      changed = true;
    }

    // Apply initial uprising damage once upon entering uprising.
    if (next.rebellionStage === "uprising" && !next.uprisingDamageApplied) {
      for (const burg of getLiveBurgsForHolding(holding)) {
        const sec =
          typeof (burg as { security?: number }).security === "number" ? (burg as { security?: number }).security! : 50;
        (burg as { security?: number }).security = clamp(sec - 25, 0, 100);
        burg.discontent = clampBurgDiscontent((burg.discontent ?? 0) + 0.15);
      }
      next = { ...next, uprisingDamageApplied: true };
      changed = true;
    }

    setHoldingGovernance(holding.id, next);

    // Annual stage consequences.
    if (options.isAnnualBoundary) {
      if (next.rebellionStage === "grumbling") {
        for (const burg of getLiveBurgsForHolding(holding)) {
          const sec =
            typeof (burg as { security?: number }).security === "number"
              ? (burg as { security?: number }).security!
              : 50;
          (burg as { security?: number }).security = clamp(sec - 2, 0, 100);
        }
        changed = true;
      } else if (next.rebellionStage === "evasion") {
        applyTenantFlight(holding, next);
        const holder = getCharacterById(holding.holderCharacterId);
        if (holder) holder.prestige = (holder.prestige ?? 0) - 3;
        changed = true;
      } else if (next.rebellionStage === "taxRefusal") {
        const state = pack.states?.[holding.stateId];
        if (state?.i && !state.removed) {
          const rulerId = getRulerId(state);
          const ruler = getCharacterById(rulerId);
          if (ruler && holding.holderCharacterId !== undefined && ruler.i !== holding.holderCharacterId) {
            adjustSolidarity(ruler, holding.holderCharacterId, -12);
          }
          // Royal quo warranto fine (money-conserving transfer from lord purse to state treasury).
          if (isEconomyContextReady() && (next.unrest >= 75 || (ruler?.personality?.honor ?? 50) >= 55)) {
            const lordAccount = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
            const fineTarget = rn(estimateHoldingAnnualRent(holding) * 0.2, 2);
            if (lordAccount && fineTarget > 0) {
              const paid = rn(Math.min(Math.max(0, lordAccount.balance), fineTarget), 2);
              if (paid > 0) {
                lordAccount.change(-paid, "governance.quoWarranto");
                postStateCash(state, paid, "governance.quoWarranto");
              }
            }
          }
        }
        // Spillover to burg.discontent (do not touch state.civilUnrest).
        for (const burg of getLiveBurgsForHolding(holding)) {
          burg.discontent = clampBurgDiscontent((burg.discontent ?? 0) + 0.08);
        }
        changed = true;
      }
    }

    // Uprising resolution: AI lords attempt response after 3 months; unresolved after 12 months triggers defection.
    const liveGov = getHoldingGovernance(holding.id);
    if (liveGov?.rebellionStage === "uprising") {
      const isPlayerHolding =
        options.playerCharacterId != null && holding.holderCharacterId === options.playerCharacterId;
      if (
        !isPlayerHolding &&
        (liveGov.uprisingMonths ?? 0) >= 3 &&
        (liveGov.uprisingMonths ?? 0) < UPRISING_DEFECTION_MONTHS
      ) {
        const holder = getCharacterById(holding.holderCharacterId);
        const compassion = holder?.personality?.compassion ?? 50;
        const boldness = holder?.personality?.boldness ?? 50;
        if (compassion >= 55) {
          concedeHoldingUprising(holding.id);
          changed = true;
          continue;
        }
        if (boldness >= 55 && holding.knightFees >= 4) {
          suppressHoldingUprising(holding.id);
          changed = true;
          continue;
        }
      }
      if ((liveGov.uprisingMonths ?? 0) >= UPRISING_DEFECTION_MONTHS) {
        resolveUprisingDefection(holding.id, { allowForeignDefection: options.allowForeignDefection });
        changed = true;
      }
    }
  }

  return changed;
}
