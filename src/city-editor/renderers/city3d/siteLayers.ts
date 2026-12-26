import type * as THREE from "three";
import type { DistrictFabric } from "@/city-editor/generators/blockInfill";
import { bvLandmarkElements } from "@/city-editor/generators/landmarkIntegration";
import { buildParkLawns } from "@/city-editor/generators/parkFabric";
import type { Point } from "@/city-editor/types/primitives";
import type { BvPrototypeCache } from "@/city3d/three/bvInstances";
import { createTownCranes, createTownHarborCargo } from "@/city3d/three/craneMeshes";
import { createTownFarms, type TownFarmMeshes } from "@/city3d/three/farmMeshes";
import { createTownMonasteries } from "@/city3d/three/friaryMeshes";
import { createTownObjects } from "@/city3d/three/objectMeshes";
import { createTownOpenSpaces } from "@/city3d/three/openSpaceMeshes";
import { createTownPiers } from "@/city3d/three/pierMeshes";
import { createTownShips } from "@/city3d/three/shipMeshes";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { collectOpenSpacePlan } from "../openSpaceSites";
import { collectPierSites } from "../pierSites";
import { collectShipSites } from "../shipSites";
import { resolveCemeteryPlans } from "../townFacts";
import type { LandLayers } from "./landLayers";
import type { CitySceneInputs, LayerUpdate } from "./layerInputs";

/** The religious houses, open spaces, fields, placed objects and the harbour. Each is drawn again when its stamp changes. */
export function createSiteLayers(
  scene: THREE.Scene,
  prototypes: BvPrototypeCache,
  land: LandLayers,
  requestRender: () => void
) {
  let monasteries: CityStructureMeshes | null = null;
  let monasteryStamp: string | null = null;
  let openSpaces: ReturnType<typeof createTownOpenSpaces> | null = null;
  let openSpaceStamp: string | null = null;
  let farmland: TownFarmMeshes | null = null;
  let farmlandSource: DistrictFabric["farms"] | null = null;
  let objects: ReturnType<typeof createTownObjects> | null = null;
  let objectStamp: string | null = null;
  let ships: CityStructureMeshes | null = null;
  let shipStamp: string | null = null;
  let cranes: ReturnType<typeof createTownCranes> | null = null;
  let harborCargo: ReturnType<typeof createTownHarborCargo> | null = null;
  let craneStamp = "";
  let piers: CityStructureMeshes | null = null;
  let pierStamp: string | null = null;

  function updateMonasteries({ fabric, quality, terrain, terrainChanged }: CitySceneInputs): LayerUpdate {
    const plans = fabric.aerialLandmarks?.monasteries ?? [];
    const stamp = JSON.stringify([plans, quality]);
    if (!terrainChanged && monasteryStamp === stamp && monasteries) return null;
    return () => {
      if (monasteries) scene.remove(monasteries.group);
      monasteries?.dispose();
      monasteries = createTownMonasteries(plans, terrain ?? undefined, quality);
      scene.add(monasteries.group);
      monasteryStamp = stamp;
    };
  }

  function updateOpenSpaces({ city, fabric, plan, season, terrain, terrainChanged }: CitySceneInputs): LayerUpdate {
    const stamp = JSON.stringify([
      fabric.parks ?? null,
      city.cemeteries ?? city.mesh,
      city.burialProfile,
      city.biome,
      city.buildingAppearanceContext,
      city.fabric?.generation?.settings.descriptor?.climate,
      city.historicalPeriod,
      season?.key
    ]);
    if (!terrainChanged && !plan.buildings && openSpaceStamp === stamp && openSpaces) return null;
    return () => {
      const openSpacePlan = collectOpenSpacePlan(
        fabric.parks ?? buildParkLawns(city),
        resolveCemeteryPlans(city),
        city
      );
      if (openSpaces) scene.remove(openSpaces.group);
      openSpaces?.dispose();
      openSpaces = createTownOpenSpaces(openSpacePlan, terrain ?? undefined, true, season, requestRender);
      scene.add(openSpaces.group);
      openSpaceStamp = stamp;
    };
  }

  function updateFarmland(inputs: CitySceneInputs): LayerUpdate {
    const { fabric, plan, terrain, terrainChanged, outskirtsChanged, outskirtsLod } = inputs;
    if (!outskirtsChanged && !terrainChanged && !plan.water && farmlandSource === fabric.farms && farmland) return null;
    return () => {
      const next = createTownFarms(fabric.farms, terrain ?? undefined, land.water?.wetPolygons, outskirtsLod);
      farmland?.dispose();
      farmland = next;
      farmlandSource = fabric.farms;
      scene.add(next.parent);
    };
  }

  function updateObjects({ city, terrain, terrainChanged }: CitySceneInputs): LayerUpdate {
    const elements = [...city.elements, ...bvLandmarkElements(city)].filter(item => item.kind === "object");
    const stamp = JSON.stringify(elements);
    if (!terrainChanged && objectStamp === stamp && objects) return null;
    return () => {
      if (objects) scene.remove(objects.group);
      objects?.dispose();
      objects = createTownObjects(elements, terrain?.heightAt, prototypes, { lod: true });
      scene.add(objects.group);
      objectStamp = stamp;
    };
  }

  function updateShips({ city, plan, quality }: CitySceneInputs): LayerUpdate {
    const sites = collectShipSites(city);
    const stamp = JSON.stringify([sites, quality]);
    if (!plan.water && shipStamp === stamp && scene.getObjectByName("ce-ships")) return null;
    return () => {
      if (!land.water) return;
      ships?.dispose();
      ships = createTownShips(sites, land.waterHeightAt, quality);
      scene.add(ships.group);
      shipStamp = stamp;
    };
  }

  function updateCranes({ fabric, quality, terrain, terrainChanged }: CitySceneInputs): LayerUpdate {
    const craneSites = fabric.harbor?.cranes ?? [];
    const cargoPiles = fabric.harbor?.cargoPiles ?? [];
    const stamp = JSON.stringify([craneSites, cargoPiles, quality]);
    if (!terrainChanged && craneStamp === stamp && cranes) return null;
    return () => {
      const heightAt = (point: Point) => terrain?.heightAt(point) ?? 0;
      cranes?.dispose();
      harborCargo?.dispose();
      harborCargo = createTownHarborCargo(cargoPiles, heightAt, prototypes);
      scene.add(harborCargo.group);
      cranes = createTownCranes(craneSites, heightAt, prototypes, quality);
      scene.add(cranes.group);
      craneStamp = stamp;
    };
  }

  function updatePiers({ city, fabric, plan, terrain, terrainChanged }: CitySceneInputs): LayerUpdate {
    const sites = collectPierSites(city, fabric.harbor);
    const stamp = JSON.stringify(sites);
    if (!plan.water && !terrainChanged && pierStamp === stamp && scene.getObjectByName("ce-piers")) return null;
    return () => {
      if (!land.water) return;
      piers?.dispose();
      piers = createTownPiers(sites, land.waterHeightAt, point => terrain?.heightAt(point) ?? 0);
      scene.add(piers.group);
      pierStamp = stamp;
    };
  }

  return {
    updateMonasteries,
    updateOpenSpaces,
    updateFarmland,
    updateObjects,
    updateShips,
    updateCranes,
    updatePiers,
    get openSpaces() {
      return openSpaces;
    },
    get objects() {
      return objects;
    },
    dispose(): void {
      objects?.dispose();
      ships?.dispose();
      openSpaces?.dispose();
      monasteries?.dispose();
      farmland?.dispose();
      piers?.dispose();
      cranes?.dispose();
      harborCargo?.dispose();
    }
  };
}
