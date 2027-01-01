import * as THREE from "three";
import type { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import {
  FORTIFICATION_MANIFEST,
  type FortificationLodInfo,
  type FortificationPartInfo,
  fortificationPart
} from "@/buildings/fortifications/fortificationManifest";
import { FORT_FACILITY_MANIFEST } from "@/buildings/fortresses/fortFacilityManifest";
import { JAPANESE_TOWN_MANIFEST } from "@/buildings/japanese/japaneseTownManifest";
import { blenderAssetLoaders, floatGeometry, setBlenderAssetRenderer } from "./blenderAssetLoaders";

/**
 * Loads the Blender-built town wall parts (docs/plan/town-wall-period-variants.md): each part's .glb (geometry and
 * sockets) and its material's KTX2 maps, which every part of that material shares.
 */

export interface LoadedFortificationPart {
  info: FortificationPartInfo;
  /** One geometry per LOD in the part frame, finest first; all share the attribute layout. */
  lods: THREE.BufferGeometry[];
  /** Shared by every part of the same material; never dispose it. */
  material: THREE.MeshStandardMaterial;
  /** Timberwork in its own shared material, one geometry per LOD like `lods`. */
  trim?: { lods: THREE.BufferGeometry[]; material: THREE.MeshStandardMaterial };
  /** Fetch, decode and KTX2 transcode time in milliseconds (the material's maps count for its first part only). */
  loadMilliseconds: number;
}

export const FORTIFICATION_MODELS_URL = `${import.meta.env.BASE_URL}models/fortifications/`;
export const FORT_FACILITY_MODELS_URL = `${import.meta.env.BASE_URL}models/fort-facilities/`;
export const JAPANESE_TOWN_MODELS_URL = `${import.meta.env.BASE_URL}models/japanese-town/`;

/** The sets of shared materials, each with the folder of its maps. */
const MATERIAL_SETS = [
  { materials: FORTIFICATION_MANIFEST.materials, folder: FORTIFICATION_MODELS_URL },
  { materials: FORT_FACILITY_MANIFEST.materials, folder: FORT_FACILITY_MODELS_URL },
  { materials: JAPANESE_TOWN_MANIFEST.materials, folder: JAPANESE_TOWN_MODELS_URL }
];

/** Linear multiplier on each material's baked albedo, so the stone reads as light as the scene's Lambert walls. */
const MATERIAL_TINTS: Record<string, readonly [number, number, number]> = {
  masonry: [1.3, 1.25, 1.15],
  "roman-ashlar": [1.15, 1.12, 1.08],
  "late-roman-mixtum": [1.2, 1.15, 1.1],
  "high-medieval-rubble": [1.25, 1.2, 1.15],
  "rusticated-sandstone": [1.25, 1.2, 1.15],
  timber: [1.2, 1.15, 1.1],
  "palisade-log": [1.35, 1.3, 1.2],
  "roof-tile": [1.15, 1.1, 1.05],
  "roof-slate": [1.3, 1.3, 1.3],
  "lime-plaster": [1.2, 1.18, 1.12],
  limestone: [1.12, 1.1, 1.06],
  thatch: [1.35, 1.3, 1.2],
  kawara: [1.35, 1.35, 1.35],
  shikkui: [1.15, 1.15, 1.13],
  ishigaki: [1.35, 1.3, 1.22],
  itabuki: [1.3, 1.27, 1.2],
  itakabe: [1.3, 1.25, 1.2],
  tsuchikabe: [1.2, 1.17, 1.1],
  hiwada: [1.35, 1.3, 1.22],
  ikegaki: [1.3, 1.25, 1.2]
};

const parts = new Map<string, Promise<LoadedFortificationPart>>();
const loaded = new Map<string, LoadedFortificationPart>();
const materials = new Map<string, Promise<THREE.MeshStandardMaterial>>();
const loadedMaterials = new Map<string, THREE.MeshStandardMaterial>();

/** Lets this page load fortification parts, and the textured trees that share the loaders. */
export const setFortificationRenderer = setBlenderAssetRenderer;

export function fortificationPartsAvailable(): boolean {
  return blenderAssetLoaders() !== null;
}

/** A loaded part, or undefined while it is not loaded yet. */
export function loadedFortificationPart(id: string): LoadedFortificationPart | undefined {
  return loaded.get(id);
}

function loadMaterial(id: string, loader: KTX2Loader): Promise<THREE.MeshStandardMaterial> {
  let promise = materials.get(id);
  if (promise) return promise;
  const set = MATERIAL_SETS.find(({ materials }) => materials[id]);
  if (!set) return Promise.reject(new Error(`Fortification material ${id} is not in the manifest`));
  const { folder } = set,
    info = set.materials[id];
  promise = (async () => {
    const [color, normal, orm] = await Promise.all(
      (["color", "normal", "orm"] as const).map(key => loader.loadAsync(`${folder}${info.textures[key].file}`))
    );
    for (const texture of [color, normal, orm]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      // glTF UVs have their origin at the top left; the KTX2 maps keep the PNGs' row order.
      texture.flipY = false;
    }
    color.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshStandardMaterial({
      name: `fortification-${id}`,
      map: color,
      normalMap: normal,
      roughnessMap: orm,
      aoMap: orm,
      metalness: 0,
      vertexColors: true,
      // Lift the baked albedo and soften the baked occlusion so the stone reads as light as the scene's Lambert
      // limewash and ashlar under the same sun and sky (§14.3).
      color: new THREE.Color(...(MATERIAL_TINTS[id] ?? [1, 1, 1])),
      aoMapIntensity: 0.5
    });
    loadedMaterials.set(id, material);
    return material;
  })();
  materials.set(id, promise);
  promise.catch(() => materials.delete(id));
  return promise;
}

/** A shared material (`materials` key of the town walls' or the fort's manifest), loaded once per page; never dispose it. */
export function loadFortificationMaterial(id: string): Promise<THREE.MeshStandardMaterial> {
  const loaders = blenderAssetLoaders();
  if (!loaders) return Promise.reject(new Error("No renderer for fortification materials"));
  return loadMaterial(id, loaders.ktx2);
}

/** A loaded shared material, or undefined while it is not loaded yet. */
export function loadedFortificationMaterial(id: string): THREE.MeshStandardMaterial | undefined {
  return loadedMaterials.get(id);
}

/** Loads a part once per page and shares it among every town that uses it. */
export function loadFortificationPart(id: string): Promise<LoadedFortificationPart> {
  let promise = parts.get(id);
  if (promise) return promise;
  const loaders = blenderAssetLoaders();
  if (!loaders) return Promise.reject(new Error("No renderer for fortification parts"));
  const info = fortificationPart(id);
  if (!info) return Promise.reject(new Error(`Fortification part ${id} is not in the manifest`));
  promise = (async () => {
    const started = performance.now();
    const [model, material, trimMaterial] = await Promise.all([
      loaders.gltf.loadAsync(`${FORTIFICATION_MODELS_URL}${info.file}`),
      loadMaterial(info.material, loaders.ktx2),
      info.trim ? loadMaterial(info.trim.material, loaders.ktx2) : undefined
    ]);
    model.scene.updateMatrixWorld(true);
    const geometries = (entries: FortificationLodInfo[]) =>
      entries.map(lod => {
        const mesh = model.scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(lod.node));
        if (!(mesh instanceof THREE.Mesh)) throw new Error(`Fortification part ${id}: no mesh ${lod.node}`);
        return floatGeometry(mesh.geometry, mesh.matrixWorld);
      });
    const lods = geometries(info.lods);
    const trim = info.trim && trimMaterial ? { lods: geometries(info.trim.lods), material: trimMaterial } : undefined;
    model.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    });
    const part = { info, lods, material, trim, loadMilliseconds: performance.now() - started };
    loaded.set(id, part);
    return part;
  })();
  parts.set(id, promise);
  promise.catch(() => parts.delete(id));
  return promise;
}
