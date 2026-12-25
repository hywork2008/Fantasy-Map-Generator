/**
 * Noble holding domain governance actions (16 medieval actions), project settlement,
 * persistent infrastructure floor composition, co-holder cost sharing, and AI lord selection.
 *
 * Design: docs/plan/nobility-roster-ui-and-domain-governance.md §4, §7.
 */

import type { Character } from "@/extensions/characters/characterTypes";
import {
  getCultivableArea,
  getFieldDrainage,
  getFloodProtection,
  getIrrigationConveyanceEfficiency,
  getIrrigationDevelopment,
  getMarketCellColumn,
  getMarkets,
  getSoilFertility,
  isEconomyContextReady,
  setCultivableArea,
  setFieldDrainage,
  setFloodProtection,
  setIrrigationConveyanceEfficiency,
  setIrrigationDevelopment,
  setSoilFertility
} from "@/extensions/economy/economyContext";
import { postBurgCash, postMarketCash, postStateCash } from "@/extensions/economy/generators/accounts";
import { drawFoodForExport, returnFoodExportToLedger } from "@/extensions/economy/generators/foodCoLoad";
import { trackGranary } from "@/extensions/economy/generators/granaryMoves";
import type { FoodLedger, Market } from "@/extensions/economy/generators/marketTypes";
import { nominal } from "@/extensions/economy/generators/moneyScale";
import { getRightOwnerAccount } from "@/extensions/economy/generators/rightsOwnership";
import {
  creditRuralHouseholdWealth,
  debitRuralHouseholdWealth
} from "@/extensions/economy/generators/ruralHouseholdWealth";
import { getTradeableStapleCropUnits } from "@/extensions/economy/generators/stapleCropInventory";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import {
  ensureHoldingGovernance,
  getCurrentMonth,
  getCurrentYear,
  getHoldingGovernance,
  getHoldingsLedger,
  getWorldContext,
  hasNobilityContext,
  setHoldingGovernance
} from "@/extensions/nobility/nobilityContext";
import { harvestForestStock } from "@/generators/forestStock";
import { findLivingCharacter } from "./characterLookup";
import { getHolderGovernanceModifiers } from "./governance";
import type {
  DisasterStageLike,
  ForestAccessPolicy,
  GovernanceActionId,
  HoldingCellInfrastructureFloor,
  HoldingProject,
  JusticePolicy,
  NobleHoldingGovernanceState
} from "./governanceTypes";
import { createDefaultHoldingGovernanceState } from "./governanceTypes";
import type { NobleHolding } from "./types";

export type GovernanceActionCategory =
  | "disaster_public"
  | "reclamation"
  | "economic_privilege"
  | "tax_labor_forest"
  | "security_justice";

export type GovernanceLaborMode = "paid" | "corvee";

export interface GovernanceActionOptions {
  laborMode?: GovernanceLaborMode;
  targetCellId?: number;
  targetBurgId?: number;
  requestCoHolderContribution?: boolean;
  /** For granary_relief: "stockpile" buys grain into reserve; "release" distributes during crisis. */
  granaryMode?: "stockpile" | "release";
  /** For grant_market_charter: true grants a broader autonomy charter. */
  autonomyCharter?: boolean;
  /** For set_banality_mill: 0.042 | 0.0625 | 0.083 (null resets to world default). */
  millMultureOverride?: number | null;
  /** For set_rent_and_remission: delta in [-0.08, 0.12] or 1-year famine remission. */
  customaryRentDelta?: number;
  remission?: boolean;
  /** For set_corvee_commutation: 0..4. */
  burdenCorvee?: 0 | 1 | 2 | 3 | 4;
  /** For set_forest_policy. */
  forestAccessPolicy?: ForestAccessPolicy;
  /** For set_manorial_justice. */
  justicePolicy?: JusticePolicy;
}

export interface GovernanceActionPreview {
  actionId: GovernanceActionId;
  category: GovernanceActionCategory;
  canExecute: boolean;
  reason?: string;
  supportsLaborMode: boolean;
  laborMode: GovernanceLaborMode;
  durationMonths: number;
  estimatedCost: number;
  lordBalance: number;
  targetCellId?: number;
  targetBurgId?: number;
  coHolderCount: number;
  opinionDelta: number;
  trustDelta: number;
  unrestDelta: number;
  cooldownMonths: number;
}

export interface GovernanceActionResult {
  ok: boolean;
  actionId: GovernanceActionId;
  holdingId: number;
  message: string;
  spent: number;
  coHolderContributed: number;
  projectStarted?: HoldingProject;
}

export interface CoHolderShare {
  holding: NobleHolding;
  basisPoints: number;
}

export const MILL_MULTURE_PRESETS = {
  lenient: 0.042,
  customary: 0.0625,
  heavy: 0.083
} as const;

/** Customary bounds of a lord's rent revision (§4 #12). */
const RENT_BAND_MIN = 0.04;
const RENT_BAND_MAX = 0.35;
/** Infrastructure caps reached by completed projects (see completeProject). */
const FLOOD_PROTECTION_CAP = 0.85;
const DEVELOPMENT_CAP = 1;
/** Remission may be granted again only after this many years have passed since the last one. */
const REMISSION_INTERVAL_YEARS = 2;
/** Personality thresholds: unmaterialized lords sit at 50 and must read as neutral. */
const COMPASSIONATE = 60;
const HONORABLE = 65;
/** A neutral lord invests in peacetime about one year in this many. */
const NEUTRAL_INVESTMENT_PERIOD_YEARS = 3;

const INFRASTRUCTURE_ACTIONS = new Set<GovernanceActionId>([
  "build_levee",
  "build_irrigation",
  "dig_drainage",
  "urban_sanitation_roads"
]);

const ACTION_CATEGORIES: Readonly<Record<GovernanceActionId, GovernanceActionCategory>> = {
  build_levee: "disaster_public",
  build_irrigation: "disaster_public",
  dig_drainage: "disaster_public",
  granary_relief: "disaster_public",
  urban_sanitation_roads: "disaster_public",
  chartered_assart: "reclamation",
  forced_reclamation: "reclamation",
  agtech_patronage: "reclamation",
  grant_market_charter: "economic_privilege",
  set_banality_mill: "economic_privilege",
  levy_extra_tallage: "economic_privilege",
  set_rent_and_remission: "tax_labor_forest",
  set_corvee_commutation: "tax_labor_forest",
  set_forest_policy: "tax_labor_forest",
  patrol_and_fortify: "security_justice",
  set_manorial_justice: "security_justice"
};

const ACTION_SUPPORTS_LABOR_MODE = new Set<GovernanceActionId>([
  "build_levee",
  "build_irrigation",
  "dig_drainage",
  "urban_sanitation_roads"
]);

let ledgerSnapshot: { holdings: NobleHolding[]; byId: Map<number, NobleHolding> } | null = null;

/** The live ledger, or the snapshot taken for the pass in progress. */
function readLedger(): NobleHolding[] {
  return ledgerSnapshot?.holdings ?? getHoldingsLedger();
}

function findActiveHolding(holdingId: number): NobleHolding | undefined {
  const holding = ledgerSnapshot
    ? ledgerSnapshot.byId.get(holdingId)
    : getHoldingsLedger().find(h => h.id === holdingId);
  return holding && holding.retiredYear === undefined ? holding : undefined;
}

/**
 * Runs `pass` against one ledger read. `getHoldingsLedger()` re-derives every holder from the
 * roster, and an annual pass previews and executes several actions per holding; reading it once
 * keeps the pass linear in the number of holdings. Actions never add or retire holdings.
 */
