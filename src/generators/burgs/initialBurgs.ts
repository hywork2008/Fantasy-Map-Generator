import type { Quadtree } from "d3-quadtree";
import type { AppServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import type { Burg } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import type { SettlementNode } from "@/types/settlementFoundation";

/** The towns of a new map while they are founded: capitals first, then the other towns. */
export interface InitialBurgs {
  readonly world: WorldContext;
  readonly viewContext: Readonly<ViewContext>;
  readonly appServices: AppServices;
  readonly pack: PackedGraph;
  /** burgs[0] is a sentinel 0, the array is 1-indexed. Replaced when the capitals are placed anew. */
  burgs: Burg[];
  /** Positions of the founded towns. */
  quadtree: Quadtree<[number, number]>;
  readonly populatedCells: PackedGraph["cells"]["i"];
  readonly plannedNodes: readonly SettlementNode[];
  /** Standard maps keep the legacy pool of all suitable cells. */
  readonly preservesLegacyCandidates: boolean;
  readonly dwarfHoldEntranceCells: ReadonlySet<number>;
}
