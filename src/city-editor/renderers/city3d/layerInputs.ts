import type { ModelQuality } from "@/buildings/modelQuality";
import type { DistrictFabric } from "@/city-editor/generators/blockInfill";
import type { CityTerrain } from "@/city-editor/generators/terrainElevation";
import type { CityDocument } from "@/city-editor/types/document";
import type { planCity3dRefresh } from "@/city3d/three/waterMeshes";
import type { treeSeason } from "@/city3d/treeSeason";

/** What one refresh of the 3D view draws, prepared once and read by every layer. */
export interface CitySceneInputs {
  city: CityDocument;
  /** The city with the housing preview's culture, which its defences and special buildings must share. */
  appearanceCity: CityDocument;
  fabric: DistrictFabric;
  quality: ModelQuality;
  season: ReturnType<typeof treeSeason>;
  /** Whether trees and fields outside the town may drop detail with distance, and whether that choice changed. */
  outskirtsLod: boolean;
  outskirtsChanged: boolean;
  urbanLod: boolean;
  terrain: CityTerrain | null;
  terrainChanged: boolean;
  /** Which of the buildings, the water and the roads are drawn again. */
  plan: ReturnType<typeof planCity3dRefresh>;
}

/** Draws a layer again, or null when it is up to date. All updates are decided before the first one runs. */
export type LayerUpdate = (() => void) | null;
