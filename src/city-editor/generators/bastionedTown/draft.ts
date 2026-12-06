// Generation-only bundle. The saved document keeps `plan` and drops the skeleton copy.

import type { Skeleton } from "@/city-editor/generators/generation/skeleton/contracts";
import type { BastionedTownPlan, Point } from "@/city-editor/types/document";

export interface BastionedTownDraft {
  plan: BastionedTownPlan;
  skeleton: Skeleton;
  evaluations: number;
  citadelSquare?: Point[];
  meshRing: Point[];
  bastionVertices: Array<[number, number]>;
  curtainVertices: Array<[number, number]>;
}
