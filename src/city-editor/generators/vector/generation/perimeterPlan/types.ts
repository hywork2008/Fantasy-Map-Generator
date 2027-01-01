import type { BurgagePlanContext } from "@/city-editor/generators/burgage/perimeterCell";
import type { OrganicStreetCell } from "@/city-editor/generators/organicBlocks";
import type { JapaneseTownFabric, VillageFabric } from "@/city-editor/types/contracts/burgage";
import type { InfillLane } from "@/city-editor/types/contracts/localInfill";
import type { Point } from "@/city-editor/types/document";
import type { VectorFabricCell, VectorFabricDistrict } from "@/city-editor/types/vector/fabric";
import type { VectorBlock } from "@/city-editor/types/vector/generation";

export type FabricLine = { points: Point[]; widthMeters: number };
export interface CellPlan {
  id: string;
  districtId: string;
  ring: Point[];
  lanes: FabricLine[];
  attachments: VectorFabricCell["attachments"];
  mouths: VectorFabricCell["mouths"];
  /** Burgage plots (docs/plan/ce-burgage-plot-fabric.md); absent on compact street blocks. */
  plots?: { ring: Point[]; front: [Point, Point]; kind: "plot" | "head" | "row" }[];
  /** Binaire venelles (plan §5.7). */
  drains?: FabricLine[];
}
export interface DistrictPlan {
  id: string;
  outline: Point[];
  boundaries: VectorFabricDistrict["boundaries"];
  streets: FabricLine[];
  mouths: VectorFabricDistrict["mouths"];
  cells: CellPlan[];
  /** Streets along the open country, by index (`withBackStreets`): no door opens onto one, and it is kept only where it
   * joins others. */
  back?: ReadonlySet<number>;
}
export interface VectorPerimeterPlan {
  districts: DistrictPlan[];
  /** `rear`: a burgage rear house (B5), built only once the town's front houses fall short. `farmstead`: a village
   * toft's buildings share it; its `outbuilding`s (a barn, a byre) house no one and stand only with the toft's house
   * (docs/plan/ce-meshless-roadside-burgage-village.md §14.2). */
  houses: {
    cellId: string;
    districtId: string;
    polygon: Point[];
    draw: number;
    rear?: true;
    farmstead?: string;
    outbuilding?: true;
    /** Homes of a long house, where the town's other houses have one (`oneHousehold`). */
    households?: number;
  }[];
  /** Parcels of every street block, for district classification and residual land. */
  blocks: VectorBlock[];
  laneWidthMeters: number;
  /** Street blocks laid out as burgage plots (v19). */
  plotFabric?: "burgage" | "burgage-dense" | VillageFabric | JapaneseTownFabric;
  /** Compact street blocks with larger lane-bounded blocks (v61), experimental v2 compact patterns (v67/v68),
   * or gapless line-subdivided blocks (v69). */
  compactFabric?: "compact-medium" | "compact-v2" | "compact-medium-v2" | "subdivided";
  /** A village of single-storey houses, one household each (roadside village plan §14.2). */
  village?: true;
  /** A town of single-storey houses, one household to a plot (docs/plan/ce-meshless-japanese-plot-patterns.md §3.2, a
   * game assumption). */
  oneHousehold?: true;
}
/** Everything a district plan reads, in plain data: it crosses to a worker unchanged. */
export interface PerimeterPlanContext {
  roads: { points: Point[]; frontage: number }[];
  frontageReach: number;
  seed: string;
  laneWidthMeters: number;
  walls: [Point, Point][];
  hub: Point;
  extentMeters: number;
  /** The mesh editor's classic plan (P4d): each district filled by its classic block infill, no organic streets. */
  classic?: boolean;
  /** Street blocks of burgage plots instead of compact lots (docs/plan/ce-burgage-plot-fabric.md). */
  burgage?: BurgagePlanContext;
  /** The land between the roads is one street block already (a town on a grid): no street is laid within it. */
  wholeBlocks?: boolean;
  /** Edge-length multiplier of compact lane-bounded blocks (`compactBlockScale`); absent means 1. */
  blockScale?: number;
  /** Experimental compact-v2 improvements (docs/plan/ce-meshless-compact-block-improvements.md). */
  compactV2?: { reach: number };
  /** Experimental gapless line-subdivision plot pattern (2D prototype). */
  subdivided?: { reach: number };
  /**
   * The ground's heights on a grid over the town, rivers' valleys included: streets follow its contours
   * (docs/plan/ce-meshless-natural-relief.md §6.6). Plain data, so the context still crosses to the district workers.
   */
  ground?: GroundGrid;
}
/** One reachable skeleton block without holes, with its stable district id. */
export interface PerimeterDistrictJob {
  districtId: string;
  outline: Point[];
  /** Outline edges against another district's edge with nothing between them (a slit cut through a hole): one
   * street serves both, laid by the district that `keep`s it and fronted by the other. */
  neighbours?: { edge: number; keep: boolean }[];
  /** Outline edges along a facility's ground: its door may open onto the street there, which is always laid. */
  facilitySides?: number[];
}
export interface PerimeterDistrictResult {
  district: DistrictPlan;
  blocks: VectorBlock[];
  houses: VectorPerimeterPlan["houses"];
}
export interface GroundGrid {
  origin: Point;
  step: number;
  columns: number;
  rows: number;
  /** Row-major, metres. */
  heights: number[];
}
/** A district's streets and street blocks, before any street block is laid out. */
export interface PerimeterStreetPlan {
  districtId: string;
  outline: Point[];
  boundaries: VectorFabricDistrict["boundaries"];
  streets: InfillLane[];
  cells: OrganicStreetCell[];
}
/** One street block with the district streets near it, by their index in the district. */
export interface PerimeterCellJob {
  districtId: string;
  cell: OrganicStreetCell;
  nearby: { index: number; street: InfillLane }[];
}
export interface PerimeterCellResult {
  cell: CellPlan;
  blocks: VectorBlock[];
  houses: VectorPerimeterPlan["houses"];
}
/** Work a generation hands out: district streets first, then every street block. Both are pure in their
 * arguments and answered in job order, so where they run never changes the document. */
export type PerimeterRequest =
  | { kind: "streets"; context: PerimeterPlanContext; jobs: PerimeterDistrictJob[] }
  | { kind: "cells"; context: PerimeterPlanContext; jobs: PerimeterCellJob[] };