export function withLedgerSnapshot<T>(pass: () => T): T {
  if (ledgerSnapshot) return pass();
  const holdings = getHoldingsLedger();
  ledgerSnapshot = { holdings, byId: new Map(holdings.map(h => [h.id, h])) };
  try {
    return pass();
  } finally {
    ledgerSnapshot = null;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function ordinalMonth(year: number, month: number): number {
  return year * 12 + month;
}

/** Every cell a holding owns exclusively or holds a fractional share in. */
export function getHoldingCellIds(holding: NobleHolding): number[] {
  const seen = new Set<number>();
  const result: number[] = [];
  for (const cellId of holding.cellIds) {
    if (!seen.has(cellId)) {
      seen.add(cellId);
      result.push(cellId);
    }
  }
  for (const share of holding.shares ?? []) {
    if (share.basisPoints > 0 && !seen.has(share.cellId)) {
      seen.add(share.cellId);
      result.push(share.cellId);
    }
  }
  return result;
}

function getHoldingShareOnCell(holding: NobleHolding, cellId: number): number {
  if (holding.cellIds.includes(cellId)) return 10_000;
  return holding.shares?.find(s => s.cellId === cellId)?.basisPoints ?? 0;
}

/** Other active non-crown holdings that share ownership of `cellId`. */
export function getCellCoHolders(holdingId: number, cellId: number): CoHolderShare[] {
  const ledger = readLedger();
  const coHolders: CoHolderShare[] = [];
  for (const other of ledger) {
    if (other.id === holdingId || other.retiredYear !== undefined || other.holderKind === "crown") continue;
    const bp = getHoldingShareOnCell(other, cellId);
    if (bp > 0) coHolders.push({ holding: other, basisPoints: bp });
  }
  return coHolders.sort((a, b) => b.basisPoints - a.basisPoints || a.holding.id - b.holding.id);
}

/** Effective rent share for a holding, factoring customaryRentDelta, remission, corvee, and rebellion collection. */
export function getHoldingEffectiveRentRate(holdingId: number, baseShare: number, currentYear: number): number {
  if (!(baseShare > 0)) return 0;
  const gov = getHoldingGovernance(holdingId);
  if (!gov) return baseShare;
  if (gov.rebellionStage === "uprising") return 0;
  // The customary band (0.04..0.35, §4 #12) only bounds the lord's own revision: a world rent share
  // set outside it (`lordsRentIncomeShare`, 0..0.5) is kept as the unrevised rate.
  const rate0 = baseShare + gov.customaryRentDelta;
  let rate =
    gov.customaryRentDelta === 0
      ? baseShare
      : clamp(rate0, Math.min(baseShare, RENT_BAND_MIN), Math.max(baseShare, RENT_BAND_MAX));
  if (gov.rentRemissionUntilYear !== undefined && currentYear <= gov.rentRemissionUntilYear) {
    rate *= 0.5;
  }
  // Heavy corvee boosts demesne return slightly (+10% at 3, +20% at 4) per §4.4 #13.
  if (gov.burdenCorvee === 3) rate *= 1.1;
  else if (gov.burdenCorvee === 4) rate *= 1.2;
  // Unpaid rent under rebellion stages stays in the rural household purse (§5.1).
  const collectionFactor =
    gov.rebellionStage === "taxRefusal"
      ? 0.5
      : gov.rebellionStage === "evasion"
        ? 0.85
        : gov.rebellionStage === "grumbling"
          ? 0.95
          : 1;
  rate *= collectionFactor;
  return rn(clamp(rate, 0, Math.max(RENT_BAND_MAX, baseShare) * 1.2), 4);
}

/** Effective mill multure share for a holding, falling back to the world default (0 during taxRefusal/uprising). */
export function getHoldingMillMultureShare(holdingId: number, baseShare: number): number {
  const gov = getHoldingGovernance(holdingId);
  if (!gov) return baseShare;
  if (gov.rebellionStage === "taxRefusal" || gov.rebellionStage === "uprising") return 0;
  if (gov.millMultureOverride === null) return baseShare;
  return clamp(gov.millMultureOverride, 0.01, 0.25);
}

function getHolderCharacter(holding: NobleHolding): Character | undefined {
  return findLivingCharacter(holding.holderCharacterId);
}

function getDisasterStageForHolding(holding: NobleHolding): DisasterStageLike {
  const state = getWorldContext().pack.states?.[holding.stateId];
  return ((state as { droughtStage?: DisasterStageLike } | undefined)?.droughtStage ?? "calm") as DisasterStageLike;
}

function findMarketForCell(cellId: number): Market | undefined {
  if (!isEconomyContextReady()) return undefined;
  const column = getMarketCellColumn();
  const marketId = column[cellId];
  if (!marketId) return undefined;
  return getMarkets().find(m => m.i === marketId);
}

function findPrimaryMarketForHolding(holding: NobleHolding): Market | undefined {
  if (!isEconomyContextReady()) return undefined;
  for (const burgId of holding.burgIds) {
    const burg = getWorldContext().pack.burgs?.[burgId] as Burg | undefined;
    if (burg?.i && !burg.removed && burg.market) {
      const market = getMarkets().find(m => m.i === burg.market);
      if (market) return market;
    }
  }
  for (const cellId of getHoldingCellIds(holding)) {
    const market = findMarketForCell(cellId);
    if (market) return market;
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

function pickTargetCell(
  holding: NobleHolding,
  actionId: GovernanceActionId,
  preferredCellId?: number
): number | undefined {
  const cellIds = getHoldingCellIds(holding);
  if (!cellIds.length) return undefined;
  if (preferredCellId !== undefined && cellIds.includes(preferredCellId)) return preferredCellId;
  const { pack } = getWorldContext();
  const cells = pack.cells;
  const headroom = getCellHeadroom(holding, actionId);
  if (headroom) {
    // Most room left first, then the most populous cell: repeat investments spread over the holding
    // instead of piling onto its first cell.
    const ranked = cellIds
      .filter(c => actionId !== "build_levee" || (cells.fl?.[c] ?? 0) > 0 || (cells.r?.[c] ?? 0) > 0)
      .map(c => ({ c, room: headroom(c) }))
      .filter(e => e.room > 1e-6)
      .sort((a, b) => b.room - a.room || (cells.pop?.[b.c] ?? 0) - (cells.pop?.[a.c] ?? 0) || a.c - b.c);
    if (ranked[0]) return ranked[0].c;
    if (actionId === "build_levee") {
      return cellIds.find(c => (cells.fl?.[c] ?? 0) > 0 || (cells.r?.[c] ?? 0) > 0) ?? cellIds[0];
    }
    return cellIds[0];
  }
  if (actionId === "chartered_assart" || actionId === "forced_reclamation") {
    const minForest = actionId === "chartered_assart" ? 0.25 : 0.2;
    const forested = cellIds
      .filter(c => (cells.forestStock?.[c] ?? cells.forestCover?.[c] ?? 0) >= minForest)
      .sort(
        (a, b) =>
          (cells.forestStock?.[b] ?? cells.forestCover?.[b] ?? 0) -
            (cells.forestStock?.[a] ?? cells.forestCover?.[a] ?? 0) || a - b
      );
    return forested[0] ?? cellIds[0];
  }
  if (actionId === "urban_sanitation_roads" || actionId === "grant_market_charter") {
    const burg = getLiveBurgsForHolding(holding)[0];
    return burg?.cell ?? cellIds[0];
  }
  return cellIds[0];
}

/**
 * Room left on a cell for a cell-improving action, or null when the action does not improve cells.
 * Reads the holding's recorded floors and the live economy column, like completeProject.
 */
function getCellHeadroom(holding: NobleHolding, actionId: GovernanceActionId): ((cellId: number) => number) | null {
  const floors = getHoldingGovernance(holding.id)?.cellInfrastructureFloors;
  const ready = isEconomyContextReady();
  const floor = (cellId: number) => floors?.[String(cellId)];
  switch (actionId) {
    case "build_levee": {
      const live = ready ? getFloodProtection() : undefined;
      return c => FLOOD_PROTECTION_CAP - Math.max(floor(c)?.floodProtection ?? 0, live?.[c] ?? 0);
    }
    case "build_irrigation": {
      const live = ready ? getIrrigationDevelopment() : undefined;
      return c => DEVELOPMENT_CAP - Math.max(floor(c)?.irrigationDevelopment ?? 0, live?.[c] ?? 0);
    }
    case "dig_drainage": {
      const live = ready ? getFieldDrainage() : undefined;
      return c => DEVELOPMENT_CAP - Math.max(floor(c)?.fieldDrainage ?? 0, live?.[c] ?? 0);
    }
    default:
      return null;
  }
}

function pickTargetBurg(holding: NobleHolding, preferredBurgId?: number): Burg | undefined {
  const burgs = getLiveBurgsForHolding(holding);
  if (!burgs.length) return undefined;
  if (preferredBurgId !== undefined) {
    const match = burgs.find(b => b.i === preferredBurgId);
    if (match) return match;
  }
  return burgs[0];
}

function estimateCellScale(cellId: number | undefined): number {
  if (cellId === undefined) return 1;
  const pop = Math.max(0, getWorldContext().pack.cells.pop?.[cellId] ?? 1);
  // Standard cell around pop=2..4 scales gently in [0.75, 2.5].
  return clamp(0.65 + pop * 0.15, 0.75, 2.5);
}

function scaleActionCost(baseCost: number, holding: NobleHolding, targetCellId?: number): number {
  if (!(baseCost > 0)) return 0;
  const holder = getHolderCharacter(holding);
  const { projectCostMultiplier } = getHolderGovernanceModifiers(holder);
  const cellScale = estimateCellScale(targetCellId);
  const moneyScale = isEconomyContextReady() ? nominal(1) : 1;
  return rn(Math.max(1, baseCost * cellScale * projectCostMultiplier * moneyScale), 2);
}

function estimateHoldingAnnualRent(holding: NobleHolding): number {
  const cellIds = getHoldingCellIds(holding);
  let popSum = 0;
  const { pack } = getWorldContext();
  for (const cellId of cellIds) {
    const bp = getHoldingShareOnCell(holding, cellId);
    popSum += Math.max(0, pack.cells.pop?.[cellId] ?? 0) * (bp / 10_000);
  }
  const moneyScale = isEconomyContextReady() ? nominal(1) : 1;
  return rn(Math.max(10 * moneyScale, popSum * 6 * moneyScale), 2);
}

function getBaseCostAndDuration(
  actionId: GovernanceActionId,
  laborMode: GovernanceLaborMode,
  options: GovernanceActionOptions
): { baseCost: number; durationMonths: number; cooldownMonths: number } {
  switch (actionId) {
    case "build_levee":
      return { baseCost: laborMode === "corvee" ? 10 : 35, durationMonths: 6, cooldownMonths: 0 };
    case "build_irrigation":
      return { baseCost: laborMode === "corvee" ? 9 : 30, durationMonths: 6, cooldownMonths: 0 };
    case "dig_drainage":
      return { baseCost: laborMode === "corvee" ? 7 : 24, durationMonths: 4, cooldownMonths: 0 };
    case "granary_relief":
      return { baseCost: options.granaryMode === "release" ? 0 : 18, durationMonths: 0, cooldownMonths: 0 };
    case "urban_sanitation_roads":
      return { baseCost: laborMode === "corvee" ? 8 : 28, durationMonths: 4, cooldownMonths: 0 };
    case "chartered_assart":
      return { baseCost: 20, durationMonths: 12, cooldownMonths: 0 };
    case "forced_reclamation":
      return { baseCost: 6, durationMonths: 9, cooldownMonths: 0 };
    case "agtech_patronage":
      return { baseCost: 22, durationMonths: 3, cooldownMonths: 0 };
    case "grant_market_charter":
      return { baseCost: options.autonomyCharter ? 30 : 20, durationMonths: 3, cooldownMonths: 60 };
    case "set_banality_mill":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 12 };
    case "levy_extra_tallage":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 24 };
    case "set_rent_and_remission":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 0 };
    case "set_corvee_commutation":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 0 };
    case "set_forest_policy":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 0 };
    case "patrol_and_fortify":
      return { baseCost: 18, durationMonths: 3, cooldownMonths: 12 };
    case "set_manorial_justice":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 12 };
  }
}

