import * as THREE from "three";
import { type FortFacilityPart, fortFacilityPart } from "@/buildings/fortresses/fortFacilityManifest";
import { blenderAssetLoaders, floatGeometry } from "./blenderAssetLoaders";
import { FORT_FACILITY_MODELS_URL, loadFortificationMaterial } from "./fortificationAssets";

/** Loads the fort's Blender-built parts; their materials are the shared fortification materials. */
export interface LoadedFortFacilityPart {
  info: FortFacilityPart;
  /** Per LOD, finest first, one geometry by material id. Shared by the page; never dispose them. */
  lods: ReadonlyMap<string, THREE.BufferGeometry>[];
  materials: ReadonlyMap<string, THREE.MeshStandardMaterial>;
}

const parts = new Map<string, Promise<LoadedFortFacilityPart>>();
const loaded = new Map<string, LoadedFortFacilityPart>();

/** A loaded part, or undefined while it is not loaded yet. */
export const loadedFortFacilityPart = (id: string): LoadedFortFacilityPart | undefined => loaded.get(id);

/** Loads a part once per page. */
export function loadFortFacilityPart(id: string): Promise<LoadedFortFacilityPart> {
  const known = parts.get(id);
  if (known) return known;
  const loaders = blenderAssetLoaders(),
    info = fortFacilityPart(id);
  if (!loaders) return Promise.reject(new Error("No renderer for fort parts"));
  if (!info) return Promise.reject(new Error(`Fort part ${id} is not in the manifest`));
  const promise = (async () => {
    const ids = [...new Set(info.lods.flatMap(lod => Object.keys(lod.meshes)))],
      [model, ...shared] = await Promise.all([
        loaders.gltf.loadAsync(`${FORT_FACILITY_MODELS_URL}${info.file}`),
        ...ids.map(material => loadFortificationMaterial(material))
      ]);
    model.scene.updateMatrixWorld(true);
    const lods = info.lods.map(
      lod =>
        new Map(
          Object.entries(lod.meshes).map(([material, { node }]) => {
            const mesh = model.scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(node));
            if (!(mesh instanceof THREE.Mesh)) throw new Error(`Fort part ${id}: no mesh ${node}`);
            return [material, floatGeometry(mesh.geometry, mesh.matrixWorld)] as const;
          })
        )
    );
    model.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    });
    const part = { info, lods, materials: new Map(ids.map((material, i) => [material, shared[i]])) };
    loaded.set(id, part);
    return part;
  })();
  parts.set(id, promise);
  promise.catch(() => parts.delete(id));
  return promise;
}
