/** Game capability defaults, not dates of invention or engineering design limits. */
export interface RiverBridgeTechnology {
  maxSupportedSpanMeters: number;
  maxPierDepthMeters: number;
  fixedClearanceMeters: number;
  movableOpeningMeters: number;
}

export interface NavigationVessel {
  draftMeters: number;
  beamMeters: number;
  airDraftMeters: number;
  /** Its height with the mast struck: what a fixed bridge must clear where the period builds no movable span. Absent:
   * its mast stands. */
  loweredAirDraftMeters?: number;
}

export interface RiverCrossingPlan {
  kind: "fixedBridge" | "movableBridge" | "ferry" | "none";
  widthMeters: number;
  depthMeters: number | null;
  navigationRequired: boolean;
  /** Boats pass this fixed bridge only with the mast struck (`loweredAirDraftMeters`). */
  mastStruck?: true;
  clearanceMeters: number;
  openingMeters: number;
  reason:
    | "fixedClearance"
    | "movableClearance"
    | "tooWide"
    | "deepFoundations"
    | "navigationClearance"
    | "unknownDepth"
    | "shallowWater";
}

export interface RiverRouteCrossing {
  riverId: number;
  cellId: number;
  point: [number, number];
  plan: RiverCrossingPlan;
}