function getSentimentDeltas(
  actionId: GovernanceActionId,
  holding: NobleHolding,
  laborMode: GovernanceLaborMode,
  options: GovernanceActionOptions,
  targetCellId?: number
): { opinionDelta: number; trustDelta: number; unrestDelta: number } {
  const holder = getHolderCharacter(holding);
  const { opinionGainMultiplier } = getHolderGovernanceModifiers(holder);
  const scaleGain = (delta: number) => (delta > 0 ? rn(delta * opinionGainMultiplier, 2) : delta);

  switch (actionId) {
    case "build_levee": {
      if (laborMode === "corvee") {
        const hasFloodRisk = targetCellId !== undefined && (getWorldContext().pack.cells.fl?.[targetCellId] ?? 0) > 0;
        return {
          opinionDelta: hasFloodRisk ? -2 : -4,
          trustDelta: 2,
          unrestDelta: hasFloodRisk ? 1.5 : 3
        };
      }
      return { opinionDelta: scaleGain(10), trustDelta: 6, unrestDelta: -4 };
    }
    case "build_irrigation":
      return laborMode === "corvee"
        ? { opinionDelta: -5, trustDelta: 1, unrestDelta: 4 }
        : { opinionDelta: scaleGain(8), trustDelta: 5, unrestDelta: -3 };
    case "dig_drainage":
      return laborMode === "corvee"
        ? { opinionDelta: -4, trustDelta: 1, unrestDelta: 3 }
        : { opinionDelta: scaleGain(7), trustDelta: 4, unrestDelta: -2 };
    case "granary_relief":
      return options.granaryMode === "release"
        ? { opinionDelta: scaleGain(22), trustDelta: 14, unrestDelta: -15 }
        : { opinionDelta: 0, trustDelta: 2, unrestDelta: 0 };
    case "urban_sanitation_roads":
      return laborMode === "corvee"
        ? { opinionDelta: -5, trustDelta: 0, unrestDelta: 4 }
        : { opinionDelta: scaleGain(9), trustDelta: 5, unrestDelta: -4 };
    case "chartered_assart":
      return { opinionDelta: scaleGain(15), trustDelta: 10, unrestDelta: -8 };
    case "forced_reclamation":
      return { opinionDelta: -14, trustDelta: -8, unrestDelta: 12 };
    case "agtech_patronage":
      return { opinionDelta: scaleGain(8), trustDelta: 5, unrestDelta: -3 };
    case "grant_market_charter":
      return options.autonomyCharter
        ? { opinionDelta: scaleGain(20), trustDelta: 12, unrestDelta: -12 }
        : { opinionDelta: scaleGain(10), trustDelta: 6, unrestDelta: -5 };
    case "set_banality_mill":
      return { opinionDelta: 0, trustDelta: 0, unrestDelta: 0 };
    case "levy_extra_tallage":
      return holding.frontier
        ? { opinionDelta: -8, trustDelta: -3, unrestDelta: 6 }
        : { opinionDelta: -18, trustDelta: -12, unrestDelta: 15 };
    case "set_rent_and_remission":
      return options.remission
        ? { opinionDelta: scaleGain(18), trustDelta: 10, unrestDelta: -14 }
        : { opinionDelta: 0, trustDelta: 0, unrestDelta: 0 };
    case "set_corvee_commutation":
    case "set_forest_policy":
    case "set_manorial_justice":
      return { opinionDelta: 0, trustDelta: 0, unrestDelta: 0 };
    case "patrol_and_fortify":
      return { opinionDelta: scaleGain(10), trustDelta: 8, unrestDelta: -6 };
  }
}

function getLordBalance(holding: NobleHolding): number {
  if (!isEconomyContextReady()) return 0;
  const account = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
  return account?.balance ?? 0;
}

