import type { LandmarkAsset } from "@/city-editor/types/document";

/** One landmark placed with the landmark tool (P9k-3): the asset it was placed from and its transform. The placement
 * of the same id holds its site, footprint and road accesses; its way in from each road is one of `accessPathIds`. */
export interface VectorPlacedLandmark {
  placementId: string;
  assetId: string;
  assetRevision: string;
  /** Radians, counter-clockwise from east, as the mesh editor's landmark instances. */
  rotation: number;
  scale: number;
  accessPathIds: string[];
}

/** The mesh editor's landmark tool in a meshless document: the assets loaded or placed (copied into the document for
 * offline display, as the mesh editor saves them) and the landmarks placed from them, by placement id. */
export interface VectorPlacedLandmarks {
  assets: LandmarkAsset[];
  instances: Record<string, VectorPlacedLandmark>;
}
