import type { GeoJsonDocument, GeoJsonImportPlan } from "./geoJsonImport";

export interface GeoJsonApplyOptions {
  /**
   * `keep`: the map's towns stay and come under the new states; one on the cell of a town from the file becomes
   * that town. `remove`: only the file's towns remain, with a capital for each state that has none.
   */
  readonly existingTowns: "keep" | "remove";
  /** Divides the land the file gives no province, in states with two towns or more there. */
  readonly generateProvinces: boolean;
  /** Raises armies for the new states. Without it they have none. */
  readonly generateMilitary: boolean;
  /**
   * Turns the map's `ruralUrbanMigration` to "megacity" when the file gives towns their people: great towns of
   * the past lived on migrants and shrink without them. Without it the map keeps its own setting.
   */
  readonly enableTownMigration: boolean;
}

export const DEFAULT_GEO_JSON_APPLY_OPTIONS: GeoJsonApplyOptions = {
  existingTowns: "keep",
  generateProvinces: true,
  generateMilitary: true,
  enableTownMigration: true
};

/** A document and the plan made from it for the map as it is now. */
export interface GeoJsonApplyRequest {
  readonly document: GeoJsonDocument;
  readonly plan: GeoJsonImportPlan;
  readonly options: GeoJsonApplyOptions;
}

export type GeoJsonApplyIssue =
  /** The place has no water for the port asked for; the town has none. */
  | { readonly code: "no-port"; readonly name: string }
  /** The map has no culture or religion of this name. */
  | { readonly code: "unknown-culture" | "unknown-religion"; readonly name: string };

/** Ids on the map by the index in the document; 0 for what was not placed. */
export interface GeoJsonApplyResult {
  readonly states: readonly number[];
  readonly provinces: readonly number[];
  readonly towns: readonly number[];
  readonly markers: readonly number[];
  /** Towns founded as capitals of states that had no town. */
  readonly foundedCapitals: readonly number[];
  readonly issues: readonly GeoJsonApplyIssue[];
}
