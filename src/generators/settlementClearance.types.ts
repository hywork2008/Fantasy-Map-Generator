import type { LandUseProfile } from "../types/landUse";

/**
 * Grain a person needs a year, in kg of net harvest: seed is already off the yield, and storage
 * losses are the stores' own spoilage (docs/plan/grain-ration-1300.md §3.1).
 */
export type GrainRation = {
  /** A country person's grain at a grain diet share of 1, the household's ale included. */
  readonly ruralNeedKg: number;
  /** A town person's grain eaten; the towns' ale is the brewers' grain, counted apart. */
  readonly townNeedKg: number;
  /** The brewers' grain for a town person's ale, for the fields and the towns the land can feed. */
  readonly townAleGrainKg: number;
};

export interface ClearanceCellInput {
  polygon?: [number, number][];
  temperature?: number;
  precipitation?: number;
  tenure?: "common" | "private" | "protected";
  ownerId?: number;
  access?: { cellId: number; cost: number; allowed?: boolean }[];
  maxTransportCost?: number;
  /**
   * Staple eaters of other cells who buy through this market town because no field within their
   * own reach can feed them. They are counted here once and removed from their home request.
   */
  marketStaplePeople?: number;
  workforce?: {
    adultPeople: number;
    workableDays: number;
    maintenanceDaysPerHa: number;
    otherOccupationDays: number;
    clearanceShare: number;
    clearanceDaysPerHa: number;
  };
  livestock?: {
    grazingAreaHa: number;
    hayAreaHa?: number;
    woodPastureHa?: number;
    grazedFallowHa?: number;
    fodderWithinFieldsHa?: number;
  };
  managedForestAreaHa?: number;
  forestRotationYears?: number;
  agroforestryAreaHa?: number;
  agroforestryRotationYears?: number;
  shiftingCycleYears?: number;
  shiftingActiveYears?: number;
  id: number;
  anchor: [number, number];
  physicalLandAreaHa: number;
  forestCover: number;
  ruralPeople: number;
  urbanPeople: number;
  profile?: LandUseProfile;
  cultivableAreaHa: number;
  yieldKgPerSownHa: number;
  annualSownShare?: number;
  laborAffordableAreaHa?: number;
  /** Field target = staple need x this reserve; labour no longer raises it. */
  subsistenceReserve?: number;
  importedStaplePeople?: number;
  includeUrbanFoodDemand?: boolean;
  /** Resolved food composition; omitted embedded supply remains unknown. */
  localStapleShare?: number;
  neighbors?: number[];
  diagnostics?: string[];
  /** Annual new clearance capacity, distinct from field maintenance labour. */
  newClearanceAreaHa?: number;
}
