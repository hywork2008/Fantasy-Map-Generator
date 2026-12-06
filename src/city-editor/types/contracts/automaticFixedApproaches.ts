import type { CityDocument } from "@/city-editor/types/document";

export interface AutomaticFixedApproachResult {
  document: CityDocument;
  diagnostics: readonly { facilityId: number; side: "A" | "B"; status: "adopted" | "unresolved"; reason?: string }[];
}
