import type { WorldContext } from "@/context/worldContext";
import type { SettlementGeometrySession } from "@/services/settlementGeometrySession";
import type { FractalizedShape } from "@/utils/coastlineFractal";
import type { Point } from "../voronoi";

/** What the steps of one town placement pass share. The burg module is the one implementation. */
export interface PlacementWork {
  readonly worldContext: WorldContext;
  /** Burgs founded as overseas harbours: keep the town on the cell centre; the anchor sits at sea. */
  readonly landmassPortBurgIds: Set<number>;
  geometrySession?: SettlementGeometrySession;
  /** Part of shiftSteps now running; fmg:perf attributes each async step to it. */
  shiftPhase: string;
  /**
   * Harbour model (H3): provisional population at or above which an estuary town that cannot reach
   * both waters keeps its sea port (the upper third of this pass's port candidates; capitals always).
   */
  largePortPopulation: number;
  /** Positions of already placed river sites, taken before port promotion moves the burg to the coast. */
  readonly reservedRiverSites: Map<number, Point>;
  /** Towns given Rres only for their road gates by the last shift (H5): a later shift siting them as
   * harbours reserves their radius anew, not from this one. */
  readonly gateOnlyReservations: Set<number>;
  /** Drawn coast shapes per feature, built once per generation pass. */
  readonly shoreShapes: Map<number, FractalizedShape | null>;
  shoreShapesFeatures?: unknown;
}
