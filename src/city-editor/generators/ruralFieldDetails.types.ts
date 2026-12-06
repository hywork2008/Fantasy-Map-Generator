import type { RuralFieldSettings, RuralFieldSystem } from "@/city-editor/types/contracts/ruralFields";
import type { Point } from "@/city-editor/types/primitives";
import type { RuralFieldInput } from "./ruralFieldPlan";

export interface DetailedRuralFieldInput extends RuralFieldInput {
  profiler?: import("@/city-editor/utils/ruralFieldProfiler").RuralFieldProfiler;
  system: RuralFieldSystem;
  settings?: RuralFieldSettings;
  /** The physical domain can extend beyond this rendering window. */
  visibleFrame?: Point[];
  unsuitableAreaM2?: number;
}
