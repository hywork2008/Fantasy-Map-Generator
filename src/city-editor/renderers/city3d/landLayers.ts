import * as THREE from "three";
import type { DistrictFabric } from "@/city-editor/generators/blockInfill";
import { riverRibbons } from "@/city-editor/generators/bridgeDeck";
import { RIVER_DROP_MIN, riverDropMeters } from "@/city-editor/generators/riverSurface";
import { type CityTerrain, cityTerrain, cityTerrainStamp } from "@/city-editor/generators/terrainElevation";
import { collectTownRoads, townRoadStamp } from "@/city-editor/generators/townRoads";
import { townWaterStamp } from "@/city-editor/generators/townWater";
import { waterPolygons } from "@/city-editor/generators/waterGeometry";
import type { ForestPlan } from "@/city-editor/types/contracts/forest";
import type { CityDocument } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import { WATER_Y } from "@/city3d/core/waterGeometry";
import { createTownBridges, type TownBridges } from "@/city3d/three/bridgeMeshes";
import { createTownRoads, roadStampChanged, type TownRoadMeshes } from "@/city3d/three/roadMeshes";
import {
  createTownWater,
  planCity3dRefresh,
  type TownWaterMeshes,
  townWaterHeightAt,
  waterStampChanged
} from "@/city3d/three/waterMeshes";
import type { RoadRibbon } from "@/utils/roadSurface";
import type { CitySceneInputs, LayerUpdate } from "./layerInputs";

/** The relief, the water, the roads and the bridges. */
export function createLandLayers(scene: THREE.Scene, ground: THREE.Mesh) {
  let terrain: CityTerrain | null = null;
  let terrainStamp: string | null = null;
  let water: TownWaterMeshes | null = null;
  let waterStamp: string | null = null;
  let roads: TownRoadMeshes | null = null;
  let roadStamp: string | null = null;
  let roadWarned: string | null = null;
  let bridges: TownBridges | null = null;
  let stamps = { water: "", roads: "" };
  let riverDrop = RIVER_DROP_MIN;

  const waterHeightAt = (point: Point) => (water ? townWaterHeightAt(water, point) : WATER_Y);

  /** Shapes the terrain again when the site, its roads or the draw settings changed. */
  function updateTerrain(
    city: CityDocument,
    fabric: DistrictFabric,
    settings: { terrainSpacing: number | "auto"; riverDrop: number }
  ): boolean {
    riverDrop = settings.riverDrop;
    const drop = riverDropMeters(riverDrop);
    stamps = { water: `${townWaterStamp(city)}|${drop}`, roads: townRoadStamp(city, fabric.lanes) };
    const stamp = `${cityTerrainStamp(city)}|${stamps.roads}|${settings.terrainSpacing}|${drop}`;
    if (stamp === terrainStamp) return false;
    let ribbons: RoadRibbon[] | undefined;
    try {
      ribbons = collectTownRoads(city, fabric.lanes);
    } catch {
      // Reported once by the road meshes below; the terrain stays ungraded.
    }
    terrain = cityTerrain(city, { roads: ribbons, renderSpacing: settings.terrainSpacing, riverDropMeters: riverDrop });
    terrainStamp = stamp;
    return true;
  }

  function planRefresh(terrainChanged: boolean, fabricChanged: boolean): CitySceneInputs["plan"] {
    return planCity3dRefresh({
      fabricChanged: fabricChanged || terrainChanged,
      stampChanged:
        terrainChanged || waterStampChanged(waterStamp, stamps.water, Boolean(scene.getObjectByName("ce-water"))),
      roadStampChanged:
        terrainChanged || roadStampChanged(roadStamp, stamps.roads, Boolean(scene.getObjectByName("ce-roads"))),
      open: true
    });
  }

  function drawWater(city: CityDocument, forest: ForestPlan | null): void {
    water?.dispose();
    water = createTownWater(city, terrain ?? undefined, riverDrop, forest ?? undefined);
    if (water.replacesDisc) scene.remove(ground);
    else {
      if (!ground.parent) scene.add(ground);
      ground.geometry.dispose();
      ground.geometry = new THREE.CircleGeometry(Math.max(20, city.frame.extentMeters), 64);
    }
    if (water.land) scene.add(water.land);
    if (water.unknown) scene.add(water.unknown);
    scene.add(water.parent);
    if (water.bank) scene.add(water.bank);
    waterStamp = stamps.water;
  }

  function drawBridges({ city, quality }: CitySceneInputs): void {
    const next = createTownBridges(city, terrain ?? undefined, waterHeightAt, quality);
    if (bridges) scene.remove(bridges.group);
    bridges?.dispose();
    bridges = next;
    scene.add(bridges.group);
  }

  // 3D ignores hideStreetLines. That flag is true only while conceal plays back.
  function drawRoads({ city, fabric }: CitySceneInputs): void {
    try {
      const next = createTownRoads(
        terrain?.roads?.ribbons ?? collectTownRoads(city, fabric.lanes),
        {
          polygons: waterPolygons(city),
          ribbons: riverRibbons(city).map(ribbon => ({ points: ribbon.points, width: ribbon.width }))
        },
        terrain?.relief ? terrain.surfaceAt : undefined,
        terrain?.field ? terrain.heightAt : undefined
      );
      roads?.dispose();
      scene.add(next.parent);
      roads = next;
      roadStamp = stamps.roads;
      roadWarned = null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (roadWarned !== stamps.roads) {
        console.warn("town-roads", message);
        roadWarned = stamps.roads;
      }
    }
  }

  return {
    get terrain() {
      return terrain;
    },
    get water() {
      return water;
    },
    get bridges() {
      return bridges;
    },
    waterHeightAt,
    updateTerrain,
    planRefresh,
    /** The land under a height field is drawn with the forest's floor, so it follows the forest too. */
    updateWater({ city, plan }: CitySceneInputs, forest: { source: ForestPlan | null; changed: boolean }): LayerUpdate {
      return plan.water || (terrain?.field && forest.changed) ? () => drawWater(city, forest.source) : null;
    },
    updateBridges(inputs: CitySceneInputs): LayerUpdate {
      const { plan } = inputs;
      return plan.buildings || plan.water || plan.roads || !bridges ? () => drawBridges(inputs) : null;
    },
    updateRoads(inputs: CitySceneInputs): LayerUpdate {
      return inputs.plan.roads ? () => drawRoads(inputs) : null;
    },
    dispose(): void {
      water?.dispose();
      bridges?.dispose();
      roads?.dispose();
    }
  };
}

export type LandLayers = ReturnType<typeof createLandLayers>;
