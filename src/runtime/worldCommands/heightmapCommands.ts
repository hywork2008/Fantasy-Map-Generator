import type { LegacyMutationOutcome } from "./commit";

export type HeightmapFinalizeMode = "erase" | "keep" | "risk";

export interface FinalizeHeightmapRequest {
  readonly mode: HeightmapFinalizeMode;
}

export interface FinalizeHeightmapCommand {
  readonly type: "heightmap.finalize";
  readonly payload: FinalizeHeightmapRequest;
}

/** Transitional generator adapter for the synchronous heightmap rebuild. */
export type HeightmapFinalizeHandler = (request: FinalizeHeightmapRequest) => LegacyMutationOutcome<readonly number[]>;
