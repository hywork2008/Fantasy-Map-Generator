import type { FixedApproachInput } from "@/city-editor/types/fixedApproachInput";
import type { ApproachCorridor } from "@/generators/approachCorridorSearch";

export type FixedApproachRequest = Omit<FixedApproachInput, "otherWater" | "supportsDryFootprint" | "allowsMeshEdge">;

export interface SavedFixedApproach {
  id: string;
  request: FixedApproachRequest;
  corridor: ApproachCorridor;
  geometryVersion: number;
}
