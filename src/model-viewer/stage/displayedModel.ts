import type * as THREE from "three";
import type { TownBuildingDetails } from "@/city3d/three/buildingDetails";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import type { TownWaterMeshes } from "@/city3d/three/waterMeshes";

/** What the scene shows of the selected study: its model, and the details and water some studies add. */
export function createDisplayedModel(scene: THREE.Scene) {
  let massing: CityStructureMeshes | null = null;
  let details: TownBuildingDetails | null = null;
  let water: TownWaterMeshes | null = null;
  const waterSurfaces = (shown: TownWaterMeshes) =>
    [shown.land, shown.bank, shown.unknown].filter(mesh => mesh !== null);
  return {
    get group(): THREE.Group | null {
      return massing?.group ?? null;
    },
    show(model: CityStructureMeshes): void {
      massing = model;
      scene.add(model.group);
    },
    showDetails(added: TownBuildingDetails): void {
      details = added;
      scene.add(added.group);
    },
    showWater(added: TownWaterMeshes): void {
      water = added;
      for (const mesh of waterSurfaces(added)) scene.add(mesh);
      scene.add(added.parent);
    },
    roots(): THREE.Object3D[] {
      const roots: THREE.Object3D[] = [];
      if (massing) roots.push(massing.group);
      if (details) roots.push(details.group);
      if (water) roots.push(water.parent, ...waterSurfaces(water));
      return roots;
    },
    update(camera: THREE.PerspectiveCamera, viewportHeight: number): void {
      details?.update(camera, viewportHeight);
    },
    clear(): void {
      if (details) {
        scene.remove(details.group);
        details.dispose();
        details = null;
      }
      water?.dispose();
      water = null;
      if (!massing) return;
      scene.remove(massing.group);
      massing.dispose();
      massing = null;
    }
  };
}

export type DisplayedModel = ReturnType<typeof createDisplayedModel>;
