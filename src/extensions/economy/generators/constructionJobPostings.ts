import {
  getConstructionHireApplications,
  getConstructionNamedSeats,
  getConstructionOperations,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { getBurgDemographics, mapSetting } from "@/extensions/hostCore";
import { rn } from "@/extensions/hostUtils";
import {
  getConstructionRequiredPeople,
  getConstructionRequiredWorkers,
  getHousingBacklog,
  getRequiredDwellings,
  isBrickGoodAvailable,
  type MasonShareContext,
  normalizeConstructionOperation,
  resolveBurgCultureType
} from "./constructionEmployment";
import type { ConstructionOperation } from "./constructionEmploymentTypes";
import { peopleToPoints, pointsToPeople } from "./craftScale";

/**
 * Construction job postings vs anonymous macro hiring
 * (keeps open seats for player/NPC hire — does not let annual reconcile fill 100% of demand).
 *
 * Full demand D = getConstructionRequiredWorkers (housing gap driven).
 * Macro target M = D × (1 − RESERVED_FOR_HIRE)  ← basicEmployment fills toward this.
 * Vacancies V    = sticky open seats for hire board (minus pending apps / named seats).
 * Apply path: constructionHire.ts (lag + named seats + slow anonymous fills).
 */

/** Share of full construction demand never filled by anonymous macro reconcile. */
export const CONSTRUCTION_RESERVED_FOR_HIRE = 0.15;
/** Always post at least this many seats when there is meaningful construction demand. */
export const CONSTRUCTION_MIN_POSTINGS = 1;
/** Cap open seats on the board so tiny towns do not advertise dozens of phantom jobs. */
export const CONSTRUCTION_MAX_POSTINGS = 12;
/** Floor of demand posted as hire openings (independent of current fill). */
export const CONSTRUCTION_POSTING_SHARE = 0.1;
/** Extra openings from unfilled gap (D − W). */
export const CONSTRUCTION_OPEN_GAP_SHARE = 0.3;
/** Minimum full demand (mason+carpenter) before we bother posting MIN_POSTINGS. */
const DEMAND_FLOOR_FOR_POSTINGS = 1.5;

/**
 * Real-people equivalents of the three posting thresholds above (docs/plan/
 * craft-demand-calibration.md §2.2), used once applyCalibration is on and demand/filled are
 * expressed in real people rather than population points.
 */
export const CONSTRUCTION_MIN_POSTINGS_PEOPLE = 1;
export const CONSTRUCTION_MAX_POSTINGS_PEOPLE = 12;
const DEMAND_FLOOR_FOR_POSTINGS_PEOPLE = 3;

export interface ConstructionRoleDemand {
  mason: number;
  carpenter: number;
  total: number;
}

export interface ConstructionJobPosting {
  burgId: number;
  /** Full economic demand (points). */
  demand: ConstructionRoleDemand;
  /** Anonymous macro target (points) — reconcile fills toward this only. */
  macroTarget: ConstructionRoleDemand;
  /** Currently assigned anonymous workers. */
  filled: ConstructionRoleDemand;
  /**
   * Open seats on the hire board (points, typically whole seats for display).
   * Not reduced by macro fill below reserved band — sticky openings for applicants.
   */
  openSeats: number;
  openMason: number;
  openCarpenter: number;
  /** Named character seats already filled. */
  namedSeats: number;
  /** Applications still in hire lag (reserve board seats). */
  pendingApplications: number;
  housingGap: number;
}

function masonContextForBurg(burg: { culture?: number; type?: string }): MasonShareContext {
  return {
    cultureType: resolveBurgCultureType(burg),
    highFantasy: mapSetting("culturesSet") === "highFantasy",
    brickAvailable: isBrickGoodAvailable()
  };
}

/**
 * Full construction labor demand for the hire board. Points (unchanged economics) when
 * applyCalibration is off; real people (docs/plan/craft-demand-calibration.md §2.2) when on —
 * `populationRate` is only consulted in the latter case.
 */
export function getFullConstructionDemand(
  operation: Pick<ConstructionOperation, "buildingStock" | "hasQuarryAccess" | "dwellingStock"> & {
    requiredDwellings?: number;
  },
  adults: number,
  populationRate: number,
  masonShareContext?: MasonShareContext
): ConstructionRoleDemand {
  const roles = getEconomyCalibrationState().applyCalibration
    ? getConstructionRequiredPeople(operation, adults, populationRate, masonShareContext)
    : getConstructionRequiredWorkers(operation, adults, masonShareContext);
  return {
    mason: roles.mason,
    carpenter: roles.carpenter,
    total: rn(roles.mason + roles.carpenter, 2)
  };
}

/**
 * Anonymous macro hire target — strictly below full demand so hire-board seats remain.
 * Used by `reconcileAnnualBasicEmploymentWorkers` only.
 */
export function getConstructionMacroRequiredWorkers(
  operation: Pick<ConstructionOperation, "buildingStock" | "hasQuarryAccess" | "dwellingStock"> & {
    requiredDwellings?: number;
  },
  adults: number,
  masonShareContext?: MasonShareContext
): { mason: number; carpenter: number } {
  const full = getConstructionRequiredWorkers(operation, adults, masonShareContext);
  const scale = 1 - CONSTRUCTION_RESERVED_FOR_HIRE;
  return {
    mason: rn(full.mason * scale, 2),
    carpenter: rn(full.carpenter * scale, 2)
  };
}

/**
 * The macro target in population points, the unit of `masonWorkers`/`carpenterWorkers`. Under
 * calibration the demand is real people, as the hire board and the labor-factor gate already read
 * it: the points formula's one-point floor asked a thousand builders of every hamlet, a third to
 * a half of the towns' adults against 22 a thousand people (docs/plan/child-labour-history.md
 * §6.3). Used by `reconcileAnnualBasicEmploymentWorkers` only.
 */
export function getConstructionMacroRequiredPoints(
  operation: Pick<ConstructionOperation, "buildingStock" | "hasQuarryAccess" | "dwellingStock"> & {
    requiredDwellings?: number;
  },
  adults: number,
  populationRate: number,
  masonShareContext?: MasonShareContext
): { mason: number; carpenter: number } {
  if (!getEconomyCalibrationState().applyCalibration) {
    return getConstructionMacroRequiredWorkers(operation, adults, masonShareContext);
  }
  const full = getConstructionRequiredPeople(operation, adults, populationRate, masonShareContext);
  const scale = 1 - CONSTRUCTION_RESERVED_FOR_HIRE;
  return {
    mason: peopleToPoints(full.mason * scale, populationRate),
    carpenter: peopleToPoints(full.carpenter * scale, populationRate)
  };
}

/**
 * Hire-board open seats for a construction operation.
 * Sticky: even when anonymous workers sit at macro target, openings remain for applicants.
 */
export function computeConstructionOpenSeats(args: {
  demandTotal: number;
  filledTotal: number;
  masonDemand: number;
  carpenterDemand: number;
  masonFilled: number;
  carpenterFilled: number;
  /** True when demandTotal/filledTotal are real people, not population points. */
  applyCalibration?: boolean;
}): { openSeats: number; openMason: number; openCarpenter: number } {
  const {
    demandTotal,
    filledTotal,
    masonDemand,
    carpenterDemand,
    masonFilled,
    carpenterFilled,
    applyCalibration = false
  } = args;
  const demandFloor = applyCalibration ? DEMAND_FLOOR_FOR_POSTINGS_PEOPLE : DEMAND_FLOOR_FOR_POSTINGS;
  const minPostings = applyCalibration ? CONSTRUCTION_MIN_POSTINGS_PEOPLE : CONSTRUCTION_MIN_POSTINGS;
  const maxPostings = applyCalibration ? CONSTRUCTION_MAX_POSTINGS_PEOPLE : CONSTRUCTION_MAX_POSTINGS;
  if (demandTotal < demandFloor) {
    return { openSeats: 0, openMason: 0, openCarpenter: 0 };
  }

  const gap = Math.max(0, demandTotal - filledTotal);
  const raw = demandTotal * CONSTRUCTION_POSTING_SHARE + gap * CONSTRUCTION_OPEN_GAP_SHARE;
  // Always leave at least MIN when demand is real — the reserved macro band guarantees room.
  const reservedBand = demandTotal * CONSTRUCTION_RESERVED_FOR_HIRE;
  const openSeats = Math.min(maxPostings, Math.max(minPostings, Math.ceil(Math.max(raw, reservedBand * 0.5))));

  // Split openings by role demand share (prefer the thinner role).
  const masonShort = Math.max(0, masonDemand - masonFilled);
  const carpenterShort = Math.max(0, carpenterDemand - carpenterFilled);
  const shortSum = masonShort + carpenterShort;
  let openMason: number;
  let openCarpenter: number;
  if (shortSum > 0) {
    openMason = Math.round((openSeats * masonShort) / shortSum);
    openCarpenter = openSeats - openMason;
  } else if (masonDemand + carpenterDemand > 0) {
    openMason = Math.round((openSeats * masonDemand) / (masonDemand + carpenterDemand));
    openCarpenter = openSeats - openMason;
  } else {
    openMason = 0;
    openCarpenter = openSeats;
  }

  return { openSeats, openMason, openCarpenter };
}

/** Live posting snapshot for one burg (null if no construction op). */
export function getConstructionJobPosting(burgId: number): ConstructionJobPosting | null {
  if (!burgId) return null;
  const { pack, populationRate } = getWorldContext();
  const burg = pack.burgs?.[burgId];
  if (!burg?.i || burg.removed || burg.group === "fort") return null;

  const raw = getConstructionOperations().find(op => op.active && op.burgId === burgId);
  if (!raw) return null;

  const rate = Math.max(0, populationRate ?? 0) || 1;
  const operation = normalizeConstructionOperation(raw, burg, rate);
  const requiredDwellings = getRequiredDwellings(burg.population ?? 0, rate);
  const demographics = getBurgDemographics(burg);
  const adults = Math.max(0, demographics.maleAdults + demographics.femaleAdults);
  const ctx = masonContextForBurg(burg);

  const applyCalibration = getEconomyCalibrationState().applyCalibration;
  const demandRoles = getFullConstructionDemand({ ...operation, requiredDwellings }, adults, rate, ctx);
  const macroRoles = getConstructionMacroRequiredWorkers({ ...operation, requiredDwellings }, adults, ctx);

  let namedMason = 0;
  let namedCarpenter = 0;
  for (const seat of getConstructionNamedSeats()) {
    if (seat.burgId !== burgId) continue;
    if (seat.role === "mason") namedMason += 1;
    else namedCarpenter += 1;
  }
  let pendingMason = 0;
  let pendingCarpenter = 0;
  for (const app of getConstructionHireApplications()) {
    if (app.burgId !== burgId) continue;
    if (app.role === "mason") pendingMason += 1;
    else pendingCarpenter += 1;
  }

  // Named seats are already a real headcount (1 seat = 1 character). Anonymous
  // operation.masonWorkers/carpenterWorkers stay population points; convert to people alongside
  // named seats once applyCalibration is on, matching demandRoles' unit above.
  const anonymousMason = applyCalibration ? pointsToPeople(operation.masonWorkers, rate) : operation.masonWorkers;
  const anonymousCarpenter = applyCalibration
    ? pointsToPeople(operation.carpenterWorkers, rate)
    : operation.carpenterWorkers;
  const filled: ConstructionRoleDemand = {
    mason: anonymousMason + namedMason,
    carpenter: anonymousCarpenter + namedCarpenter,
    total: rn(anonymousMason + namedMason + anonymousCarpenter + namedCarpenter, 2)
  };
  const openings = computeConstructionOpenSeats({
    demandTotal: demandRoles.total,
    filledTotal: filled.total,
    masonDemand: demandRoles.mason,
    carpenterDemand: demandRoles.carpenter,
    masonFilled: filled.mason,
    carpenterFilled: filled.carpenter,
    applyCalibration
  });
  // Pending applications reserve seats so they are not double-offered.
  const freeMason = Math.max(0, openings.openMason - pendingMason);
  const freeCarpenter = Math.max(0, openings.openCarpenter - pendingCarpenter);
  const openSeats = freeMason + freeCarpenter;
  const housingGap = getHousingBacklog(operation.dwellingStock, requiredDwellings);

  return {
    burgId,
    demand: demandRoles,
    macroTarget: {
      mason: macroRoles.mason,
      carpenter: macroRoles.carpenter,
      total: rn(macroRoles.mason + macroRoles.carpenter, 2)
    },
    filled,
    openSeats,
    openMason: freeMason,
    openCarpenter: freeCarpenter,
    namedSeats: namedMason + namedCarpenter,
    pendingApplications: pendingMason + pendingCarpenter,
    housingGap: rn(housingGap, 4)
  };
}

/** One-line English for Burg Editor. */
export function formatConstructionJobPosting(posting: ConstructionJobPosting | null): string {
  if (!posting) return "—";
  if (posting.openSeats <= 0 && posting.pendingApplications <= 0) return "—";
  const parts: string[] = [];
  if (posting.openSeats > 0) {
    const roles: string[] = [];
    if (posting.openMason > 0) roles.push(`${posting.openMason} mason`);
    if (posting.openCarpenter > 0) roles.push(`${posting.openCarpenter} carpenter`);
    parts.push(`${posting.openSeats} open${roles.length ? ` (${roles.join(", ")})` : ""}`);
  }
  if (posting.pendingApplications > 0) parts.push(`${posting.pendingApplications} pending`);
  if (posting.namedSeats > 0) parts.push(`${posting.namedSeats} named`);
  return parts.join(" · ") || "—";
}
