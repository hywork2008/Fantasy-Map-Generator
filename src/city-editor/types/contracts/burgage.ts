import type { Point } from "@/city-editor/types/geometry";

/**
 * How a street block is cut into plots (docs/plan/ce-burgage-plot-fabric.md §4). `compact` is the existing
 * house-sized block layout: a dense town of houses. `burgage` lays historical narrow-and-deep plots with yards behind
 * their houses: a village or a small town. `burgage-dense` lays the same plots, halved, and builds their yards over
 * inside the wall as far as the population needs, back to back with the next row: a walled town (plan §8.7).
 * `compact-medium` is the compact layout with larger lane-bounded blocks, about halfway between compact and dense
 * burgage (`compactBlockScale`). `compact-v2` and `compact-medium-v2` are experimental clones of those two patterns
 * used to evaluate medieval block-structure improvements without changing the baseline patterns
 * (docs/plan/ce-meshless-compact-block-improvements.md). `burgage-village` lays an unwalled village of tofts along
 * its roads, with no round site (docs/plan/ce-meshless-roadside-burgage-village.md). `jp-strip-town` lays a Japanese
 * town of the later sixteenth century: a grid of oblong blocks, each two rows of deep strip plots back to back
 * (docs/plan/ce-meshless-japanese-plot-patterns.md §5.4). `jp-clustered-village` lays a Japanese village: homesteads of
 * uneven size along its roads, each within its own ditch (§5.1 there). `jp-moated-village` lays one within a rectangular ring of water (§5.2 there). `jp-castle-town` mixes the compounds of a lord's men and small town
 * houses on the same streets (§5.3 there). `jp-road-town` lines one road with strips, a post town (§5.5 there).
 * `jp-temple-town` sets a temple amid small blocks whose crossings are staggered (§5.6), and `jp-enclosed-town` lays rows
 * on all four sides of square blocks with open ground within (§5.7). `jp-capital-town` lays the chequerboard of a capital
 * such as Kyoto, its square blocks shared between walled mansions and rows of town houses
 * (docs/plan/ce-meshless-japanese-capital-town.md).
 *
 * This table is the one list of the plot patterns: the panels, the saved documents' validation and the shared links
 * read it. `region` groups them in the panel; a city keeps its pattern alone, which names its region. A `village` form is
 * laid along the roads, unwalled, with no round site.
 */
const PLOT_FABRIC_TRAITS = {
  compact: { region: "europe", form: "town" },
  "compact-medium": { region: "europe", form: "town" },
  "compact-v2": { region: "europe", form: "town" },
  "compact-medium-v2": { region: "europe", form: "town" },
  subdivided: { region: "europe", form: "town" },
  burgage: { region: "europe", form: "town" },
  "burgage-dense": { region: "europe", form: "town" },
  "burgage-village": { region: "europe", form: "village" },
  "jp-clustered-village": { region: "japan", form: "village" },
  "jp-moated-village": { region: "japan", form: "village" },
  "jp-road-town": { region: "japan", form: "village" },
  "jp-castle-town": { region: "japan", form: "town" },
  "jp-strip-town": { region: "japan", form: "town" },
  "jp-temple-town": { region: "japan", form: "town" },
  "jp-enclosed-town": { region: "japan", form: "town" },
  "jp-capital-town": { region: "japan", form: "town" }
} as const satisfies Record<string, { region: "europe" | "japan"; form: "town" | "village" }>;
export type PlotFabric = keyof typeof PLOT_FABRIC_TRAITS;
export const PLOT_FABRICS = Object.keys(PLOT_FABRIC_TRAITS) as readonly PlotFabric[];
export const isPlotFabric = (value: unknown): value is PlotFabric =>
  typeof value === "string" && Object.hasOwn(PLOT_FABRIC_TRAITS, value);

/** The culture areas the plot patterns are grouped by. */
export const PLOT_REGIONS = ["europe", "japan"] as const;
export type PlotRegion = (typeof PLOT_REGIONS)[number];
/** The plot pattern an area opens with when none of it was picked yet. */
export const PLOT_REGION_DEFAULTS: Readonly<Record<PlotRegion, PlotFabric>> = {
  europe: "compact-medium-v2",
  japan: "jp-strip-town"
};
/** The culture area of a plot pattern; a city without one has the European compact lots. */
export const plotRegionOf = (fabric: PlotFabric | undefined): PlotRegion =>
  PLOT_FABRIC_TRAITS[fabric ?? "compact"].region;

