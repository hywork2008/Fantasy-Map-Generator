import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import {
  FORTIFICATION_MANIFEST,
  type FortificationLodInfo,
  type FortificationPartInfo,
  fortificationPart
} from "@/buildings/fortifications/fortificationManifest";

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
const TRANSCODER_URL = `${import.meta.env.BASE_URL}libs/basis/`;

/** Linear multiplier on each material's baked albedo, so the stone reads as light as the scene's Lambert walls. */
const MATERIAL_TINTS: Record<string, readonly [number, number, number]> = {
  masonry: [1.3, 1.25, 1.15],
  "roman-ashlar": [1.15, 1.12, 1.08],
  "late-roman-mixtum": [1.2, 1.15, 1.1],
  "high-medieval-rubble": [1.25, 1.2, 1.15],
  "rusticated-sandstone": [1.25, 1.2, 1.15],
  timber: [1.2, 1.15, 1.1]
};

let renderer: object | null = null;
let ktx2: KTX2Loader | null = null;
let gltf: GLTFLoader | null = null;
const parts = new Map<string, Promise<LoadedFortificationPart>>();
const loaded = new Map<string, LoadedFortificationPart>();
const materials = new Map<string, Promise<THREE.MeshStandardMaterial>>();
const loadedMaterials = new Map<string, THREE.MeshStandardMaterial>();

/**
 * Lets this page load fortification parts. KTX2 maps are transcoded to a format the renderer supports, so nothing
 * loads until a renderer is known; a renderer without texture-format queries (a test double) keeps the procedural
 * parts.
 */
export function setFortificationRenderer(next: object): void {
  if (renderer === next) return;
  renderer = next;
  gltf = null;
  ktx2?.dispose();
  ktx2 = new KTX2Loader().setTranscoderPath(TRANSCODER_URL);
  try {
    ktx2.detectSupport(next as THREE.WebGLRenderer);
  } catch {
    ktx2.dispose();
    ktx2 = null;
    return;
  }
  gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}

export function fortificationPartsAvailable(): boolean {
  return gltf !== null;
}

/** A loaded part, or undefined while it is not loaded yet. */
export function loadedFortificationPart(id: string): LoadedFortificationPart | undefined {
  return loaded.get(id);
}

/** Float copies of the glTF attributes (meshopt filters store normals and colours as normalised integers). */
function floatGeometry(source: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const size = attribute.itemSize;
    const values = new Float32Array(attribute.count * size);
    for (let i = 0; i < attribute.count; i++)
      for (let c = 0; c < size; c++) values[i * size + c] = attribute.getComponent(i, c);
    geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
  }
  if (source.index) geometry.setIndex(Array.from(source.index.array as ArrayLike<number>));
  geometry.applyMatrix4(matrix);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function loadMaterial(id: string, loader: KTX2Loader): Promise<THREE.MeshStandardMaterial> {
  let promise = materials.get(id);
  if (promise) return promise;
  const info = FORTIFICATION_MANIFEST.materials[id];
  if (!info) return Promise.reject(new Error(`Fortification material ${id} is not in the manifest`));
  promise = (async () => {
    const [color, normal, orm] = await Promise.all(
      (["color", "normal", "orm"] as const).map(key =>
        loader.loadAsync(`${FORTIFICATION_MODELS_URL}${info.textures[key].file}`)
      )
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

/** A shared fortification material (manifest `materials` key), loaded once per page; never dispose it. */
export function loadFortificationMaterial(id: string): Promise<THREE.MeshStandardMaterial> {
  if (!ktx2) return Promise.reject(new Error("No renderer for fortification materials"));
  return loadMaterial(id, ktx2);
}

/** A loaded shared material, or undefined while it is not loaded yet. */
export function loadedFortificationMaterial(id: string): THREE.MeshStandardMaterial | undefined {
  return loadedMaterials.get(id);
}

/** Loads a part once per page and shares it among every town that uses it. */
export function loadFortificationPart(id: string): Promise<LoadedFortificationPart> {
  let promise = parts.get(id);
  if (promise) return promise;
  const gltfLoader = gltf,
    ktx2Loader = ktx2;
  if (!gltfLoader || !ktx2Loader) return Promise.reject(new Error("No renderer for fortification parts"));
  const info = fortificationPart(id);
  if (!info) return Promise.reject(new Error(`Fortification part ${id} is not in the manifest`));
  promise = (async () => {
    const started = performance.now();
    const [model, material, trimMaterial] = await Promise.all([
      gltfLoader.loadAsync(`${FORTIFICATION_MODELS_URL}${info.file}`),
      loadMaterial(info.material, ktx2Loader),
      info.trim ? loadMaterial(info.trim.material, ktx2Loader) : undefined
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
