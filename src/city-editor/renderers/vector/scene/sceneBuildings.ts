import type { BuildingAppearance } from "@/buildings/appearance/types";
import type { BuildingMassing } from "@/city-editor/types/contracts/buildingMassing";
import type { CityElement } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { BvDefinition } from "@/city3d/three/bvInstances";
import type { JapaneseTownSite } from "@/city3d/three/japaneseTownMeshes";
import type { VillageHouseSite } from "@/city3d/three/villageHouseMeshes";
import type { HouseBatch } from "./sceneGeometry";

/** An invisible envelope of a placed model, for the pick ray and the selection outline. */
export interface ObjectMarker {
  id: string;
  modelId: string;
  position: readonly [number, number];
  angle: number;
  elevation: number;
  width: number;
  depth: number;
  height: number;
  /** The model whose height is not known yet: `height` stands for it. */
  unmeasured?: BvDefinition;
}

/** A house drawn as walls and roof from its massing. */
export interface MassingHouse {
  id: string;
  lot: { polygon: Point[]; massing: BuildingMassing; appearance?: BuildingAppearance };
  elevation: number;
  door: [Point, Point] | undefined;
  /** Its Blender-built models, if it has any: the building, and what stands in its precinct. */
  models?: JapaneseTownSite[];
}

/** The buildings the surfaces ask for, drawn together once every surface was read. */
export interface SceneBuildings {
  /** Catalogue placements (church, stalls, civic furniture) for the object layer. */
  objectItems: CityElement[];
  objectHeights: Map<string, number>;
  objectMarkers: ObjectMarker[];
  /** Generated houses share one mesh per colour, height and tile: draw calls grow with area, not houses. */
  houseBatches: Map<string, HouseBatch>;
  villageHouses: VillageHouseSite[];
  villageWorkshops: VillageHouseSite[];
  massingHouses: MassingHouse[];
}

export function createSceneBuildings(): SceneBuildings {
  return {
    objectItems: [],
    objectHeights: new Map(),
    objectMarkers: [],
    houseBatches: new Map(),
    villageHouses: [],
    villageWorkshops: [],
    massingHouses: []
  };
}