/** The Japanese towns, laid on a grid, one household to a plot. */
export type JapaneseTownFabric = {
  [K in PlotFabric]: (typeof PLOT_FABRIC_TRAITS)[K] extends { region: "japan"; form: "town" } ? K : never;
}[PlotFabric];
export const isJapaneseTown = (fabric: PlotFabric | undefined): fabric is JapaneseTownFabric =>
  !!fabric && PLOT_FABRIC_TRAITS[fabric].region === "japan" && PLOT_FABRIC_TRAITS[fabric].form === "town";

/** The patterns laid along the roads as a village. */
export type VillageFabric = {
  [K in PlotFabric]: (typeof PLOT_FABRIC_TRAITS)[K]["form"] extends "village" ? K : never;
}[PlotFabric];
export const isVillageFabric = (fabric: PlotFabric | undefined): fabric is VillageFabric =>
  !!fabric && PLOT_FABRIC_TRAITS[fabric].form === "village";
/** The village pattern of a culture area. */
export const VILLAGE_FABRIC: Readonly<Record<PlotRegion, VillageFabric>> = {
  europe: "burgage-village",
  japan: "jp-clustered-village"
};

/** Plot types of the burgage plot fabric (plan §2.3). */
export type BurgageProfileId =
  | "english-burgage"
  | "hofstatt"
  | "binaire"
  | "jp-strip"
  | "jp-castle"
  | "jp-temple"
  | "jp-enclosed"
  | "jp-capital";

/** Where a block lies: inside the walls plots are shallower (plan §2.3, a game adjustment). */
export type BurgageSetting = "intramural" | "extramural";

export interface BurgagePlot {
  /** Stable within its cell plan: the same ring, profile and seed give the same ids. */
  id: string;
  ring: Point[];
  /** The plot's edge on the street or lane it faces. */
  front: [Point, Point];
  frontageMeters: number;
  depthMeters: number;
  /** `plot`: a strip plot. `head`: a binaire house at a block end on the main street. `row`: a binaire house on
   * a cross lane. */
  kind: "plot" | "head" | "row";
  /** The original plot this one was cut from: two halves of a divided plot share it (plan R5). */
  parent: string;
  /** A plot never divided (plan §5.2). */
  undivided: boolean;
}

export interface BurgageLane {
  /** Centre line. */
  points: Point[];
  widthMeters: number;
  /** `back`: back lane behind a single row. `cross`: lane between plots or blocks to the back. `transverse`: a
   * binaire lane across an over-long block. `venelle`: the binaire block's axial drain, not walked. `front`: a path along a roadside village's tofts
   * across its green (docs/plan/ce-meshless-roadside-burgage-village.md V5). */
  kind: "back" | "cross" | "transverse" | "venelle" | "front";
}

export interface BurgageCellPlan {
  profile: BurgageProfileId;
  plots: BurgagePlot[];
  lanes: BurgageLane[];
  /** Land of the block left as garden or open ground: backland, slivers and corners no plot fits. */
  open: Point[][];
}

/** A road out of a village centre, from the centre outward (docs/plan/ce-meshless-roadside-burgage-village.md §5.1).
 * A road through the centre is two arms. */
export interface RoadsideArm {
  id: string;
  points: Point[];
  /** A village's own lane (`layVillageLanes`): its plots are taken only once the roads can take no more. */
  lane?: boolean;
  /** Road distance from the centre to the arm's first point: a lane leaves its road this far out. */
  from?: number;
}

/** A street block of a roadside village (plan §5.3, §5.5): a rectangle on one side of an arm, fronting the road
 * (tier 1) or the back lane behind the first row (tier 2). */
export interface RoadsideBlock {
  id: string;
  armId: string;
  side: "left" | "right";
  tier: 1 | 2;
  ring: Point[];
  /** The block's edge on the road or back lane it fronts. */
  front: [Point, Point];
  depthMeters: number;
  plots: BurgagePlot[];
}

export interface RoadsideLane extends BurgageLane {
  id: string;
  armId: string;
  side: "left" | "right";
}

export interface RoadsideVillagePlan {
  blocks: RoadsideBlock[];
  /** `back`: behind a tier-1 block and its cross lane, meeting the next one end to end. `cross`: from the road to the
   * back lane, before every tier-1 block. Both are keyed by the block id. */
  lanes: RoadsideLane[];
  plots: number;
  /** Dwellings the plots hold by the plan's estimate, against the need. */
  dwellings: number;
  /** Dwellings the roads could not take within their reach (plan §5.6). */
  shortfall: number;
  reasons: "village-capacity"[];
  /** Lawns of the street green before the tofts that face it. */
  greens: Point[][];
}
