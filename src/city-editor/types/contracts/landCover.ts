/** How the woods are laid among the fields (docs/plan/ce-meshless-woods-and-fields.md §4.2). */
export const WOOD_PATTERNS = ["auto", "riverside", "scattered", "blocks", "outer", "side", "custom"] as const;
export type WoodPattern = (typeof WOOD_PATTERNS)[number];

/** The weights of a pattern chosen by hand, in percent unless named otherwise. */
export interface WoodWeights {
  /** Towards ground that is hard to farm from the town: far from its gates, bridges and used roads. */
  awkward: number;
  river: number;
  /** Width of a wood. */
  sizeMeters: number;
  /** −100 close by the town, 100 far from it. */
  distance: number;
  /** Towards one side of the town, and which: degrees clockwise from north. */
  side: number;
  bearingDegrees: number;
  /** Small copses in the corners of the fields. */
  copses: number;
}

/**
 * The land beyond the town of CE meshless. `natural`: the biome's own ground, neither farmed nor wooded. `mixed`: woods
 * and farmland, `farmland` percent of it farmed; without one the town's land and seed decide.
 */
export interface LandCoverSettings {
  version: 1;
  kind: "natural" | "mixed";
  farmland?: number;
  pattern?: WoodPattern;
  /** Read with the pattern `custom`. */
  weights?: WoodWeights;
}

export const TOWN_TREE_PATTERNS = ["natural", "gardens", "thickets", "sparse"] as const;
export const TOWN_TREE_CENTRES = ["same", "fewer", "more"] as const;
/** The trees of the gardens and vacant ground within the town (§4.3): drawn, never saved as trees. */
export interface TownTreeSettings {
  /** Percent of the usual number. */
  amount?: number;
  pattern?: (typeof TOWN_TREE_PATTERNS)[number];
  centre?: (typeof TOWN_TREE_CENTRES)[number];
}
