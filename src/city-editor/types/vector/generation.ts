import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorNode, VectorPath } from "./document";
export interface VectorPolygon {
  outer: Point[];
  holes: Point[][];
}
export interface VectorSite {
  kind: "fmg" | "synthetic";
  id: string;
  revision: number;
  transform: { originMapUnits: Point; metersPerMapUnit: number; localAxes: "east-north" };
  center: Point;
  domain: VectorPolygon[];
  /** An open town's own land, as it stood before the roadside strips beyond it joined the domain (P9e). A walled town
   * is bounded by its wall instead, but for one whose wall holds a share of it (P9h-3): its own land is the wall's
   * town and the residential outskirts round it. */
  edge?: VectorPolygon[];
  water: { id: string; riverPathId?: string; polygons: VectorPolygon[] }[];
  fixedPaths: VectorPath[];
  crossings: {
    id: number;
    riverId: number;
    geometryVersion: number;
    bridgeId: string;
    routeIds: number[];
    waterA: Point;
    waterB: Point;
    deckA: Point;
    deckB: Point;
    approachA: Point;
    approachB: Point;
  }[];
  descriptor?: BurgSiteDescriptor;
}
/** Where a culture buries its dead (the mesh editor's cemetery zoning, `wards.ts`): beside the church, outside the
 * town along an approach road, or on a river bank. */
export type VectorBurialSite = "churchyard" | "extramural" | "riverbank" | "none";
/** What a town's civic centre holds. */
export interface VectorCivicOptions {
  plaza: boolean;
  temple: boolean;
  burial?: VectorBurialSite;
  /** A capital (docs/plan/ce-meshless-burg-group-generation.md §5.2.5): a plaza a third wider and a church of at least
   * the large town church's tier (3). */
  capital?: boolean;
  /** A capital without its castle: its palace or government hall on the plaza's far side from the church. */
  palace?: boolean;
  /** The square, church and churchyard laid by a plan drawn on the seed and turned to the main road
   * (docs/plan/ce-meshless-town-churches-and-squares.md §3). Absent: every town's the same.
   * `compact`: only plans that reach no farther from the crossroads than that one, for an old town's inner wall to hold. */
  varied?: boolean | "compact";
}
export interface VectorGenerationSettings {
  seed: string;
  roadWidthMeters: number;
  clearanceMeters: number;
  branches: number;
  wall: "none" | "rectangle" | "ellipse" | import("@/city-editor/types/generation").WallShape;
  /** `polygon` and `bastioned` walls: number of sides (3–12). */
  wallSides?: number;
  /** Generated wall material; sets its thickness and 3D body. Absent keeps the 2 m wall of a preset. */
  wallMaterial?: "stone" | "wood";
  /** The mesh editor's curtain tower spacing (`GenerationSettings.wallTowerSpacingMeters`). Absent is 50 m. */
  wallTowerSpacingMeters?: number;
  /** Double walls (P4b): an old-town wall of the same outline holding `share` of the walled area, standing or
   * razed to a boulevard; built after the streets (outer-first, default) or before them. */
  /** The mesh editor's concentric town plans (P4d): ring and radial streets laid before the routed streets.
   * Absent is the organic plan. */
  layout?: "circulade" | "bram" | "classic";
  /** A castle raised by the mesh editor's siting and style rules (P4e). */
  castle?: {
    position: "auto" | "edge" | "central";
    size: "auto" | "small" | "standard" | "large";
    /** The mesh editor's relationship to the town walls (P9h-1): `integrated` stands the castle on the wall line,
     * `detached` keeps it an enclosure of its own (in the town, or apart on a height). Absent is `auto`. */
    relationship?: "integrated" | "detached";
    /** The mesh editor's castle form (P9h-2): a classic castle's keep and bailey, or its range round a court. Absent
     * is `auto` (drawn from the seed). Other styles lay their own buildings, as in the mesh editor. */
    form?: "keep-bailey" | "courtyard";
    /** The mesh editor's castle ground (P9h-2): a level platform over the precinct's highest ground, edged by a cliff
     * or an earth slope. Absent is the natural ground. */
    ground?: "cliff" | "slope";
    /** The platform's rise over that ground; absent is 12 m on a level site and none on relief, as in the mesh editor. */
    groundRiseMeters?: number;
    moat?: boolean;
    style?: string;
    /** Castle placement relative to the town wall (ce-meshless-castle-placement-variants.md). Absent is `auto`. */
    placementMode?: import("@/city-editor/types/castle").CastlePlacementMode;
    /** Local natural landform built for the castle site. Absent is `auto`. */
    siteTerrain?: import("@/city-editor/types/castle").CastleSiteTerrain;
    /** Gate approach pattern for forts and terrain-castles (Phase F3). Absent is `auto`. */
    approachMode?: import("@/city-editor/types/castle").FortApproachMode;
    /** The castle stands on the ground as it lies, each part on a footing of its own, only its court levelled
     * (docs/plan/ce-meshless-natural-fort-terrain.md §5.2). `ridge`: a Japanese hill castle, its wards levelled along
     * a ridge (docs/plan/ce-meshless-japanese-hill-castles.md). Absent: on a floor or tiers. */
    footing?: "ground" | "ridge";
    /** Effective gate approach written back when measurement-based fallback overrides the initial mode (Phase T4). */
    resolvedApproach?: import("@/city-editor/types/castle").ResolvedFortApproachMode | "none";
    /** A fort's garrison, housed in the castle: `auto` sizes the castle for it (castle overhaul §6). */
    garrison?: number;
    /** Resolved castle placement written back after generation so restyling and 3D stay consistent. */
    placement?: import("@/city-editor/types/castle").ResolvedCastlePlacementMode;
  };
  /** A fort (FMG's `fort` burg group, castle overhaul §6): the castle is the place, its garrison lives in it, and the
   * rest of its people in a few houses before its gate. No town wall, plaza or shanty. */
  settlement?: "fort";
  /** The resolved settlement group (docs/plan/ce-meshless-burg-group-generation.md §4.1). A fort writes
   * `settlement: "fort"` beside it, and a document with that alone reads as a fort. */
  settlementGroup?: import("@/city-editor/types/generationSettings").ResolvedSettlementGroup;
  /** Broad stronghold terrain archetype selection persisted on fort generation (Phase T5). */
  fortTerrain?: import("@/city-editor/types/generationSettings").FortTerrainSetting;
  /** A wet town moat round the outer wall, bridged on every road (P4c-2). */
  townMoat?: boolean;
  innerWall?: { share: number; state: "standing" | "razed"; order?: "outer-first" | "inner-first" };
  /** Share of the town's land a single outer wall holds (P9h-3, the mesh editor's walled share); the rest stands
   * outside it as residential outskirts. Omitted: the wall holds the whole town. */
  wallShare?: number;
  /** A sea harbour raised on the coast by the mesh editor's harbour and ship planners (P5b). */
  port?: boolean;
  /** The sea side of the town wall (P5b-2): absent or `seaWall` closes it along the shore. */
  wallCoast?: "seaWall" | "open" | "opening";
}
/** The land a terrain, or a fort on it, is generated on (docs/plan/ce-meshless-terrain-mode.md §5.2). */
export interface VectorTerrainTaskSettings {
  seed: string;
  extentMeters?: number;
  historicalPeriod?: import("@/city-editor/types/primitives").HistoricalPeriod;
  descriptor?: BurgSiteDescriptor;
  terrainGeneration?: Partial<import("@/city-editor/types/generationSettings").TerrainGenerationSettings>;
  forestSettings?: Partial<import("@/city-editor/types/contracts/forest").ForestSettings>;
  reliefScale?: number;
  /** Ground for a fort: the landform names the country instead of `terrainGeneration.archetype`. */
  fort?: FortGroundChoice;
}

