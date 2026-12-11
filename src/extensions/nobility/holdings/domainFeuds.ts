/**
 * Lord-initiated foreign war declarations, undeclared raids/invasions, domestic feuds (DomainFeud),
 * liege counterplay (4 tiers), diplomatic escalation, guarded border cell cession, and 3-way
 * conflictAutonomy enforcement.
 *
 * Design: docs/plan/nobility-roster-ui-and-domain-governance.md §6, §7.4, §9 decisions 7-8.
 */

import { adjustSolidarity, getSolidarity } from "@/extensions/characters/backstoryProfile";
import type { Character } from "@/extensions/characters/characterTypes";
import { isEconomyContextReady } from "@/extensions/economy/economyContext";
import { postStateCash } from "@/extensions/economy/generators/accounts";
import { nominal } from "@/extensions/economy/generators/moneyScale";
import { getRightOwnerAccount } from "@/extensions/economy/generators/rightsOwnership";
import { historyModeForcesAutonomousConflict, isPeaceMode } from "@/extensions/hostCore";
import type { Burg, State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { advanceConflictNoticeDays, getConflictAutonomy } from "@/extensions/nobility/conflictDirector";
import {
  getConflictAuthorizations,
  getCurrentDay,
  getCurrentMonth,
  getCurrentYear,
  getDomainFeuds,
  getHoldingsLedger,
  getOutlawedUntilYear,
  getRulerId,
  getWorldContext,
  hasNobilityContext,
  setConflictAuthorizations,
  setDomainFeuds,
  setOutlawedUntilYear
} from "@/extensions/nobility/nobilityContext";
import type {
  ConflictAuthorization,
  CrownInterventionStage,
  DomainFeud,
  DomainFeudMode,
  LordWarMode
} from "@/extensions/nobility/types";
import type { CasusBelliCategory } from "@/generators/warCasusBelli";
import { MEAN_DAYS_PER_MONTH } from "@/runtime/calendarDuration";
import { findLivingCharacter } from "./characterLookup";
import { applyHoldingRaidPenalty } from "./governance";
import { getHoldingCellIds } from "./governanceActions";
import type { NobleHolding } from "./types";
import {
  evaluateWarActionLegality,
  getWarProcedureRule,
  type LordWarActionKind,
  type ViolationSeverity,
  type WarActionLegality,
  type WarProcedureRule
} from "./warProcedureRules";

export interface AdjacentForeignTarget {
  stateId: number;
  stateName: string;
  relation: string;
  counterpartHoldingIds: number[];
}

export interface AdjacentDomesticTarget {
  holdingId: number;
  seatName: string;
  isOutlawed: boolean;
}

export interface AdjacentWarTargets {
  foreign: AdjacentForeignTarget[];
  domestic: AdjacentDomesticTarget[];
}

export type LiegeCounterplayOutcome = "tacit_approval" | "fined" | "outlawed" | "suppressed" | "none";

export interface LordForeignWarResult {
  ok: boolean;
  reason?: string;
  origin?: "lord_declared" | "lord_unauthorized";
  warMode?: LordWarMode;
  noticeDays: number;
  institutionalViolation: boolean;
  escalatedToFullWar: boolean;
  counterplay: LiegeCounterplayOutcome;
  plundered: number;
  finePaid: number;
}

export interface StartDomainFeudResult {
  ok: boolean;
  reason?: string;
  feud?: DomainFeud;
  counterplay: LiegeCounterplayOutcome;
  finePaid: number;
}

function getCharacterById(characterId: number | undefined): Character | undefined {
  return findLivingCharacter(characterId);
}

function getCultureBaseForState(state: State): number | undefined {
  const culture = getWorldContext().pack.cultures?.[state.culture];
  return typeof culture?.base === "number" ? culture.base : undefined;
}

function getHistoricalPeriod(): string {
  return String(getWorldContext().options?.historicalPeriod ?? "highMedieval");
}

function isHoldingOutlawed(holdingId: number): boolean {
  const until = getOutlawedUntilYear(holdingId);
  return until !== undefined && getCurrentYear() <= until;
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

/** Convenience wrapper resolving the live state's culture base and historical period. */
export function resolveWarRuleForHolding(holding: NobleHolding): WarProcedureRule | null {
  const state = getWorldContext().pack.states?.[holding.stateId];
  if (!state?.i || state.removed) return null;
  return getWarProcedureRule(state, holding, getHistoricalPeriod(), getCultureBaseForState(state));
}

/** Finds land-adjacent foreign states/holdings and domestic neighbor holdings for `holdingId`. */
export function findAdjacentWarTargets(holdingId: number): AdjacentWarTargets {
  const empty: AdjacentWarTargets = { foreign: [], domestic: [] };
  if (!hasNobilityContext()) return empty;
  const holdings = getHoldingsLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
  const holding = holdings.find(h => h.id === holdingId);
  if (!holding) return empty;

  const { pack } = getWorldContext();
  const cells = pack.cells;
  const states = pack.states ?? [];
  const ownState = states[holding.stateId];
  if (!cells?.c || !cells?.state || !ownState?.i) return empty;

  const ownCells = new Set(getHoldingCellIds(holding));
  const neighborCellIds = new Set<number>();
  for (const cellId of ownCells) {
    for (const n of cells.c[cellId] ?? []) {
      if ((cells.h?.[n] ?? 0) >= 20 && !ownCells.has(n)) neighborCellIds.add(n);
    }
  }

  const holdingsByCell = new Map<number, NobleHolding[]>();
  for (const other of holdings) {
    if (other.id === holding.id) continue;
    for (const c of getHoldingCellIds(other)) {
      const list = holdingsByCell.get(c) ?? [];
      list.push(other);
      holdingsByCell.set(c, list);
    }
  }

  const foreignMap = new Map<number, Set<number>>();
  const domesticSet = new Set<number>();

  for (const n of neighborCellIds) {
    const nStateId = cells.state[n] ?? 0;
    if (nStateId <= 0) continue;
    const nState = states[nStateId];
    if (!nState?.i || nState.removed) continue;
    if (nStateId === holding.stateId) {
      for (const other of holdingsByCell.get(n) ?? []) {
        if (other.stateId === holding.stateId) domesticSet.add(other.id);
      }
    } else {
      const set = foreignMap.get(nStateId) ?? new Set<number>();
      for (const other of holdingsByCell.get(n) ?? []) {
        if (other.stateId === nStateId) set.add(other.id);
      }
      foreignMap.set(nStateId, set);
    }
  }

  const foreign: AdjacentForeignTarget[] = [...foreignMap.entries()]
    .map(([stateId, counterpartSet]) => {
      const st = states[stateId]!;
      return {
        stateId,
        stateName: st.name || `State ${stateId}`,
        relation: String(ownState.diplomacy?.[stateId] ?? "Neutral"),
        counterpartHoldingIds: [...counterpartSet].sort((a, b) => a - b)
      };
    })
    .sort((a, b) => a.stateId - b.stateId);

  const domestic: AdjacentDomesticTarget[] = [...domesticSet]
    .sort((a, b) => a - b)
    .map(id => {
      const target = holdings.find(h => h.id === id)!;
      return {
        holdingId: id,
        seatName: target.seatName || `#${id}`,
        isOutlawed: isHoldingOutlawed(id)
      };
    });

  return { foreign, domestic };
}

function transferBetweenHoldings(
  fromHolding: NobleHolding,
  toHolding: NobleHolding,
  amount: number,
  channel: string
): number {
  if (!(amount > 0) || !isEconomyContextReady()) return 0;
  const fromAcc = getRightOwnerAccount({ kind: "holding", id: fromHolding.id }, fromHolding.stateId);
  const toAcc = getRightOwnerAccount({ kind: "holding", id: toHolding.id }, toHolding.stateId);
  if (!fromAcc || !toAcc) return 0;
  const moved = rn(Math.min(Math.max(0, fromAcc.balance), amount), 2);
  if (!(moved > 0)) return 0;
  fromAcc.change(-moved, channel);
  toAcc.change(moved, channel);
  return moved;
}

function payCrownFine(holding: NobleHolding, state: State, amount: number, channel: string): number {
  if (!(amount > 0) || !isEconomyContextReady()) return 0;
  const lordAcc = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
  if (!lordAcc) return 0;
  const paid = rn(Math.min(Math.max(0, lordAcc.balance), amount), 2);
  if (!(paid > 0)) return 0;
  lordAcc.change(-paid, channel);
  postStateCash(state, paid, channel);
  return paid;
}

/**
 * 4-tier liege counterplay for institutional war violations (§6.4 #1).
 */
function evaluateLiegeCounterplay(
  holding: NobleHolding,
  state: State,
  severity: ViolationSeverity,
  options: { targetRelation?: string; plunderAmount?: number; isFullInvasion?: boolean } = {}
): { outcome: LiegeCounterplayOutcome; finePaid: number } {
  const rulerId = getRulerId(state);
  const ruler = getCharacterById(rulerId);
  const actorId = holding.holderCharacterId;
  const honor = ruler?.personality?.honor ?? 50;
  const boldness = ruler?.personality?.boldness ?? 50;
  const solidarity = ruler && actorId !== undefined ? getSolidarity(ruler, actorId) : 0;

  // Solidarity drop on violation
  if (ruler && actorId !== undefined && ruler.i !== actorId) {
    const drop = severity === "severe" ? -25 : severity === "high" ? -18 : severity === "medium" ? -10 : -4;
    adjustSolidarity(ruler, actorId, drop);
  }

  // Tier 1: Tacit approval / retroactive pardon (weak/bellicose ruler against hostile enemy with low/medium violation).
  const hostileTarget = options.targetRelation === "Enemy" || options.targetRelation === "Rival";
  if (
    (severity === "low" || (severity === "medium" && hostileTarget)) &&
    (boldness < 40 || (boldness >= 60 && hostileTarget))
  ) {
    const royalCut = options.plunderAmount ? rn(options.plunderAmount * 0.2, 2) : 0;
    const finePaid = payCrownFine(holding, state, royalCut, "war.royalFifth");
    return { outcome: "tacit_approval", finePaid };
  }

  // Tier 4: Crown suppression / arrest on severe unauthorized full invasion dragging the realm into unwanted war.
  if (options.isFullInvasion && severity === "severe" && honor >= 60 && solidarity < 20) {
    setOutlawedUntilYear(holding.id, getCurrentYear() + 5);
    return { outcome: "suppressed", finePaid: 0 };
  }

  // Tier 3: Outlawry / Reichsacht / Forfeiture on high/severe violation by an honorable ruler.
  if ((severity === "high" || severity === "severe") && honor >= 55) {
    setOutlawedUntilYear(holding.id, getCurrentYear() + 5);
    return { outcome: "outlawed", finePaid: 0 };
  }

  // Tier 2: Cease & desist + fine (25%..50% of annual holding rent).
  const fineRate = severity === "severe" ? 0.5 : severity === "high" ? 0.4 : 0.25;
  const finePaid = payCrownFine(
    holding,
    state,
    rn(estimateHoldingAnnualRent(holding) * fineRate, 2),
    "war.violationFine"
  );
  return { outcome: "fined", finePaid };
}

/**
 * Preview legality for any of the 5 lord war action kinds (4 categories with border_raid/invasion split).
 */
export function previewLordWarAction(
  holdingId: number,
  actionKind: LordWarActionKind,
  options: { targetHoldingId?: number } = {}
): { rule: WarProcedureRule; legality: WarActionLegality } | null {
  if (!hasNobilityContext()) return null;
  const holding = getHoldingsLedger().find(h => h.id === holdingId && h.retiredYear === undefined);
  if (!holding || holding.holderKind === "crown") return null;
  const rule = resolveWarRuleForHolding(holding);
  if (!rule) return null;
  const targetIsOutlawed = options.targetHoldingId !== undefined && isHoldingOutlawed(options.targetHoldingId);
  const legality = evaluateWarActionLegality(rule, actionKind, { targetIsOutlawed });
  return { rule, legality };
}

function isConflictPeace(): boolean {
  return isPeaceMode() || getConflictAutonomy() === "peace";
}

/**
 * Executes a foreign war declaration (#17) or undeclared border raid / invasion (#18).
 */
export function executeLordForeignWarAction(
  holdingId: number,
  targetStateId: number,
  mode: LordWarMode,
  options: { targetHoldingId?: number } = {}
): LordForeignWarResult {
  const fail = (reason: string): LordForeignWarResult => ({
    ok: false,
    reason,
    noticeDays: 0,
    institutionalViolation: false,
    escalatedToFullWar: false,
    counterplay: "none",
    plundered: 0,
    finePaid: 0
  });

  if (!hasNobilityContext()) return fail("no_context");
  if (isConflictPeace()) return fail("peace");

  const holdings = getHoldingsLedger();
  const holding = holdings.find(h => h.id === holdingId && h.retiredYear === undefined);
  if (!holding || holding.holderKind === "crown") return fail("holding_not_found");
  if (holding.stateId === targetStateId) return fail("same_state");

  const { pack } = getWorldContext();
  const attackerState = pack.states?.[holding.stateId];
  const defenderState = pack.states?.[targetStateId];
  if (!attackerState?.i || attackerState.removed || !defenderState?.i || defenderState.removed) {
    return fail("invalid_state");
  }

  const rule = resolveWarRuleForHolding(holding);
  if (!rule) return fail("no_rule");

  const actionKind: LordWarActionKind =
    mode === "formal"
      ? "declare_foreign_war"
      : mode === "border_raid"
        ? "launch_border_raid"
        : "launch_undeclared_invasion";
  const legality = evaluateWarActionLegality(rule, actionKind);
  const relation = String(attackerState.diplomacy?.[targetStateId] ?? "Neutral");

  let plundered = 0;
  let targetHolding: NobleHolding | undefined;
  if (options.targetHoldingId !== undefined) {
    targetHolding = holdings.find(h => h.id === options.targetHoldingId && h.retiredYear === undefined);
  }
  if (mode === "border_raid") {
    if (targetHolding) {
      applyHoldingRaidPenalty(targetHolding.id);
      plundered = transferBetweenHoldings(
        targetHolding,
        holding,
        rn(estimateHoldingAnnualRent(targetHolding) * 0.2, 2),
        "war.borderRaidPlunder"
      );
    }
  }

  let origin: "lord_declared" | "lord_unauthorized" =
    mode === "formal" && !legality.institutionalViolation ? "lord_declared" : "lord_unauthorized";
  let counterplay: LiegeCounterplayOutcome = "none";
  let finePaid = 0;

  if (legality.institutionalViolation) {
    const cp = evaluateLiegeCounterplay(holding, attackerState, legality.violationSeverity, {
      targetRelation: relation,
      plunderAmount: plundered,
      isFullInvasion: mode === "undeclared_invasion"
    });
    counterplay = cp.outcome;
    finePaid = cp.finePaid;
    if (counterplay === "tacit_approval") {
      origin = "lord_declared";
    }
  }

  // Diplomatic escalation (§6.4 #2):
  // border_raid stays localized when target ruler is moderate (< 45 boldness) and not Ally/Friendly.
  const targetRuler = getCharacterById(getRulerId(defenderState));
  const targetBoldness = targetRuler?.personality?.boldness ?? 50;
  const breaksTruceOrAlliance = relation === "Ally" || relation === "Friendly";
  // Crown suppression (tier 4) halts the lord's invasion before it starts: no war is recorded.
  const escalatedToFullWar =
    counterplay !== "suppressed" && (mode !== "border_raid" || breaksTruceOrAlliance || targetBoldness >= 45);

  const startedAt = {
    year: getCurrentYear(),
    month: getCurrentMonth(),
    day: getCurrentDay()
  };

  if (escalatedToFullWar) {
    const attackerAuth: ConflictAuthorization = {
      origin,
      startedAt,
      actorCharacterId: holding.holderCharacterId,
      actorHoldingId: holding.id,
      warMode: mode,
      noticeRemainingDays: legality.noticeDays,
      institutionalViolation: legality.institutionalViolation && counterplay !== "tacit_approval"
    };
    // The defender answers a lord's war: neither the player nor a lord of its own declared it.
    const defenderAuth: ConflictAuthorization = {
      origin: "lord_defense",
      startedAt,
      actorHoldingId: targetHolding?.id,
      noticeRemainingDays: legality.noticeDays
    };
    setConflictAuthorizations(attackerState, {
      ...getConflictAuthorizations(attackerState),
      [targetStateId]: attackerAuth
    });
    setConflictAuthorizations(defenderState, {
      ...getConflictAuthorizations(defenderState),
      [holding.stateId]: defenderAuth
    });
    if (attackerState.diplomacy) attackerState.diplomacy[targetStateId] = "Enemy";
    if (defenderState.diplomacy) defenderState.diplomacy[holding.stateId] = "Enemy";
  }

  return {
    ok: true,
    origin,
    warMode: mode,
    noticeDays: legality.noticeDays,
    institutionalViolation: legality.institutionalViolation && counterplay !== "tacit_approval",
    escalatedToFullWar,
    counterplay,
    plundered,
    finePaid
  };
}

/**
 * Starts a domestic feud (#19 formal_feud or #20 undeclared_raid) without mutating state.diplomacy.
 */
export function startDomainFeud(
  attackerHoldingId: number,
  defenderHoldingId: number,
  mode: DomainFeudMode,
  casusBelli: CasusBelliCategory | "border_dispute" = "border_dispute"
): StartDomainFeudResult {
  const fail = (reason: string): StartDomainFeudResult => ({ ok: false, reason, counterplay: "none", finePaid: 0 });
  if (!hasNobilityContext()) return fail("no_context");
  if (isConflictPeace()) return fail("peace");
  if (attackerHoldingId === defenderHoldingId) return fail("same_holding");

  const holdings = getHoldingsLedger();
  const attacker = holdings.find(h => h.id === attackerHoldingId && h.retiredYear === undefined);
  const defender = holdings.find(h => h.id === defenderHoldingId && h.retiredYear === undefined);
  if (!attacker || !defender || attacker.holderKind === "crown" || defender.holderKind === "crown") {
    return fail("holding_not_found");
  }
  if (attacker.stateId !== defender.stateId) return fail("different_state");

  const feuds = getDomainFeuds();
  const existing = feuds.find(
    f =>
      f.resolvedYear === undefined &&
      ((f.attackerHoldingId === attacker.id && f.defenderHoldingId === defender.id) ||
        (f.attackerHoldingId === defender.id && f.defenderHoldingId === attacker.id))
  );
  if (existing) return fail("already_active");

  const rule = resolveWarRuleForHolding(attacker);
  if (!rule) return fail("no_rule");

  const actionKind: LordWarActionKind = mode === "formal_feud" ? "declare_domestic_feud" : "launch_domestic_raid";
  const targetIsOutlawed = isHoldingOutlawed(defender.id);
  const legality = evaluateWarActionLegality(rule, actionKind, { targetIsOutlawed });

  const state = getWorldContext().pack.states?.[attacker.stateId];
  let counterplay: LiegeCounterplayOutcome = "none";
  let finePaid = 0;
  let crownInterventionStage: CrownInterventionStage = "none";

  if (legality.institutionalViolation && state?.i && !state.removed) {
    const cp = evaluateLiegeCounterplay(attacker, state, legality.violationSeverity);
    counterplay = cp.outcome;
    finePaid = cp.finePaid;
    if (counterplay === "fined") crownInterventionStage = "fined";
    else if (counterplay === "outlawed") crownInterventionStage = "outlawed";
    else if (counterplay === "suppressed") crownInterventionStage = "suppressed";
  }

  let plunderTotal = 0;
  if (mode === "undeclared_raid") {
    applyHoldingRaidPenalty(defender.id);
    plunderTotal = transferBetweenHoldings(
      defender,
      attacker,
      rn(estimateHoldingAnnualRent(defender) * 0.15, 2),
      "feud.raidPlunder"
    );
  }

  const feud: DomainFeud = {
    id: `feud:${attacker.stateId}:${attacker.id}:${defender.id}:${getCurrentYear()}:${feuds.length + 1}`,
    stateId: attacker.stateId,
    attackerHoldingId: attacker.id,
    defenderHoldingId: defender.id,
    mode,
    legalStatus: legality.institutionalViolation && counterplay !== "tacit_approval" ? "violation" : "legal",
    casusBelli,
    noticeRemainingDays: legality.noticeDays,
    startedAt: {
      year: getCurrentYear(),
      month: getCurrentMonth(),
      day: getCurrentDay()
    },
    warScore: mode === "undeclared_raid" ? 15 : 0,
    plunderTotal,
    crownInterventionStage
  };

  setDomainFeuds([...feuds, feud]);
  return { ok: true, feud, counterplay, finePaid };
}

function isConnectedWithoutCell(
  cellIds: readonly number[],
  excludedCell: number,
  neighbors: readonly number[][]
): boolean {
  const remaining = cellIds.filter(c => c !== excludedCell);
  if (remaining.length <= 1) return true;
  const set = new Set(remaining);
  const visited = new Set<number>([remaining[0]!]);
  const queue = [remaining[0]!];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of neighbors[cur] ?? []) {
      if (set.has(n) && !visited.has(n)) {
        visited.add(n);
        queue.push(n);
      }
    }
  }
  return visited.size === remaining.length;
}