/** Preview cost, eligibility, duration, and expected sentiment deltas for a governance action. */
export function previewGovernanceAction(
  holdingId: number,
  actionId: GovernanceActionId,
  options: GovernanceActionOptions = {}
): GovernanceActionPreview | null {
  if (!hasNobilityContext()) return null;
  const holding = findActiveHolding(holdingId);
  if (!holding || holding.holderKind === "crown") return null;

  // A preview must not write: read the stored state, or the defaults a first action would create.
  const gov = getHoldingGovernance(holding.id) ?? createDefaultHoldingGovernanceState(holding.id);
  const currentYear = getCurrentYear();
  const currentMonth = getCurrentMonth();
  const nowOrdinal = ordinalMonth(currentYear, currentMonth);
  const supportsLaborMode = ACTION_SUPPORTS_LABOR_MODE.has(actionId);
  const laborMode: GovernanceLaborMode =
    actionId === "forced_reclamation"
      ? "corvee"
      : supportsLaborMode && options.laborMode === "corvee"
        ? "corvee"
        : "paid";

  const targetCellId = pickTargetCell(holding, actionId, options.targetCellId);
  const targetBurg = pickTargetBurg(holding, options.targetBurgId);
  const {
    baseCost,
    durationMonths: rawDurationMonths,
    cooldownMonths
  } = getBaseCostAndDuration(actionId, laborMode, options);
  const durationMonths =
    rawDurationMonths > 0 && gov.rebellionStage === "grumbling" && laborMode === "corvee"
      ? Math.ceil(rawDurationMonths * 1.25)
      : rawDurationMonths;
  const estimatedCost = scaleActionCost(baseCost, holding, targetCellId);
  const lordBalance = getLordBalance(holding);
  const coHolderCount =
    INFRASTRUCTURE_ACTIONS.has(actionId) && targetCellId !== undefined
      ? getCellCoHolders(holding.id, targetCellId).length
      : 0;
  const sentiment = getSentimentDeltas(actionId, holding, laborMode, options, targetCellId);

  let canExecute = true;
  let reason: string | undefined;

  if (gov.rebellionStage === "uprising") {
    canExecute = false;
    reason = "uprising_active";
  }

  if (
    canExecute &&
    (gov.rebellionStage === "evasion" || gov.rebellionStage === "taxRefusal") &&
    (laborMode === "corvee" || actionId === "chartered_assart" || actionId === "forced_reclamation")
  ) {
    canExecute = false;
    reason = "rebellion_blocked";
  }

  if (canExecute && gov.charterLockedUntilYear !== undefined && currentYear <= gov.charterLockedUntilYear) {
    const revokingCorvee = actionId === "set_corvee_commutation" && (options.burdenCorvee ?? 2) > 0;
    const revokingRent =
      actionId === "set_rent_and_remission" && !options.remission && (options.customaryRentDelta ?? 0) > -0.04;
    const revokingJustice = actionId === "set_manorial_justice" && options.justicePolicy !== "fair";
    if (revokingCorvee || revokingRent || revokingJustice) {
      canExecute = false;
      reason = "charter_locked";
    }
  }

  const cooldownUntil = gov.cooldownUntilMonth[actionId];
  if (cooldownUntil !== undefined && nowOrdinal < cooldownUntil) {
    canExecute = false;
    reason = "cooldown";
  }

  if (canExecute && laborMode === "corvee" && gov.burdenCorvee === 0) {
    canExecute = false;
    reason = "corvee_commuted";
  }

  if (canExecute && targetCellId === undefined && getHoldingCellIds(holding).length === 0) {
    canExecute = false;
    reason = "no_cells";
  }

  if (canExecute && (actionId === "urban_sanitation_roads" || actionId === "grant_market_charter") && !targetBurg) {
    canExecute = false;
    reason = "no_burg";
  }

  if (canExecute && actionId === "build_levee" && targetCellId !== undefined) {
    const cells = getWorldContext().pack.cells;
    const hasWater = (cells.fl?.[targetCellId] ?? 0) > 0 || (cells.r?.[targetCellId] ?? 0) > 0;
    if (!hasWater) {
      canExecute = false;
      reason = "no_river";
    }
  }

  if (
    canExecute &&
    (actionId === "chartered_assart" || actionId === "forced_reclamation") &&
    targetCellId !== undefined
  ) {
    const cells = getWorldContext().pack.cells;
    const forest = cells.forestStock?.[targetCellId] ?? cells.forestCover?.[targetCellId] ?? 0;
    const minForest = actionId === "chartered_assart" ? 0.25 : 0.2;
    if (forest < minForest) {
      canExecute = false;
      reason = "insufficient_forest";
    }
  }

  if (canExecute && targetCellId !== undefined) {
    const headroom = getCellHeadroom(holding, actionId);
    if (headroom && headroom(targetCellId) <= 1e-6) {
      canExecute = false;
      reason = "fully_developed";
    }
  }

  if (canExecute && actionId === "set_rent_and_remission" && options.remission) {
    if (
      gov.rentRemissionUntilYear !== undefined &&
      currentYear - gov.rentRemissionUntilYear < REMISSION_INTERVAL_YEARS
    ) {
      canExecute = false;
      reason = "remission_recent";
    } else if (getDisasterStageForHolding(holding) === "calm") {
      canExecute = false;
      reason = "no_crisis";
    }
  }

  if (canExecute && actionId === "granary_relief" && isEconomyContextReady()) {
    const market = findPrimaryMarketForHolding(holding);
    if (!market?.foodLedger || !market.marketTreasury) {
      canExecute = false;
      reason = "no_market";
    }
  }

  if (canExecute && actionId === "granary_relief" && options.granaryMode === "release") {
    const stage = getDisasterStageForHolding(holding);
    if (getGranaryReserveUnits(gov) <= 0) {
      canExecute = false;
      reason = "empty_granary";
    } else if (stage === "calm") {
      canExecute = false;
      reason = "no_crisis";
    }
  }

  if (canExecute && durationMonths > 0) {
    const duplicate = gov.activeProjects.some(
      p => p.actionId === actionId && (p.targetCellId === targetCellId || p.targetBurgId === targetBurg?.i)
    );
    if (duplicate) {
      canExecute = false;
      reason = "project_in_progress";
    }
  }

  if (canExecute && estimatedCost > 0 && isEconomyContextReady() && lordBalance < estimatedCost) {
    canExecute = false;
    reason = "insufficient_funds";
  }

  return {
    actionId,
    category: ACTION_CATEGORIES[actionId],
    canExecute,
    reason,
    supportsLaborMode,
    laborMode,
    durationMonths,
    estimatedCost,
    lordBalance,
    targetCellId,
    targetBurgId: targetBurg?.i,
    coHolderCount,
    ...sentiment,
    cooldownMonths
  };
}

function decideCoHolderContribution(coHolding: NobleHolding, contribution: number): boolean {
  if (!(contribution > 0) || !isEconomyContextReady()) return false;
  const account = getRightOwnerAccount({ kind: "holding", id: coHolding.id }, coHolding.stateId);
  if (!account || account.balance < contribution * 1.25) return false;
  const character = getHolderCharacter(coHolding);
  const compassion = character?.personality?.compassion ?? 50;
  const greed = character?.personality?.greed ?? 50;
  const honor = character?.personality?.honor ?? 50;
  const score = compassion * 0.5 + honor * 0.35 - greed * 0.55;
  return score >= 5;
}

function transferLordExpense(
  holding: NobleHolding,
  amount: number,
  channel: string,
  destination: "rural" | "market" | "burg" | "state",
  targetCellId?: number,
  targetBurg?: Burg
): number {
  if (!(amount > 0) || !isEconomyContextReady()) return 0;
  const account = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
  if (!account) return 0;
  const paid = rn(Math.min(Math.max(0, account.balance), amount), 2);
  if (!(paid > 0)) return 0;

  const market =
    (targetCellId !== undefined ? findMarketForCell(targetCellId) : undefined) ?? findPrimaryMarketForHolding(holding);
  const state = getWorldContext().pack.states?.[holding.stateId];

  if (destination === "rural" && market?.foodLedger) {
    account.change(-paid, channel);
    creditRuralHouseholdWealth(market, paid, channel);
    return paid;
  }
  if (destination === "burg" && targetBurg) {
    account.change(-paid, channel);
    postBurgCash(targetBurg, paid, channel);
    return paid;
  }
  if (destination === "state" && state?.i && !state.removed) {
    account.change(-paid, channel);
    postStateCash(state, paid, channel);
    return paid;
  }
  if (market?.marketTreasury) {
    account.change(-paid, channel);
    postMarketCash(market.marketTreasury, paid, channel);
    return paid;
  }
  if (state?.i && !state.removed) {
    account.change(-paid, channel);
    postStateCash(state, paid, channel);
    return paid;
  }
  return 0;
}

/** Fallback price per staple wain bought into a lord's granary when the market's stock has no cost yet. */
const GRANARY_FALLBACK_UNIT_PRICE = 0.6;
/** Key of an aggregate-only Food Ledger's grain, which has no crop identity. */
const AGGREGATE_GRAIN_KEY = "0";

/** Staple wains physically held in the lord's granary. A legacy count without lots holds no grain. */
export function getGranaryReserveUnits(gov: Pick<NobleHoldingGovernanceState, "granaryReserveByGood">): number {
  let total = 0;
  for (const units of Object.values(gov.granaryReserveByGood ?? {})) total += Math.max(0, units);
  return rn(total, 2);
}

function hasCropLots(ledger: FoodLedger): boolean {
  return !!ledger.stapleCropInventories && Object.keys(ledger.stapleCropInventories).length > 0;
}

