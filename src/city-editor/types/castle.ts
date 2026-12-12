export type CastlePlacementMode = "auto" | "inner-wall" | "detached" | "outer-wall" | "straddling" | "interior";
export type ResolvedCastlePlacementMode = Exclude<CastlePlacementMode, "auto">;
export type CastleSiteTerrain = "auto" | "natural" | "low-hill" | "steep-hill" | "cliff-crag";
export type ResolvedCastleSiteTerrain = Exclude<CastleSiteTerrain, "auto">;

export interface CastleSettings {
  position: "auto" | "edge" | "central";
  relationship: "auto" | "integrated" | "detached";
  /** Meshless castle placement relative to the town wall (ce-meshless-castle-placement-variants.md). */
  placementMode?: CastlePlacementMode;
  /** Local natural landform built for the castle site, independent of city-wide elevation preset. */
  siteTerrain?: CastleSiteTerrain;
  form: "auto" | "keep-bailey" | "courtyard";
  size: "auto" | "small" | "standard" | "large";
  style?: "auto" | import("./contracts/castlePatterns").CastleStyle;
  /** Ground under the castle cells after generation. Absent keeps the natural cell elevations. */
  ground?: "natural" | "cliff" | "slope";
  /** Platform height above the highest castle cell; absent uses DEFAULT_CASTLE_RISE_METERS. */
  groundRiseMeters?: number;
}