/** A fort's natural ground as chosen (docs/plan/ce-meshless-natural-fort-terrain.md §4). */
export interface FortGroundChoice {
  landform: import("@/city-editor/types/generationSettings").FortTerrainArchetype;
  reliefClass?: import("@/city-editor/types/generationSettings").FortReliefSetting;
  river: boolean;
  sea: boolean;
  /** The castle to lay on it, and the people of the fort; the land alone without. */
  castle?: VectorGenerationSettings;
  population?: number;
}

export interface VectorBlock extends VectorPolygon {
  id: string;
  areaMeters2: number;
  frontage: { pathId: string; from: Point; to: Point; lengthMeters: number }[];
  reachable: boolean;
}
export interface VectorGeneration {
  algorithm: "vector-skeleton-v1";
  sourceRevision: number;
  settings: VectorGenerationSettings;
  pathRevisions: Record<string, number>;
  connectionFingerprint: string;
  blocks: VectorBlock[];
  /** `reason`: the check that refused it, where the generator knows (docs/analytics/ce-meshless-fmg-20261205.md E). */
  diagnostics: { code: string; entityId: string; severity: "warning" | "error"; reason?: string }[];
  inputRevision: number;
  inputNodes: VectorNode[];
  /** A fort on natural ground (docs/plan/ce-meshless-natural-fort-terrain.md): the choices its land was laid from,
   * without its descriptor (the site's) and castle (`settings`'). */
  ground?: VectorTerrainTaskSettings;
}
