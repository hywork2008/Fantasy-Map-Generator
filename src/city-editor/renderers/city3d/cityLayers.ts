import * as THREE from "three";
import type { ModelQuality } from "@/buildings/modelQuality";
import { buildBlockFabric } from "@/city-editor/generators/blockInfill";
import type { ForestQualityPreference } from "@/city-editor/types/contracts/forest";
import type { SimplificationPreferences } from "@/city-editor/types/contracts/simplification";
import type { CityDocument } from "@/city-editor/types/document";
import { createBvPrototypeCache } from "@/city3d/three/bvInstances";
import type { treeSeason } from "@/city3d/treeSeason";
import { standaloneHousingAppearance, standaloneHousingDocument } from "../standaloneHousingAppearance";
import { createBuildingLayers } from "./buildingLayers";
import { createLandLayers } from "./landLayers";
import type { CitySceneInputs } from "./layerInputs";
import { createSiteLayers } from "./siteLayers";
import { createWoodlandLayer } from "./woodlandLayer";

/** How the 3D view is asked to draw the city, read again at every refresh. */
export interface CityDrawSettings {
  quality: ModelQuality;
  simplification: SimplificationPreferences;
  forestQuality: ForestQualityPreference;
  fmgLinked: boolean;
  terrainSpacing: number | "auto";
  riverDrop: number;
  season: ReturnType<typeof treeSeason>;
}

export interface CityRefresh {
  /** `none`: the scene stands as it was. `redraw`: a layer changed in place. `rebuilt`: layers were drawn again. */
  outcome: "none" | "redraw" | "rebuilt";
  buildingsRebuilt: boolean;
  forestRebuilt: boolean;
  terrainChanged: boolean;
}

/** Every mesh layer of the city. A refresh draws again only the layers whose inputs changed. */
export function createCityLayers(scene: THREE.Scene, ground: THREE.Mesh, requestRender: () => void) {
  const prototypes = createBvPrototypeCache();
  const land = createLandLayers(scene, ground);
  const buildings = createBuildingLayers({ scene, ground, prototypes, land, requestRender });
  const site = createSiteLayers(scene, prototypes, land, requestRender);
  const woodland = createWoodlandLayer(scene, requestRender);
  let simplification: SimplificationPreferences = { urban: "auto", outskirts: "auto" };

  function refresh(city: CityDocument, settings: CityDrawSettings): CityRefresh {
    const { quality, fmgLinked, season } = settings;
    const urbanChanged = simplification.urban !== settings.simplification.urban;
    const outskirtsChanged = simplification.outskirts !== settings.simplification.outskirts;
    simplification = { ...settings.simplification };
    if (urbanChanged) buildings.dropHouses();
    // Fabric first: lane geometry is part of the road stamp, and graded roads shape the terrain.
    const appearanceCity = standaloneHousingDocument(city, quality, fmgLinked);
    const fabric = standaloneHousingAppearance(city, buildBlockFabric(city), quality, fmgLinked);
    const terrainChanged = land.updateTerrain(city, fabric, settings);
    const plan = land.planRefresh(
      terrainChanged,
      fabric !== buildings.parts.fabric || quality !== buildings.parts.quality || urbanChanged
    );
    const inputs: CitySceneInputs = {
      city,
      appearanceCity,
      fabric,
      quality,
      season,
      outskirtsLod: simplification.outskirts !== "off",
      outskirtsChanged,
      urbanLod: simplification.urban !== "off",
      terrain: land.terrain,
      terrainChanged,
      plan
    };
    const forestSource = woodland.forestPlan(city, quality, fmgLinked);
    const forest = woodland.update(
      inputs,
      forestSource,
      simplification.outskirts === "off" ? "high" : settings.forestQuality
    );
    // In drawing order: bridges and mills follow the water, and the defences leave out what the bridges replace.
    const updates = [
      site.updateMonasteries(inputs),
      site.updateOpenSpaces(inputs),
      land.updateWater(inputs, { source: forestSource, changed: !!forest.apply }),
      land.updateBridges(inputs),
      buildings.update(inputs),
      site.updateFarmland(inputs),
      forest.apply,
      site.updateObjects(inputs),
      site.updateShips(inputs),
      site.updateCranes(inputs),
      site.updatePiers(inputs),
      land.updateRoads(inputs)
    ].filter(update => update !== null);
    for (const update of updates) update();
    return {
      outcome: updates.length ? "rebuilt" : forest.redraw ? "redraw" : "none",
      buildingsRebuilt: plan.buildings,
      forestRebuilt: !!forest.apply,
      terrainChanged
    };
  }

  /** Sets which meshes cast and take shadows, and returns the box that holds them all. */
  function castShadows(): THREE.Box3 {
    const bounds = new THREE.Box3();
    scene.updateMatrixWorld(true);
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      // Sky walls are scenery, not occluders or part of the city's shadow bounds.
      if (object.userData.ceSky) return;
      if (object.userData.ceForest) return;
      if (object.userData.castsNoShadow) return;
      object.receiveShadow = true;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      object.castShadow =
        object !== ground && materials.some(material => !material.transparent || material.opacity >= 1);
      if (object !== ground && object.visible) bounds.expandByObject(object);
    });
    if (woodland.forest) bounds.union(woodland.forest.bounds);
    if (site.openSpaces) bounds.union(site.openSpaces.treeBounds);
    if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-20, 0, -20), new THREE.Vector3(20, 20, 20));
    return bounds;
  }

  /** Fits houses, trees and objects to the camera. `pending` asks for another frame while houses are being built. */
  function updateCamera(camera: THREE.PerspectiveCamera, height: number): { changed: boolean; pending: boolean } {
    const { houses, details } = buildings.parts;
    const housesChanged = houses?.update(camera, height) ?? false;
    const objectsChanged = site.objects?.update(camera, height) ?? false;
    details?.update(camera, height, houses?.replaced);
    const forestChanged = woodland.forest?.update(camera, height) ?? false;
    const openSpacesChanged = site.openSpaces?.update(camera, height) ?? false;
    return {
      changed: housesChanged || objectsChanged || !!forestChanged || openSpacesChanged,
      pending: houses?.stats.pending ?? false
    };
  }

  return {
    land,
    buildings: buildings.parts,
    woodland,
    refresh,
    castShadows,
    updateCamera,
    pickables(): THREE.Mesh[] {
      const { massing, structures, walls, special, houses, facilities, wells } = buildings.parts;
      const layers: ({ pickables: THREE.Mesh[] } | null)[] = [
        massing,
        structures,
        walls,
        special,
        houses,
        facilities,
        land.bridges,
        wells
      ];
      return layers.flatMap(layer => layer?.pickables ?? []);
    },
    dispose(): void {
      buildings.dispose();
      land.dispose();
      site.dispose();
      woodland.dispose();
    }
  };
}

export type CityLayers = ReturnType<typeof createCityLayers>;