/**
 * Buys up to `budget` of staple grain out of the holding's market granary into the lord's reserve.
 * The grain is drawn from the market's tradeable stock (crop by crop, keeping each crop's identity)
 * and the lord pays the market treasury for exactly what was drawn.
 */
function purchaseGranaryGrain(
  holding: NobleHolding,
  budget: number
): { units: number; paid: number; unitCost: number; byGood: Record<string, number> } {
  const none = { units: 0, paid: 0, unitCost: 0, byGood: {} };
  if (!(budget > 0) || !isEconomyContextReady()) return none;
  const market = findPrimaryMarketForHolding(holding);
  const ledger = market?.foodLedger;
  const treasury = market?.marketTreasury;
  const account = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
  if (!ledger || !treasury || !account) return none;
  const affordable = rn(Math.min(budget, Math.max(0, account.balance)), 2);
  if (!(affordable > 0)) return none;
  const price = Math.max(nominal(GRANARY_FALLBACK_UNIT_PRICE), ledger.foodStockAge0UnitCost || 0, 0.01);
  const wanted = rn(affordable / price, 2);

  const byGood: Record<string, number> = {};
  let units = 0;
  trackGranary(ledger, "governance.granary.stockpile", () => {
    const goodIds = hasCropLots(ledger)
      ? Object.keys(ledger.stapleCropInventories ?? {})
          .map(Number)
          .sort(
            (a, b) =>
              (getTradeableStapleCropUnits(ledger, b) ?? 0) - (getTradeableStapleCropUnits(ledger, a) ?? 0) || a - b
          )
      : [Number(AGGREGATE_GRAIN_KEY)];
    for (const goodId of goodIds) {
      const remaining = rn(wanted - units, 2);
      if (!(remaining > 0)) break;
      const drawn = drawFoodForExport(ledger, goodId, remaining);
      if (!(drawn.units > 0)) continue;
      byGood[String(goodId)] = rn((byGood[String(goodId)] ?? 0) + drawn.units, 2);
      units = rn(units + drawn.units, 2);
    }
  });
  if (!(units > 0)) return none;
  const paid = rn(Math.min(affordable, units * price), 2);
  account.change(-paid, "governance.granary_relief");
  postMarketCash(treasury, paid, "governance.granary_relief");
  return { units, paid, unitCost: rn(price, 2), byGood };
}

function addGranaryReserve(
  gov: NobleHoldingGovernanceState,
  byGood: Readonly<Record<string, number>>,
  unitCost: number
): NobleHoldingGovernanceState {
  const before = getGranaryReserveUnits(gov);
  const reserve: Record<string, number> = { ...(gov.granaryReserveByGood ?? {}) };
  let added = 0;
  for (const [key, units] of Object.entries(byGood)) {
    if (!(units > 0)) continue;
    reserve[key] = rn((reserve[key] ?? 0) + units, 2);
    added += units;
  }
  const total = rn(before + added, 2);
  const previousCost = gov.granaryReserveUnitCost ?? unitCost;
  return {
    ...gov,
    granaryReserveByGood: reserve,
    granaryReserveWains: total,
    granaryReserveUnitCost: total > 0 ? rn((before * previousCost + added * unitCost) / total, 2) : 0
  };
}

/**
 * Returns `share` of the lord's reserve to the holding's market granary as relief. Grain goes back
 * as the crop it was bought as; aggregate grain lands in the largest crop lot once the market keeps lots.
 */
export function releaseGranaryReserve(
  holding: NobleHolding,
  gov: NobleHoldingGovernanceState,
  share: number
): NobleHoldingGovernanceState {
  const market = findPrimaryMarketForHolding(holding);
  const ledger = market?.foodLedger;
  const reserve: Record<string, number> = { ...(gov.granaryReserveByGood ?? {}) };
  if (!ledger) return gov;
  const unitCost = gov.granaryReserveUnitCost ?? 0;
  trackGranary(ledger, "governance.granary.release", () => {
    const largestCrop = hasCropLots(ledger)
      ? Object.entries(ledger.stapleCropInventories ?? {})
          .map(([id, inventory]) => ({
            id: Number(id),
            stored: inventory.age0 + inventory.age1 + inventory.age2 + (inventory.age3 ?? 0)
          }))
          .sort((a, b) => b.stored - a.stored || a.id - b.id)[0]?.id
      : undefined;
    for (const [key, held] of Object.entries(reserve)) {
      const units = rn(Math.min(held, held * share), 2);
      if (!(units > 0)) continue;
      let goodId = Number(key);
      if (hasCropLots(ledger) && (key === AGGREGATE_GRAIN_KEY || !ledger.stapleCropInventories?.[goodId])) {
        if (largestCrop === undefined) continue;
        goodId = largestCrop;
      }
      returnFoodExportToLedger(ledger, goodId, units, unitCost);
      const left = rn(held - units, 2);
      if (left > 0) reserve[key] = left;
      else delete reserve[key];
    }
  });
  const total = getGranaryReserveUnits({ granaryReserveByGood: reserve });
  return { ...gov, granaryReserveByGood: reserve, granaryReserveWains: total };
}

function applySentimentDelta(
  gov: NobleHoldingGovernanceState,
  opinionDelta: number,
  trustDelta: number,
  unrestDelta: number
): NobleHoldingGovernanceState {
  return {
    ...gov,
    opinion: round3(clamp(gov.opinion + opinionDelta, -100, 100)),
    customaryTrust: round3(clamp(gov.customaryTrust + trustDelta, 0, 100)),
    unrest: round3(clamp(gov.unrest + unrestDelta, 0, 100))
  };
}

function recordCellFloor(
  gov: NobleHoldingGovernanceState,
  cellId: number,
  patch: Partial<HoldingCellInfrastructureFloor>
): NobleHoldingGovernanceState {
  const key = String(cellId);
  const prevFloors = gov.cellInfrastructureFloors ?? {};
  const prev = prevFloors[key] ?? {};
  const next: HoldingCellInfrastructureFloor = { ...prev };
  if (patch.floodProtection !== undefined) {
    next.floodProtection = round3(Math.max(prev.floodProtection ?? 0, clamp(patch.floodProtection, 0, 0.85)));
  }
  if (patch.irrigationDevelopment !== undefined) {
    next.irrigationDevelopment = round3(
      Math.max(prev.irrigationDevelopment ?? 0, clamp(patch.irrigationDevelopment, 0, 1))
    );
  }
  if (patch.irrigationConveyanceEfficiency !== undefined) {
    next.irrigationConveyanceEfficiency = round3(
      Math.max(prev.irrigationConveyanceEfficiency ?? 0, clamp(patch.irrigationConveyanceEfficiency, 0, 1))
    );
  }
  if (patch.fieldDrainage !== undefined) {
    next.fieldDrainage = round3(Math.max(prev.fieldDrainage ?? 0, clamp(patch.fieldDrainage, 0, 1)));
  }
  return {
    ...gov,
    cellInfrastructureFloors: {
      ...prevFloors,
      [key]: next
    }
  };
}

function recordBurgSanitationFloor(
  gov: NobleHoldingGovernanceState,
  burgId: number,
  floor: number
): NobleHoldingGovernanceState {
  const key = String(burgId);
  const prevFloors = gov.burgSanitationFloors ?? {};
  const nextFloor = round3(Math.max(prevFloors[key] ?? 0, clamp(floor, 0, 100)));
  return {
    ...gov,
    burgSanitationFloors: {
      ...prevFloors,
      [key]: nextFloor
    }
  };
}

