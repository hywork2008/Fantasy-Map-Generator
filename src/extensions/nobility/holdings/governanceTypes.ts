export const GOVERNANCE_ACTION_IDS = [
  "build_levee",
  "build_irrigation",
  "dig_drainage",
  "granary_relief",
  "urban_sanitation_roads",
  "chartered_assart",
  "forced_reclamation",
  "agtech_patronage",
  "grant_market_charter",
  "set_banality_mill",
  "levy_extra_tallage",
  "set_rent_and_remission",
  "set_corvee_commutation",
  "set_forest_policy",
  "patrol_and_fortify",
  "set_manorial_justice"
] as const;

export type GovernanceActionId = (typeof GOVERNANCE_ACTION_IDS)[number];

export const REBELLION_STAGES = ["compliant", "grumbling", "evasion", "taxRefusal", "uprising"] as const;
export type RebellionStage = (typeof REBELLION_STAGES)[number];

export const FOREST_ACCESS_POLICIES = ["open", "customary", "enclosed"] as const;
export type ForestAccessPolicy = (typeof FOREST_ACCESS_POLICIES)[number];

export const JUSTICE_POLICIES = ["fair", "standard", "extortive"] as const;
export type JusticePolicy = (typeof JUSTICE_POLICIES)[number];

export type DisasterStageLike = "calm" | "watch" | "active" | "severe" | "recovering";

export interface HoldingCellInfrastructureFloor {
  floodProtection?: number;
  irrigationDevelopment?: number;
  irrigationConveyanceEfficiency?: number;
  fieldDrainage?: number;
}

export interface HoldingProject {
  id: string;
  actionId: GovernanceActionId;
  targetCellId?: number;
  targetBurgId?: number;
  laborMode: "paid" | "corvee";
  remainingMonths: number;
  totalMonths: number;
  spentPurse: number;
}

export interface NobleHoldingGovernanceState {
  holdingId: number;
  /** Short-to-medium term tenant opinion (-100..+100, default 0). */
  opinion: number;
  /** Long-term customary law / relief / defense trust (0..100, default 55). */
  customaryTrust: number;
  /** Discontent / unrest (0..100, default 10). */
  unrest: number;
  /** Corvee labor level (0=commuted, 1=light, 2=standard [default], 3=heavy, 4=harsh). */
  burdenCorvee: 0 | 1 | 2 | 3 | 4;
  /** Delta on top of lordsRentIncomeShare (-0.08..+0.12, default 0). */
  customaryRentDelta: number;
  /** Mill multure share override (null = world default millMultureShare). */
  millMultureOverride: number | null;
  forestAccessPolicy: ForestAccessPolicy;
  justicePolicy: JusticePolicy;
  /** Staple wains held in the lord's granary: the sum of `granaryReserveByGood`. */
  granaryReserveWains: number;
  /** Grain held in the lord's granary by staple crop good id ("0" = an aggregate-only ledger's grain). */
  granaryReserveByGood?: Record<string, number>;
  /** Weighted average price paid per wain held, returned with the grain when it is released. */
  granaryReserveUnitCost?: number;
  rebellionStage: RebellionStage;
  calmMonthsInStage: number;
  activeProjects: HoldingProject[];
  cooldownUntilMonth: Partial<Record<GovernanceActionId, number>>;
  lastDisasterReliefYear?: number;
  /** Inclusive year until which rent is halved (famine remission or chartered assart tax holiday). */
  rentRemissionUntilYear?: number;
  /** Persistent per-cell infrastructure floors re-applied annually with max() composition. */
  cellInfrastructureFloors?: Record<string, HoldingCellInfrastructureFloor>;
  /** Persistent per-burg sanitation floors re-applied annually with max() composition. */
  burgSanitationFloors?: Record<string, number>;
  /** Consecutive months spent worsening in taxRefusal (24 months escalates to uprising). */
  taxRefusalMonths?: number;
  /** Consecutive months spent unresolved in uprising (12 months triggers defection / confiscation). */
  uprisingMonths?: number;
  /** Inclusive year until which Charter of Liberties prevents revoking tenant concessions. */
  charterLockedUntilYear?: number;
  /** Whether initial uprising security/raid damage has already been applied for the current uprising. */
  uprisingDamageApplied?: boolean;
}

export function createDefaultHoldingGovernanceState(holdingId: number): NobleHoldingGovernanceState {
  return {
    holdingId,
    opinion: 0,
    customaryTrust: 55,
    unrest: 10,
    burdenCorvee: 2,
    customaryRentDelta: 0,
    millMultureOverride: null,
    forestAccessPolicy: "customary",
    justicePolicy: "standard",
    granaryReserveWains: 0,
    rebellionStage: "compliant",
    calmMonthsInStage: 0,
    activeProjects: [],
    cooldownUntilMonth: {}
  };
}
