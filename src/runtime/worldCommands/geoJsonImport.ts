import type { GeoJsonApplyRequest, GeoJsonApplyResult } from "@/types/geoJsonApply";
import type { LegacyMutationOutcome } from "./commit";

/** Replaces the states, and with them the provinces, roads and armies, by those of a planned GeoJSON import. */
export interface ImportGeoJsonCommand {
  readonly type: "world.importGeoJson";
  readonly payload: GeoJsonApplyRequest;
}

/**
 * The generators' side of the command (generators/geoJsonApply.ts). It changes the live world step by step: a
 * caller must be able to restore it, as `simulation/geoJsonImport.ts` does.
 */
export type GeoJsonImportHandler = (request: GeoJsonApplyRequest) => LegacyMutationOutcome<GeoJsonApplyResult>;