/** Execute one of the 16 domain governance actions on `holdingId`. */
export function executeGovernanceAction(
  holdingId: number,
  actionId: GovernanceActionId,
  options: GovernanceActionOptions = {}
): GovernanceActionResult {
  const preview = previewGovernanceAction(holdingId, actionId, options);
  if (!preview) {
    return { ok: false, actionId, holdingId, message: "Holding not found.", spent: 0, coHolderContributed: 0 };
  }
  if (!preview.canExecute) {
    return {
      ok: false,
      actionId,
      holdingId,
      message: `Action unavailable (${preview.reason ?? "blocked"}).`,
      spent: 0,
      coHolderContributed: 0
    };
  }

  const holding = findActiveHolding(holdingId);
  if (!holding) {
    return { ok: false, actionId, holdingId, message: "Holding not found.", spent: 0, coHolderContributed: 0 };
  }

  let gov = ensureHoldingGovernance(holding.id);
  const currentYear = getCurrentYear();
  const currentMonth = getCurrentMonth();
  const nowOrdinal = ordinalMonth(currentYear, currentMonth);
  const targetBurg = preview.targetBurgId
    ? (getWorldContext().pack.burgs?.[preview.targetBurgId] as Burg | undefined)
    : undefined;

  let spent = 0;
  let coHolderContributed = 0;

  // Handle co-holder shared contributions for indivisible physical infrastructure.
  const totalCost = preview.estimatedCost;
  if (
    totalCost > 0 &&
    INFRASTRUCTURE_ACTIONS.has(actionId) &&
    options.requestCoHolderContribution &&
    preview.targetCellId !== undefined
  ) {
    const coHolders = getCellCoHolders(holding.id, preview.targetCellId);
    for (const { holding: coHolding, basisPoints } of coHolders) {
      const requested = rn(totalCost * (basisPoints / 10_000), 2);
      if (!decideCoHolderContribution(coHolding, requested)) continue;
      const paid = transferLordExpense(
        coHolding,
        requested,
        `governance.${actionId}.coholder`,
        actionId === "urban_sanitation_roads" ? "burg" : "rural",
        preview.targetCellId,
        targetBurg
      );
      if (paid > 0) {
        coHolderContributed = rn(coHolderContributed + paid, 2);
        // Only contributing lords gain opinion / trust (§4 Economy contract #2).
        const coGov = ensureHoldingGovernance(coHolding.id);
        setHoldingGovernance(
          coHolding.id,
          applySentimentDelta(coGov, Math.max(0, preview.opinionDelta * 0.5), Math.max(0, preview.trustDelta * 0.5), 0)
        );
      }
    }
  }

  const initiatorCost = rn(Math.max(0, totalCost - coHolderContributed), 2);
  if (actionId === "granary_relief" && options.granaryMode !== "release") {
    // The reserve is bought out of the market's granary: grain leaves the market, the price reaches it.
    const purchase = purchaseGranaryGrain(holding, initiatorCost);
    if (!(purchase.units > 0)) {
      return {
        ok: false,
        actionId,
        holdingId,
        message: "Action unavailable (no grain to buy).",
        spent: 0,
        coHolderContributed: 0
      };
    }
    spent = purchase.paid;
    gov = addGranaryReserve(gov, purchase.byGood, purchase.unitCost);
  } else if (initiatorCost > 0) {
    const dest =
      actionId === "granary_relief" || actionId === "agtech_patronage"
        ? "market"
        : actionId === "grant_market_charter"
          ? "state"
          : actionId === "urban_sanitation_roads"
            ? "burg"
            : "rural";
    spent = transferLordExpense(
      holding,
      initiatorCost,
      `governance.${actionId}`,
      dest,
      preview.targetCellId,
      targetBurg
    );
  }

  // Apply immediate policy / instant actions or enqueue timed projects.
  let projectStarted: HoldingProject | undefined;

  if (preview.durationMonths > 0) {
    projectStarted = {
      id: `${holding.id}:${actionId}:${nowOrdinal}:${gov.activeProjects.length + 1}`,
      actionId,
      targetCellId: preview.targetCellId,
      targetBurgId: preview.targetBurgId,
      laborMode: preview.laborMode,
      remainingMonths: preview.durationMonths,
      totalMonths: preview.durationMonths,
      spentPurse: rn(spent + coHolderContributed, 2)
    };
    gov = {
      ...gov,
      activeProjects: [...gov.activeProjects, projectStarted]
    };
    if (actionId === "chartered_assart") {
      gov = {
        ...gov,
        rentRemissionUntilYear: Math.max(gov.rentRemissionUntilYear ?? 0, currentYear + 3)
      };
    }
    // Corvee mobilization hurts sentiment immediately; paid sentiment arrives on completion.
    if (preview.laborMode === "corvee" || actionId === "forced_reclamation") {
      gov = applySentimentDelta(gov, preview.opinionDelta, preview.trustDelta, preview.unrestDelta);
    }
  } else {
    gov = applyImmediateAction(holding, gov, actionId, options, preview, currentYear);
  }

  if (preview.cooldownMonths > 0) {
    gov = {
      ...gov,
      cooldownUntilMonth: {
        ...gov.cooldownUntilMonth,
        [actionId]: nowOrdinal + preview.cooldownMonths
      }
    };
  }

  setHoldingGovernance(holding.id, gov);
  return {
    ok: true,
    actionId,
    holdingId: holding.id,
    message: projectStarted ? `Started ${actionId} (${projectStarted.totalMonths} months).` : `Applied ${actionId}.`,
    spent,
    coHolderContributed,
    projectStarted
  };
}

function applyImmediateAction(
  holding: NobleHolding,
  gov: NobleHoldingGovernanceState,
  actionId: GovernanceActionId,
  options: GovernanceActionOptions,
  preview: GovernanceActionPreview,
  currentYear: number
): NobleHoldingGovernanceState {
  let next = gov;
  switch (actionId) {
    case "granary_relief": {
      if (options.granaryMode === "release") {
        next = { ...releaseGranaryReserve(holding, next, 0.5), lastDisasterReliefYear: currentYear };
      }
      // The stockpile purchase itself ran in executeGovernanceAction, before the price was posted.
      next = applySentimentDelta(next, preview.opinionDelta, preview.trustDelta, preview.unrestDelta);
      break;
    }
    case "set_banality_mill": {
      const override =
        options.millMultureOverride === undefined ? MILL_MULTURE_PRESETS.customary : options.millMultureOverride;
      next = {
        ...next,
        millMultureOverride: override === null ? null : clamp(override, 0.01, 0.25)
      };
      break;
    }
    case "levy_extra_tallage": {
      const targetAmount = rn(estimateHoldingAnnualRent(holding) * 0.5, 2);
      if (isEconomyContextReady() && targetAmount > 0) {
        const market = findPrimaryMarketForHolding(holding);
        const lordAccount = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
        if (lordAccount) {
          let collected = 0;
          if (market) {
            collected += debitRuralHouseholdWealth(market, targetAmount * 0.7, "governance.tallage");
          }
          const burg = pickTargetBurg(holding);
          if (burg && (burg.treasury ?? 0) > 0 && collected < targetAmount) {
            const fromBurg = rn(Math.min(burg.treasury ?? 0, targetAmount - collected), 2);
            if (fromBurg > 0) {
              postBurgCash(burg, -fromBurg, "governance.tallage");
              collected = rn(collected + fromBurg, 2);
            }
          }
          if (collected > 0) lordAccount.change(collected, "governance.tallage");
        }
      }
      next = applySentimentDelta(next, preview.opinionDelta, preview.trustDelta, preview.unrestDelta);
      break;
    }
    case "set_rent_and_remission": {
      if (options.remission) {
        next = {
          ...next,
          rentRemissionUntilYear: Math.max(next.rentRemissionUntilYear ?? 0, currentYear),
          lastDisasterReliefYear: currentYear
        };
        next = applySentimentDelta(next, preview.opinionDelta, preview.trustDelta, preview.unrestDelta);
      } else if (options.customaryRentDelta !== undefined) {
        next = {
          ...next,
          customaryRentDelta: round3(clamp(options.customaryRentDelta, -0.08, 0.12))
        };
      }
      break;
    }
    case "set_corvee_commutation": {
      if (options.burdenCorvee !== undefined) {
        next = {
          ...next,
          burdenCorvee: options.burdenCorvee
        };
      }
      break;
    }
    case "set_forest_policy": {
      if (options.forestAccessPolicy) {
        next = {
          ...next,
          forestAccessPolicy: options.forestAccessPolicy
        };
      }
      break;
    }
    case "set_manorial_justice": {
      if (options.justicePolicy) {
        next = {
          ...next,
          justicePolicy: options.justicePolicy
        };
      }
      break;
    }
    default:
      break;
  }
  return next;
}

/** Completes any active projects whose remainingMonths reached 0 and applies their world effects. */
export function settleCompletedHoldingProjects(
  holding: NobleHolding,
  gov: NobleHoldingGovernanceState
): NobleHoldingGovernanceState {
  if (!gov.activeProjects.length) return gov;
  const remaining: HoldingProject[] = [];
  let next = gov;

  for (const project of gov.activeProjects) {
    if (project.remainingMonths > 0) {
      remaining.push(project);
      continue;
    }
    next = completeProject(holding, next, project);
  }

  return {
    ...next,
    activeProjects: remaining
  };
}