/**
 * Guarded border cell selection for domestic feud peace settlement (§6.5 #3, §9 decision 8):
 * - Max 25% of loser's exclusive cells (min 1 only if >= 2 cells remain, cap 3)
 * - Excludes state capital cell, holding seatBurgId cell, and articulation points that disconnect loser
 * - Only cells land-adjacent to winner's cells
 */
export function selectCedeableBorderCells(winner: NobleHolding, loser: NobleHolding): number[] {
  const { pack } = getWorldContext();
  const cells = pack.cells;
  const state = pack.states?.[loser.stateId];
  if (!cells?.c || !state?.i) return [];

  const loserCells = [...loser.cellIds];
  if (loserCells.length < 3) return []; // Must leave at least 2 cells after ceding >= 1 cell.

  const maxCede = Math.min(3, Math.max(1, Math.floor(loserCells.length * 0.25)));
  const capitalCellId = state.capital ? (pack.burgs?.[state.capital]?.cell ?? -1) : -1;
  const seatCellId = loser.seatBurgId ? (pack.burgs?.[loser.seatBurgId]?.cell ?? -1) : -1;
  const winnerCellSet = new Set(getHoldingCellIds(winner));

  const ceded: number[] = [];
  let workingLoserCells = [...loserCells];

  for (let i = 0; i < maxCede; i++) {
    if (workingLoserCells.length <= 2) break;
    const candidate = workingLoserCells.find(cellId => {
      if (cellId === capitalCellId || cellId === seatCellId) return false;
      const touchesWinner = (cells.c[cellId] ?? []).some(n => winnerCellSet.has(n));
      if (!touchesWinner) return false;
      return isConnectedWithoutCell(workingLoserCells, cellId, cells.c);
    });
    if (candidate === undefined) break;
    ceded.push(candidate);
    winnerCellSet.add(candidate);
    workingLoserCells = workingLoserCells.filter(c => c !== candidate);
  }

  return ceded;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function holdingCombatPower(holding: NobleHolding): number {
  const holder = getCharacterById(holding.holderCharacterId);
  const martial = holder?.skills?.martial ?? 50;
  return Math.max(1, holding.knightFees * 2 + getHoldingCellIds(holding).length * 3 + martial * 0.2);
}

/**
 * Advances pending conflict notices and active domestic feuds.
 */
export function tickDomainFeuds(deltaDays: number, options: { playerCharacterId?: number | null } = {}): boolean {
  if (!hasNobilityContext() || isConflictPeace()) return false;
  let changed = advanceConflictNoticeDays(deltaDays);

  const currentYear = getCurrentYear();
  // Resolved feuds are kept only while their defender may still retaliate.
  const live = getDomainFeuds();
  const feuds = live.filter(f => f.resolvedYear === undefined || currentYear - f.resolvedYear <= RETALIATION_YEARS);
  if (feuds.length !== live.length) {
    setDomainFeuds(feuds);
    changed = true;
  }
  if (!feuds.length) return changed;

  const holdings = getHoldingsLedger();
  const autonomy = getConflictAutonomy();
  const allowAiCellCession = autonomy === "autonomous" || historyModeForcesAutonomousConflict();

  for (const feud of feuds) {
    if (feud.resolvedYear !== undefined) continue;
    const attacker = holdings.find(h => h.id === feud.attackerHoldingId && h.retiredYear === undefined);
    const defender = holdings.find(h => h.id === feud.defenderHoldingId && h.retiredYear === undefined);
    if (!attacker || !defender || attacker.stateId !== defender.stateId) {
      feud.resolvedYear = currentYear;
      changed = true;
      continue;
    }

    if (feud.crownInterventionStage === "suppressed") {
      feud.resolvedYear = currentYear;
      changed = true;
      continue;
    }

    // Days of this tick left for fighting once the notice period has run out.
    let fightingDays = Math.max(0, deltaDays);
    if (feud.noticeRemainingDays > 0) {
      const consumed = Math.min(feud.noticeRemainingDays, fightingDays);
      // Saved as whole days; the epsilon keeps a month stride's fractional mean days from leaving one day.
      feud.noticeRemainingDays = Math.max(0, Math.ceil(feud.noticeRemainingDays - consumed - 1e-6));
      fightingDays -= consumed;
      changed = true;
      if (feud.noticeRemainingDays > 0 || !(fightingDays > 0)) continue;
    }
    if (!(fightingDays > 0)) continue;

    // Skirmish pressure proportional to the combat power ratio, per month of fighting: scaled by the
    // tick's days so a day-by-day run and a month stride reach the same score over the same span.
    const atkPower = holdingCombatPower(attacker);
    const defPower = holdingCombatPower(defender);
    const monthlyStep = ((atkPower - defPower) / (atkPower + defPower)) * 20 + (atkPower >= defPower ? 4 : -4);
    const step = (monthlyStep * fightingDays) / MEAN_DAYS_PER_MONTH;
    feud.warScore = Math.max(-100, Math.min(100, round4(feud.warScore + step)));
    changed = true;

    if (Math.abs(feud.warScore) >= 50) {
      const winner = feud.warScore >= 0 ? attacker : defender;
      const loser = feud.warScore >= 0 ? defender : attacker;

      // Standard settlement: Sühne reparations (money-conserving).
      const indemnity = transferBetweenHoldings(
        loser,
        winner,
        rn(estimateHoldingAnnualRent(loser) * 0.3, 2),
        "feud.reparations"
      );
      feud.plunderTotal = rn(feud.plunderTotal + indemnity, 2);

      // Guarded border cell cession only when allowed by conflictAutonomy & high warScore/outlawry.
      const playerInvolved =
        options.playerCharacterId != null &&
        (winner.holderCharacterId === options.playerCharacterId ||
          loser.holderCharacterId === options.playerCharacterId);
      const canCedeCells =
        (allowAiCellCession || playerInvolved) && (Math.abs(feud.warScore) >= 75 || isHoldingOutlawed(loser.id));

      if (canCedeCells) {
        const ceded = selectCedeableBorderCells(winner, loser);
        if (ceded.length > 0) {
          const cededSet = new Set(ceded);
          loser.cellIds = loser.cellIds.filter(c => !cededSet.has(c));
          for (const c of ceded) {
            if (!winner.cellIds.includes(c)) winner.cellIds.push(c);
          }
          // Move any burg sitting on a ceded cell.
          const { pack } = getWorldContext();
          const movedBurgs: number[] = [];
          for (const burgId of loser.burgIds) {
            const burg = pack.burgs?.[burgId] as Burg | undefined;
            if (burg && cededSet.has(burg.cell)) movedBurgs.push(burgId);
          }
          if (movedBurgs.length) {
            const movedSet = new Set(movedBurgs);
            loser.burgIds = loser.burgIds.filter(id => !movedSet.has(id));
            for (const id of movedBurgs) {
              if (!winner.burgIds.includes(id)) winner.burgIds.push(id);
            }
          }
        }
      }

      feud.resolvedYear = currentYear;
    }
  }

  return changed;
}

/** Years after a feud during which its defender may answer with a feud of its own. */
const RETALIATION_YEARS = 3;

/** True when `attackerHoldingId` was the target of a feud by `byHoldingId` that is open or recently ended. */
function wasRecentlyAttackedBy(attackerHoldingId: number, byHoldingId: number): boolean {
  const year = getCurrentYear();
  return getDomainFeuds().some(
    f =>
      f.attackerHoldingId === byHoldingId &&
      f.defenderHoldingId === attackerHoldingId &&
      (f.resolvedYear === undefined || year - f.resolvedYear <= RETALIATION_YEARS)
  );
}

/**
 * Annual AI lord war/feud decision pass respecting the 3-way conflictAutonomy contract (§7.4):
 * - peace: all AI foreign wars & domestic feuds disabled
 * - playerDirected: AI foreign wars disabled, AI->player feuds disabled, AI-vs-AI feuds allowed (no cell cession)
 * - autonomous / historyMode: AI foreign wars & domestic feuds allowed
 */
export function runAiLordWarAnnual(playerCharacterId: number | null = null): number {
  if (!hasNobilityContext() || isConflictPeace()) return 0;
  const autonomy = getConflictAutonomy();
  const isAutonomous = autonomy === "autonomous" || historyModeForcesAutonomousConflict();

  const ledger = getHoldingsLedger();
  const holdings = ledger.filter(
    h =>
      h.retiredYear === undefined &&
      h.holderKind !== "crown" &&
      (playerCharacterId === null || h.holderCharacterId !== playerCharacterId)
  );
  let started = 0;

  for (const holding of holdings) {
    const holder = getCharacterById(holding.holderCharacterId);
    const boldness = holder?.personality?.boldness ?? 50;
    const greed = holder?.personality?.greed ?? 50;
    const honor = holder?.personality?.honor ?? 50;
    if (boldness < 70 || greed < 60) continue;

    const rule = resolveWarRuleForHolding(holding);
    if (!rule) continue;
    const targets = findAdjacentWarTargets(holding.id);

    // 1. Foreign border raid / war (autonomous or history mode only).
    if (isAutonomous && targets.foreign.length > 0) {
      const hostile = targets.foreign.find(t => t.relation === "Enemy" || t.relation === "Rival");
      if (hostile && (rule.raidTolerated || rule.formalForeignPermission === "autonomous")) {
        const mode: LordWarMode = rule.raidTolerated ? "border_raid" : "formal";
        const res = executeLordForeignWarAction(holding.id, hostile.stateId, mode, {
          targetHoldingId: hostile.counterpartHoldingIds[0]
        });
        if (res.ok) {
          started += 1;
          continue;
        }
      }
    }

    // 2. Domestic feud. The player's holdings are targets too: freely when autonomous, and under
    // playerDirected only in retaliation for the player's own recent feud against this lord.
    if (targets.domestic.length > 0) {
      const candidate = targets.domestic.find(t => {
        const targetHolding = ledger.find(h => h.id === t.holdingId && h.retiredYear === undefined);
        if (!targetHolding) return false;
        if (
          !isAutonomous &&
          playerCharacterId !== null &&
          targetHolding.holderCharacterId === playerCharacterId &&
          !wasRecentlyAttackedBy(holding.id, targetHolding.id)
        ) {
          return false;
        }
        return t.isOutlawed || rule.formalDomesticPermission === "legal_with_notice";
      });
      if (candidate) {
        const mode: DomainFeudMode = honor < 35 ? "undeclared_raid" : "formal_feud";
        const res = startDomainFeud(holding.id, candidate.holdingId, mode, "border_dispute");
        if (res.ok) started += 1;
      }
    }
  }

  return started;
}
