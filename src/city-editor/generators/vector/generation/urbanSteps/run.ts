import type { GenerationTimingObserver } from "@/city-editor/generators/generationTiming";
import type {
  PerimeterCellResult,
  PerimeterRequest,
  PerimeterStreetPlan
} from "@/city-editor/generators/vector/generation/perimeterPlan/types";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFabricDetachedLine } from "@/city-editor/types/vector/fabric";

export interface VectorUrbanProfile {
  lanesMs: number;
  facilityMs: number;
  housingMs: number;
  facilityAttempts: number;
  housingAttempts: number;
  regionMs: number;
  curveMs: number;
  starvedFacilities: number;
  cappedFacilities: number;
  housingStop: "demand-met" | "frontage" | "budget" | "placement-cap";
}
/** Optional search caps and a caller-owned profile. Neither is stored in the city document. */
export interface VectorUrbanRun {
  facilityAttempts?: number;
  requestAttempts?: number;
  housingAttempts?: number;
  profile?: VectorUrbanProfile;
  timings?: GenerationTimingObserver;
  /** Sees the document under construction as each timed span ends, to compare two runs (W1 of
   * docs/plan/ce-meshless-widened-frame.md). It must not change the document. */
  inspect?: (phase: string, doc: VectorCityDocument) => void;
  /** False leaves the open land by use to `raiseVectorUrbanLandUse`, run after the town (ce-meshless-deferred-land-use.md). */
  landUse?: boolean;
  progress?: (phase: "lanes" | "facilities" | "housing" | "validation", completed?: number, total?: number) => void;
  /** Each district request with its plans, in order; a worker hands them to the page to keep (async runs only). */
  planned?: (request: VectorUrbanDistrictRequest, results: PerimeterStreetPlan[] | PerimeterCellResult[]) => void;
}
export interface VectorUrbanContinuation {
  retainedPlacements: string[];
  ownedPaths: string[];
  domain: NonNullable<VectorCityDocument["urban"]>["domain"];
  baseGeneration: NonNullable<VectorCityDocument["generation"]>;
  baseConnections: VectorCityDocument["connections"];
  baseContext: VectorCityDocument["context"];
  /** Highest occupancy draw adopted before the edit, when the source kept fabric records. Regeneration keeps the
   * CE street-block layout and adopts at least every lot up to this draw, so unaffected street blocks keep their
   * houses unchanged. */
  fabricDraw?: number;
  /** Cleared lots of the source records, by street block id. */
  fabricCleared?: Record<string, number[]>;
  /** Lines moved to paths in the source records, by district or street block id. */
  fabricDetachedLines?: Record<string, VectorFabricDetachedLine[]>;
}
/** Work a run hands out: the caller plans it (here, or in workers) and passes the results back in job order. */
export type VectorUrbanDistrictRequest = PerimeterRequest;
/** A step of a run that hands out district plans and returns `T`. */
export type UrbanSteps<T> = Generator<PerimeterRequest, T, PerimeterStreetPlan[] | PerimeterCellResult[]>;
/** Ends a timed span of the run. */
export type UrbanTimer = (phase: string) => void;
