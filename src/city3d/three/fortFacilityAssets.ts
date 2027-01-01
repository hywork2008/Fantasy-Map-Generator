import * as THREE from "three";
import { type FortFacilityPart, fortFacilityPart } from "@/buildings/fortresses/fortFacilityManifest";
import { blenderAssetLoaders, floatGeometry } from "./blenderAssetLoaders";
import { FORT_FACILITY_MODELS_URL, loadFortificationMaterial, loadFortificationPart } from "./fortificationAssets";

/** A castle's part: the fort's own, or a town wall's timber works. Its materials are the shared fortification materials. */
export interface LoadedCastlePart {
  /** Per LOD, finest first, one geometry by material id. Shared by the page; never dispose them. */
  lods: ReadonlyMap<string, THREE.BufferGeometry>[];
  materials: ReadonlyMap<string, THREE.MeshStandardMaterial>;
}

export interface LoadedFortFacilityPart extends LoadedCastlePart {
  info: FortFacilityPart;
}

const parts = new Map<string, Promise<LoadedFortFacilityPart>>();
const loaded = new Map<string, LoadedCastlePart>();

/** A loaded part, or undefined while it is not loaded yet. */
export const loadedCastlePart = (id: string): LoadedCastlePart | undefined => loaded.get(id);

/** Loads one of the fort's parts, or a town wall part in the same form. */
export async function loadCastlePart(id: string): Promise<LoadedCastlePart> {
  if (fortFacilityPart(id)) return loadFortFacilityPart(id);
  const known = loaded.get(id);
  if (known) return known;
  const { info, lods, material, trim } = await loadFortificationPart(id),
    part: LoadedCastlePart = {
      lods: lods.map(
        (geometry, i) =>
          new Map([[info.material, geometry], ...(trim ? [[info.trim!.material, trim.lods[i]] as const] : [])])
      ),
      materials: new Map([[info.material, material], ...(trim ? [[info.trim!.material, trim.material] as const] : [])])
    };
  loaded.set(id, part);
  return part;
}

/** Loads a part once per page. */
export function loadFortFacilityPart(id: string): Promise<LoadedFortFacilityPart> {
  const known = parts.get(id);
  if (known) return known;
  const info = fortFacilityPart(id);
  if (!info) return Promise.reject(new Error(`Fort part ${id} is not in the manifest`));
  const promise = loadPartFile(info, FORT_FACILITY_MODELS_URL).then(part => {
    loaded.set(id, part);
    return part;
  });
  parts.set(id, promise);
  promise.catch(() => parts.delete(id));
  return promise;
}

/** Reads a part's file in `folder`: its geometry by LOD and material, and the shared materials. */
export async function loadPartFile<T extends FortFacilityPart>(
  info: T,
  folder: string
): Promise<LoadedCastlePart & { info: T }> {
  const loaders = blenderAssetLoaders();
  if (!loaders) throw new Error("No renderer for Blender-built parts");
  const ids = [...new Set(info.lods.flatMap(lod => Object.keys(lod.meshes)))],
    [model, ...shared] = await Promise.all([
      loaders.gltf.loadAsync(`${folder}${info.file}`),
      ...ids.map(material => loadFortificationMaterial(material))
    ]);
  model.scene.updateMatrixWorld(true);
  const lods = info.lods.map(
    lod =>
      new Map(
        Object.entries(lod.meshes).map(([material, { node }]) => {
          const mesh = model.scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(node));
          if (!(mesh instanceof THREE.Mesh)) throw new Error(`Part ${info.id}: no mesh ${node}`);
          return [material, floatGeometry(mesh.geometry, mesh.matrixWorld)] as const;
        })
      )
  );
  model.scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    (object.material as THREE.Material).dispose();
  });
  return { info, lods, materials: new Map(ids.map((material, i) => [material, shared[i]])) };
}