function completeProject(
  holding: NobleHolding,
  gov: NobleHoldingGovernanceState,
  project: HoldingProject
): NobleHoldingGovernanceState {
  let next = gov;
  const { pack } = getWorldContext();
  const cellId = project.targetCellId;
  const burg = project.targetBurgId ? (pack.burgs?.[project.targetBurgId] as Burg | undefined) : undefined;
  const market = (cellId !== undefined ? findMarketForCell(cellId) : undefined) ?? findPrimaryMarketForHolding(holding);
  const holder = getHolderCharacter(holding);
  const sentiment = getSentimentDeltas(project.actionId, holding, project.laborMode, {}, cellId);

  switch (project.actionId) {
    case "build_levee": {
      if (cellId !== undefined) {
        const currentFloor = next.cellInfrastructureFloors?.[String(cellId)]?.floodProtection ?? 0;
        const liveVal = isEconomyContextReady() ? (getFloodProtection()[cellId] ?? 0) : 0;
        const target = clamp(Math.max(currentFloor, liveVal) + 0.2, 0, 0.85);
        next = recordCellFloor(next, cellId, { floodProtection: target });
      }
      if (project.laborMode === "paid") {
        next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      }
      break;
    }
    case "build_irrigation": {
      if (cellId !== undefined) {
        const prev = next.cellInfrastructureFloors?.[String(cellId)];
        const liveDev = isEconomyContextReady() ? (getIrrigationDevelopment()[cellId] ?? 0) : 0;
        const liveEff = isEconomyContextReady() ? (getIrrigationConveyanceEfficiency()[cellId] ?? 0) : 0;
        next = recordCellFloor(next, cellId, {
          irrigationDevelopment: clamp(Math.max(prev?.irrigationDevelopment ?? 0, liveDev) + 0.15, 0, 1),
          irrigationConveyanceEfficiency: clamp(
            Math.max(prev?.irrigationConveyanceEfficiency ?? 0, liveEff) + 0.08,
            0,
            1
          )
        });
      }
      if (project.laborMode === "paid") {
        next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      }
      break;
    }
    case "dig_drainage": {
      if (cellId !== undefined) {
        const prev = next.cellInfrastructureFloors?.[String(cellId)];
        const liveDrain = isEconomyContextReady() ? (getFieldDrainage()[cellId] ?? 0) : 0;
        next = recordCellFloor(next, cellId, {
          fieldDrainage: clamp(Math.max(prev?.fieldDrainage ?? 0, liveDrain) + 0.18, 0, 1)
        });
      }
      if (project.laborMode === "paid") {
        next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      }
      break;
    }
    case "urban_sanitation_roads": {
      if (burg?.i && !burg.removed) {
        const currentSan = typeof burg.sanitation === "number" ? burg.sanitation : 35;
        const targetFloor = clamp(currentSan + 10, 0, 100);
        next = recordBurgSanitationFloor(next, burg.i, targetFloor);
        burg.sanitation = Math.max(currentSan, targetFloor);
      }
      if (project.laborMode === "paid") {
        next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      }
      break;
    }
    case "chartered_assart": {
      if (cellId !== undefined) {
        harvestForestStock(pack.cells, cellId, 0.08);
        if (isEconomyContextReady()) {
          const cultivable = getCultivableArea();
          if (cultivable.length > cellId) {
            const copy = cultivable.slice();
            copy[cellId] = rn((copy[cellId] || 0) * 1.08, 2);
            setCultivableArea(copy);
          }
        }
        if (pack.cells.pop && cellId < pack.cells.pop.length) {
          pack.cells.pop[cellId] = rn((pack.cells.pop[cellId] ?? 0) * 1.05, 3);
        }
      }
      if (market) {
        market.agTechStock = rn(clamp((market.agTechStock ?? 0) + 0.05, 0, 1), 4);
      }
      next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      break;
    }
    case "forced_reclamation": {
      if (cellId !== undefined) {
        harvestForestStock(pack.cells, cellId, 0.1);
        if (isEconomyContextReady()) {
          const cultivable = getCultivableArea();
          if (cultivable.length > cellId) {
            const copy = cultivable.slice();
            copy[cellId] = rn((copy[cellId] || 0) * 1.08, 2);
            setCultivableArea(copy);
          }
        }
      }
      break;
    }
    case "agtech_patronage": {
      if (market) {
        market.agTechStock = rn(clamp((market.agTechStock ?? 0) + 0.1, 0, 1), 4);
      }
      if (cellId !== undefined && isEconomyContextReady()) {
        const fertility = getSoilFertility();
        if (fertility.length > cellId) {
          const copy = fertility.slice();
          copy[cellId] = rn(clamp((copy[cellId] || 1) + 0.04, 0, 1.5), 4);
          setSoilFertility(copy);
        }
      }
      if (holder) holder.prestige = (holder.prestige ?? 0) + 2;
      next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      break;
    }
    case "grant_market_charter": {
      if (burg?.i && !burg.removed) {
        burg.population = rn((burg.population || 0) * 1.04, 3);
      }
      next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      break;
    }
    case "patrol_and_fortify": {
      for (const liveBurg of getLiveBurgsForHolding(holding)) {
        const sec =
          typeof (liveBurg as { security?: number }).security === "number"
            ? (liveBurg as { security?: number }).security!
            : 50;
        (liveBurg as { security?: number }).security = clamp(sec + 10, 0, 100);
      }
      if (holder) holder.prestige = (holder.prestige ?? 0) + 2;
      next = applySentimentDelta(next, sentiment.opinionDelta, sentiment.trustDelta, sentiment.unrestDelta);
      break;
    }
    default:
      break;
  }

  return next;
}

/**
 * Annual settlement of ongoing justice/forest fiscal & security effects for a holding.
 */
export function settleHoldingAnnualPolicies(holding: NobleHolding, gov: NobleHoldingGovernanceState): void {
  const annualRent = estimateHoldingAnnualRent(holding);
  const holder = getHolderCharacter(holding);

  if (gov.forestAccessPolicy === "enclosed" && holder) {
    holder.prestige = (holder.prestige ?? 0) + 1;
  }

  if (gov.justicePolicy === "fair") {
    transferLordExpense(holding, rn(annualRent * 0.05, 2), "governance.justice.fair", "rural");
    for (const burg of getLiveBurgsForHolding(holding)) {
      const sec =
        typeof (burg as { security?: number }).security === "number" ? (burg as { security?: number }).security! : 50;
      (burg as { security?: number }).security = clamp(sec + 3, 0, 85);
    }
  } else if (gov.justicePolicy === "extortive") {
    const fineTarget = rn(annualRent * 0.12, 2);
    if (isEconomyContextReady() && fineTarget > 0) {
      const market = findPrimaryMarketForHolding(holding);
      const lordAccount = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
      if (market && lordAccount) {
        const collected = debitRuralHouseholdWealth(market, fineTarget, "governance.justice.extortive");
        if (collected > 0) lordAccount.change(collected, "governance.justice.extortive");
      }
    }
    for (const burg of getLiveBurgsForHolding(holding)) {
      const sec =
        typeof (burg as { security?: number }).security === "number" ? (burg as { security?: number }).security! : 50;
      (burg as { security?: number }).security = clamp(sec - 2, 0, 100);
    }
  }
}

/**
 * Re-applies persistent cell infrastructure floors across all active holdings using max()
 * composition so annual AgTech EWMA decay does not wipe out lord investments and overlapping
 * investments never stack past physical caps (§4 Economy contract #1).
 */
