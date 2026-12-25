import * as THREE from "three";
import type { ModelQuality } from "@/buildings/modelQuality";
import type { DistrictFabric } from "@/city-editor/generators/blockInfill";
import { createBuildingFrontageResolver } from "@/city-editor/generators/buildingFrontage";
import type { CityTerrain } from "@/city-editor/generators/terrainElevation";
import { collectTownRoads } from "@/city-editor/generators/townRoads";
import { waterPolygons } from "@/city-editor/generators/waterGeometry";
import type { StructureMassing } from "@/city-editor/types/contracts/structureMassing";
import type { CityDocument } from "@/city-editor/types/document";
import { createTownBuildingDetails, type TownBuildingDetails } from "@/city3d/three/buildingDetails";
import type { BvPrototypeCache } from "@/city3d/three/bvInstances";
import type { CityMassingMeshes } from "@/city3d/three/cityMeshes";
import { createTownFacilities, type TownFacilities } from "@/city3d/three/facilityMeshes";
import { createTownRegionalHouseLod, type TownRegionalHouseLod } from "@/city3d/three/regionalHouseLod";
import { createTownSpecialBuildings, type TownSpecialBuildings } from "@/city3d/three/specialBuildingMeshes";
import { type CityStructureMeshes, createStructureMassing } from "@/city3d/three/structureMeshes";
import { createTownWalls, type TownWalls } from "@/city3d/three/townWallMeshes";
import { createTownWells, type TownWells } from "@/city3d/three/wellMeshes";
import type { RoadRibbon } from "@/utils/roadSurface";
import { collectCityStructures, landmarkLotStructures } from "../structureMassing";
import { groundStructures, lotFoundations, rampStructures, stairStructures } from "../terrainMassing";
import { connectWallWalks } from "../wallWalkConnections";
import { collectWellSites } from "../wellSites";
import type { LandLayers } from "./landLayers";
import type { CitySceneInputs, LayerUpdate } from "./layerInputs";

/** Wall runs already contain gate openings; do not block the gate passages themselves. */
function frontageStructurePolygons(parts: readonly StructureMassing[]): [number, number][][] {
  return parts.flatMap(part => {
    if (!["wall", "tower", "landmark"].includes(part.kind) || part.heightMeters <= 1 || part.baseElevationMeters > 0)
      return [];
    if (part.footprint?.length) return [part.footprint];
    const points = part.centerline ?? [];
    return points.slice(1).flatMap((b, i) => {
      const a = points[i];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 0.01) return [];
      const halfWidth = (part.widthMeters ?? 1) / 2;
      const x = ((b[1] - a[1]) / length) * halfWidth,
        y = ((a[0] - b[0]) / length) * halfWidth;
      return [
        [
          [a[0] + x, a[1] + y],
          [b[0] + x, b[1] + y],
          [b[0] - x, b[1] - y],
          [a[0] - x, a[1] - y]
        ] as [number, number][]
      ];
    });
  });
}

/** The sides houses face: the roads, the plots' accesses, and what blocks a front. */
function frontageResolver(
  city: CityDocument,
  fabric: DistrictFabric,
  terrain: CityTerrain | null,
  parts: readonly StructureMassing[]
) {
  let frontageRoads: RoadRibbon[] = [];
  try {
    frontageRoads = terrain?.roads?.ribbons ?? collectTownRoads(city, fabric.lanes);
  } catch {
    // The road layer reports invalid geometry; housing can keep its stable local facade.
  }
  return createBuildingFrontageResolver(
    [
      ...frontageRoads,
      ...(fabric.parcels ?? []).flatMap(parcel =>
        parcel.access.map(access => ({
          centerline: access.points,
          widthMeters: access.widthMeters,
          parcelId: parcel.id
        }))
      )
    ],
    fabric.buildings,
    [...waterPolygons(city), ...frontageStructurePolygons(parts)]
  );
}

interface BuildingParts {
  massing: CityMassingMeshes | null;
  details: TownBuildingDetails | null;
  houses: TownRegionalHouseLod | null;
  /** The massing of the walls, towers and bridges that no model replaces, and what each of its meshes draws. */
  structures: CityStructureMeshes | null;
  structureList: StructureMassing[];
  walls: TownWalls | null;
  special: TownSpecialBuildings | null;
  facilities: TownFacilities | null;
  wells: TownWells | null;
  /** The fabric and quality the buildings were last drawn from. */
  fabric: DistrictFabric | null;
  quality: ModelQuality | null;
}

