import type { WorldRoster } from "./types";

export const BULK_NOBILITY_TIER_STEP_CAP = 50;

export type NobilityTierBucket = "duke" | "margrave" | "count" | "viscount" | "minorOffice" | "baron" | "knight";

export const NOBILITY_TIER_ORDER: readonly NobilityTierBucket[] = [
  "duke",
  "margrave",
  "count",
  "viscount",
  "minorOffice",
  "baron",
  "knight"
];

export type CountryRegimeKey =
  | "germanImmediate"
  | "englishHonour"
  | "frenchTerritorial"
  | "italianCommunal"
  | "italianFeudal"
  | "urbanCommunal"
  | "iberianConcejo"
  | "nordicOfficer"
  | "hungarianCounty"
  | "gaelicProvincial"
  | "episcopal";

export interface CountryGovernanceSummary {
  stateId: number;
  form?: string;
  formName?: string;
  cultureName?: string;
  regime: CountryRegimeKey | null;
  historicalPeriod?: string;
  isMedievalPeriod: boolean;
}

export interface NobilityTierSummaryRow {
  bucket: NobilityTierBucket;
  total: number;
  materialized: number;
  unmaterialized: number;
  bulkDisabled: boolean;
  orderedUnmaterializedRoleIds: string[];
  knightDetails?: {
    individualSeats: number;
    knightFees: number;
    estimatedGentryHouseholds: number;
  };
}

export interface StateNobilityTiersSummary {
  stateId: number;
  regime: CountryRegimeKey | null;
  hasHierarchy: boolean;
  rows: NobilityTierSummaryRow[];
}

export interface NobilityRosterBridge {
  getCountryGovernanceSummary(stateId: number): CountryGovernanceSummary | null;
  summarizeStateNobilityTiers(roster: WorldRoster, stateId: number): StateNobilityTiersSummary | null;
  syncHoldingsToRoster(roster: WorldRoster, stateId?: number): void;
  syncRegionMilitaryToRoster?(roster: WorldRoster, stateId: number, regimentIds: readonly number[]): void;
}

let nobilityRosterBridge: NobilityRosterBridge | undefined;

export function registerNobilityRosterBridge(bridge: NobilityRosterBridge): () => void {
  nobilityRosterBridge = bridge;
  return () => {
    if (nobilityRosterBridge === bridge) nobilityRosterBridge = undefined;
  };
}

export function getNobilityRosterBridge(): NobilityRosterBridge | undefined {
  return nobilityRosterBridge;
}