export function applyHoldingInfrastructureFloors(): boolean {
  if (!hasNobilityContext() || !isEconomyContextReady()) return false;
  const holdings = getHoldingsLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
  if (!holdings.length) return false;

  const cellCount = getWorldContext().pack.cells?.i?.length ?? 0;
  if (!cellCount) return false;

  const maxFlood = new Map<number, number>();
  const maxIrr = new Map<number, number>();
  const maxConv = new Map<number, number>();
  const maxDrain = new Map<number, number>();

  for (const holding of holdings) {
    const gov = getHoldingGovernance(holding.id);
    if (!gov?.cellInfrastructureFloors) continue;
    for (const [cellKey, floor] of Object.entries(gov.cellInfrastructureFloors)) {
      const cellId = Number(cellKey);
      if (!Number.isInteger(cellId) || cellId < 0 || cellId >= cellCount) continue;
      if (floor.floodProtection !== undefined) {
        maxFlood.set(cellId, Math.max(maxFlood.get(cellId) ?? 0, floor.floodProtection));
      }
      if (floor.irrigationDevelopment !== undefined) {
        maxIrr.set(cellId, Math.max(maxIrr.get(cellId) ?? 0, floor.irrigationDevelopment));
      }
      if (floor.irrigationConveyanceEfficiency !== undefined) {
        maxConv.set(cellId, Math.max(maxConv.get(cellId) ?? 0, floor.irrigationConveyanceEfficiency));
      }
      if (floor.fieldDrainage !== undefined) {
        maxDrain.set(cellId, Math.max(maxDrain.get(cellId) ?? 0, floor.fieldDrainage));
      }
    }
  }

  let changed = false;
  if (maxFlood.size) {
    const current = getFloodProtection();
    const next = current.length === cellCount ? current.slice() : new Float32Array(cellCount);
    for (const [cellId, floor] of maxFlood) {
      if ((next[cellId] ?? 0) < floor) {
        next[cellId] = floor;
        changed = true;
      }
    }
    if (changed) setFloodProtection(next);
  }
  if (maxIrr.size) {
    const current = getIrrigationDevelopment();
    const next = current.length === cellCount ? current.slice() : new Float32Array(cellCount);
    let irrChanged = false;
    for (const [cellId, floor] of maxIrr) {
      if ((next[cellId] ?? 0) < floor) {
        next[cellId] = floor;
        irrChanged = true;
      }
    }
    if (irrChanged) {
      setIrrigationDevelopment(next);
      changed = true;
    }
  }
  if (maxConv.size) {
    const current = getIrrigationConveyanceEfficiency();
    const next = current.length === cellCount ? current.slice() : new Float32Array(cellCount);
    let convChanged = false;
    for (const [cellId, floor] of maxConv) {
      if ((next[cellId] ?? 0) < floor) {
        next[cellId] = floor;
        convChanged = true;
      }
    }
    if (convChanged) {
      setIrrigationConveyanceEfficiency(next);
      changed = true;
    }
  }
  if (maxDrain.size) {
    const current = getFieldDrainage();
    const next = current.length === cellCount ? current.slice() : new Float32Array(cellCount);
    let drainChanged = false;
    for (const [cellId, floor] of maxDrain) {
      if ((next[cellId] ?? 0) < floor) {
        next[cellId] = floor;
        drainChanged = true;
      }
    }
    if (drainChanged) {
      setFieldDrainage(next);
      changed = true;
    }
  }
  return changed;
}

/**
 * Re-applies persistent per-burg sanitation floors using max() composition right after UrbanWater.settleAnnual().
 */
export function applyHoldingSanitationFloors(): boolean {
  if (!hasNobilityContext()) return false;
  const holdings = getHoldingsLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
  if (!holdings.length) return false;

  const maxSanitation = new Map<number, number>();
  for (const holding of holdings) {
    const gov = getHoldingGovernance(holding.id);
    if (!gov?.burgSanitationFloors) continue;
    for (const [burgKey, floor] of Object.entries(gov.burgSanitationFloors)) {
      const burgId = Number(burgKey);
      if (!Number.isInteger(burgId) || burgId <= 0) continue;
      maxSanitation.set(burgId, Math.max(maxSanitation.get(burgId) ?? 0, floor));
    }
  }
  if (!maxSanitation.size) return false;

  const burgs = getWorldContext().pack.burgs ?? [];
  let changed = false;
  for (const [burgId, floor] of maxSanitation) {
    const burg = burgs[burgId] as Burg | undefined;
    if (!burg?.i || burg.removed) continue;
    if ((burg.sanitation ?? 0) < floor) {
      burg.sanitation = floor;
      changed = true;
    }
  }
  return changed;
}

/**
 * Annual AI decision pass: each non-player holding chooses at most one governance action
 * based on lord personality (unmaterialized = 50) and local conditions (§7.4).
 */
export function runAiHoldingGovernanceAnnual(playerCharacterId: number | null = null): number {
  if (!hasNobilityContext()) return 0;
  return withLedgerSnapshot(() => runAiHoldingGovernanceAnnualPass(playerCharacterId));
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

    const holder = getHolderCharacter(holding);
    const compassion = holder?.personality?.compassion ?? 50;
    const greed = holder?.personality?.greed ?? 50;
    const honor = holder?.personality?.honor ?? 50;
    const disaster = getDisasterStageForHolding(holding);
    const inCrisis = disaster === "watch" || disaster === "active" || disaster === "severe";
    // Rent remission halves a year's rent: kept for an actual famine, not a watch.
    const inFamine = disaster === "active" || disaster === "severe";
    const merciful = compassion >= COMPASSIONATE || honor >= HONORABLE;

    // 1. Crisis relief for compassionate / honorable lords (a neutral, unmaterialized lord is neither).
    if (inCrisis && merciful) {
      if (getGranaryReserveUnits(gov) > 0) {
        const res = executeGovernanceAction(holding.id, "granary_relief", { granaryMode: "release" });
        if (res.ok) {
          acted += 1;
          continue;
        }
      }
      if (inFamine) {
        const res = executeGovernanceAction(holding.id, "set_rent_and_remission", { remission: true });
        if (res.ok) {
          acted += 1;
          continue;
        }
      }
    }

    // 2. Greedy / callous lords extract wealth when unrest is still tolerable
    if (greed >= 70 && compassion < 45 && gov.unrest < 60) {
      if (gov.justicePolicy !== "extortive") {
        const res = executeGovernanceAction(holding.id, "set_manorial_justice", { justicePolicy: "extortive" });
        if (res.ok) {
          acted += 1;
          continue;
        }
      }
      const res = executeGovernanceAction(holding.id, "levy_extra_tallage");
      if (res.ok) {
        acted += 1;
        continue;
      }
    }

    // 3. Unrest containment: patrol or ease corvee
    if (gov.unrest >= 40) {
      const patrol = executeGovernanceAction(holding.id, "patrol_and_fortify");
      if (patrol.ok) {
        acted += 1;
        continue;
      }
      if (gov.burdenCorvee > 1) {
        const ease = executeGovernanceAction(holding.id, "set_corvee_commutation", { burdenCorvee: 1 });
        if (ease.ok) {
          acted += 1;
          continue;
        }
      }
    }

    // 4. Peacetime investments: a compassionate or greedy lord acts on his bent every year; a neutral
    // one only every few years (staggered by holding), so lords' purses do not drain to the
    // peasantry realm-wide each year.
    const decided = compassion >= COMPASSIONATE || greed >= 65;
    if (!decided && (holding.id + getCurrentYear()) % NEUTRAL_INVESTMENT_PERIOD_YEARS !== 0) continue;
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
      const res = executeGovernanceAction(holding.id, actionId, opts);
      if (res.ok) {
        acted += 1;
        break;
      }
    }
  }

  return acted;
}

/**
 * Monthly/annual driver for governance projects, ongoing annual policies, and AI lord decisions.
 * Called right after `tickHoldingGovernance()` so remainingMonths decrements settle on the same tick.
 */
export function tickHoldingGovernanceActions(options: {
  isAnnualBoundary: boolean;
  playerCharacterId?: number | null;
}): boolean {
  if (!hasNobilityContext()) return false;
  return withLedgerSnapshot(() => tickHoldingGovernanceActionsPass(options));
}

function tickHoldingGovernanceActionsPass(options: {
  isAnnualBoundary: boolean;
  playerCharacterId?: number | null;
}): boolean {
  const holdings = readLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
  if (!holdings.length) return false;

  let changed = false;
  for (const holding of holdings) {
    const current = getHoldingGovernance(holding.id);
    if (!current) continue;
    if (current.activeProjects.some(p => p.remainingMonths <= 0)) {
      const settled = settleCompletedHoldingProjects(holding, current);
      setHoldingGovernance(holding.id, settled);
      changed = true;
    }
    if (options.isAnnualBoundary) {
      settleHoldingAnnualPolicies(holding, getHoldingGovernance(holding.id) ?? current);
      changed = true;
    }
  }

  if (options.isAnnualBoundary) {
    if (runAiHoldingGovernanceAnnual(options.playerCharacterId ?? null) > 0) {
      changed = true;
    }
  }
  return changed;
}