/** The houses, defences, landmarks, facilities and wells of the town. */
export function createBuildingLayers({
  scene,
  ground,
  prototypes,
  land,
  requestRender
}: {
  scene: THREE.Scene;
  ground: THREE.Mesh;
  prototypes: BvPrototypeCache;
  land: Pick<LandLayers, "waterHeightAt" | "bridges">;
  requestRender: () => void;
}) {
  const parts: BuildingParts = {
    massing: null,
    details: null,
    houses: null,
    structures: null,
    structureList: [],
    walls: null,
    special: null,
    facilities: null,
    wells: null,
    fabric: null,
    quality: null
  };
  let groundedStructures: StructureMassing[] = [];

  /** Puts the next version of a layer into the scene and releases the last: prototypes both use survive. */
  function swap<T extends { group: THREE.Object3D; dispose(): void }>(last: T | null, next: T): T {
    if (last) {
      scene.remove(last.group);
      last.dispose();
    }
    scene.add(next.group);
    return next;
  }

  function drawFacilities({ appearanceCity, fabric, quality, terrain }: CitySceneInputs): void {
    parts.facilities = swap(
      parts.facilities,
      createTownFacilities(
        appearanceCity,
        fabric,
        groundedStructures,
        prototypes,
        quality,
        terrain ?? undefined,
        land.waterHeightAt
      )
    );
  }

  function drawHouses(inputs: CitySceneInputs, structures: readonly StructureMassing[]): void {
    const { appearanceCity, fabric, quality, terrain, urbanLod } = inputs;
    const frontage = frontageResolver(appearanceCity, fabric, terrain, structures);
    const foundation = terrain?.relief ? terrain.foundationAt : undefined;
    if (parts.houses?.refresh(fabric.buildings, foundation, quality, frontage)) return;
    parts.houses?.dispose();
    parts.houses = createTownRegionalHouseLod(fabric.buildings, prototypes, foundation, quality, frontage, urbanLod);
    scene.add(parts.houses.group);
    parts.massing = parts.houses.massing;
    parts.details?.dispose();
    parts.details?.group.removeFromParent();
    parts.details = createTownBuildingDetails(fabric.buildings, foundation, urbanLod);
    scene.add(parts.details.group);
  }

  function drawBuildings(inputs: CitySceneInputs): void {
    // Defenses and special buildings must use the same automatic culture as the housing preview.
    const { appearanceCity: city, fabric, quality, terrain } = inputs;
    parts.fabric = fabric;
    parts.quality = quality;
    const structures = [...collectCityStructures(city), ...landmarkLotStructures(fabric.buildings)];
    drawHouses(inputs, structures);
    parts.structures?.dispose();
    if (parts.structures) scene.remove(parts.structures.group);
    groundedStructures = connectWallWalks(
      terrain
        ? [
            ...groundStructures(structures, terrain),
            ...lotFoundations(fabric.buildings, terrain),
            ...rampStructures(terrain),
            ...stairStructures(terrain)
          ]
        : structures
    );
    const special = swap(parts.special, createTownSpecialBuildings(city, groundedStructures, prototypes, quality));
    parts.special = special;
    const walls = swap(parts.walls, createTownWalls(city, groundedStructures, prototypes, quality, requestRender));
    parts.walls = walls;
    drawFacilities(inputs);
    parts.structureList = groundedStructures.filter(
      part =>
        !special.replaced.has(part.id) &&
        !walls.replaced.has(part.id) &&
        !parts.facilities!.replaced.has(part.id) &&
        !land.bridges?.replaced.has(part.id)
    );
    parts.structures = createStructureMassing(parts.structureList);
    scene.add(parts.structures.group);
    parts.wells = swap(parts.wells, createTownWells(collectWellSites(city, fabric), terrain?.heightAt, prototypes));
    if (ground.parent) {
      ground.geometry.dispose();
      ground.geometry = new THREE.CircleGeometry(Math.max(20, city.frame.extentMeters), 64);
    }
  }

  return {
    parts: parts as Readonly<BuildingParts>,
    /** Houses drawn for another level of simplification cannot be refreshed in place. */
    dropHouses(): void {
      parts.houses?.dispose();
      parts.houses = null;
    },
    update(inputs: CitySceneInputs): LayerUpdate {
      if (inputs.plan.buildings) return () => drawBuildings(inputs);
      // Mill wheels follow the water.
      return inputs.plan.water ? () => drawFacilities(inputs) : null;
    },
    dispose(): void {
      parts.details?.dispose();
      parts.structures?.dispose();
      parts.walls?.dispose();
      parts.wells?.dispose();
      parts.special?.dispose();
      parts.houses?.dispose();
      parts.facilities?.dispose();
    }
  };
}

export type BuildingLayers = ReturnType<typeof createBuildingLayers>;
