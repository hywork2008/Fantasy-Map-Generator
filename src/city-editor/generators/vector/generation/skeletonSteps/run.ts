import type { DeferredInnerWall } from "@/city-editor/generators/vector/generation/innerWall";
import type { ResolvedCastlePlacementMode, ResolvedFortApproachMode } from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";

export interface VectorGenerationResult {
  document: VectorCityDocument;
  stages: { id: "inputs" | "skeleton" | "regions"; document: VectorCityDocument }[];
}
export interface VectorSkeletonOptions {
  /** An urban pass follows at once (a whole city): work it redoes or drops is skipped. */
  urbanFollows?: boolean;
  /** The share of its plots the town that follows builds on (`VectorUrbanSettings.lotOccupancy`): a moated village is
   * dug wide enough for it. */
  lotOccupancy?: number;
}
export interface SkeletonPass extends VectorSkeletonOptions {
  /** Castle sites that cut an approach off from the centre in an earlier pass: the next pass sites elsewhere. */
  castleAvoid?: VectorPolygon[];
  /** Every site tried cut the town apart: this pass raises no castle. */
  castleUnplaced?: boolean;
}
/** A castle precinct reserved before the streets that leaves an approach without a way to the centre. */
export class CastleBlockedError extends Error {
  constructor(readonly site: VectorPolygon) {
    super("fixed-port-unreachable");
  }
}
/** A skeleton under construction: the steps of `skeletonSteps/` lay it in the order `pipeline.ts` calls them. */
export interface SkeletonTown {
  /** The document as the last step left it: a step may replace it. */
  doc: VectorCityDocument;
  readonly settings: VectorGenerationSettings;
  readonly options: SkeletonPass;
  /** An unwalled town laid out in uneven blocks (docs/plan/ce-meshless-unwalled-irregular-town.md): its roads are routed
   * on the round site before anything stands in their way. A wall picked after all takes the round town. */
  readonly patches: boolean;
  /** A skeleton for the compound engine (docs/plan/ce-meshless-burg-group-generation.md §4.0): the castle, roads and
   * waters of a fort without the town's dressing. */
  readonly compound: boolean;
  readonly center: Point;
  /** The paths the input brought. */
  readonly before: ReadonlySet<string>;
  readonly stages: VectorGenerationResult["stages"];
  readonly diagnostics: VectorGeneration["diagnostics"];
  /** Ends a timed span of the run. */
  readonly timed: (phase: string) => void;
}
/** What the town wall leaves to the later steps. */
export interface SkeletonEnclosure {
  /** Fixed roads continued through a wall shape by a generated approach; their own ends are no route ports. */
  extended: Set<string>;
  /** A bastioned wall's bastions, as many as its size needs (`vectorBastionCount`). */
  wallSides?: number;
  /** A wall holding a share of the town (P9h-3): the line it would take round the whole town. */
  wallTown?: Point[];
  deferredInner?: DeferredInnerWall;
}
/** Where the castle goes, as the steps settle it. */
export interface SkeletonCastle {
  /** The placements to try, the preferred one first. */
  order: readonly ResolvedCastlePlacementMode[];
  placement?: ResolvedCastlePlacementMode;
  existingHill: boolean;
  /** Ground before the castle's gate that the streets keep off. */
  approachKeepOut?: VectorPolygon;
  approach?: ResolvedFortApproachMode | "none";
}
