import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

/**
 * Town wall parts built in Blender and shipped as glTF with KTX2 textures (docs/plan/town-wall-period-variants.md).
 * public/models/fortifications/manifest.json lists them; scripts/buildFortificationAssets.mjs writes it.
 */

/** Where the curtain meets a part, in the part frame: +Y up, +Z toward the field, the curtain centre line at z = 0. */
export interface FortificationSocket {
  name: string;
  kind: "curtain";
  side: "left" | "right";
  position: [number, number, number];
  curtainWidth: number;
  walkHeight: number;
}

export interface FortificationPartInfo {
  id: string;
  style: string;
  kind: "tower" | "gate";
  /** Relative to the fortification models folder. */
  file: string;
  bytes: number;
  sha256: string;
  /** Finest first. `node` is the glTF node name. */
  lods: { name: string; node: string; triangles: number; vertices: number }[];
  sockets: FortificationSocket[];
  /** Ground plan in the part frame, [x, z] with +z toward the field. */
  footprint: [number, number][];
  textureTileMeters: number;
  textures: Record<string, { pngBytes: number; ktx2Bytes: number }>;
  blender: string;
  seed: number;
  sources: { title: string; url: string }[];
}

export interface FortificationManifest {
  version: 1;
  ktx: string;
  parts: FortificationPartInfo[];
}

export interface LoadedFortificationPart {
  info: FortificationPartInfo;
  /** One geometry per LOD in the part frame, finest first; all share the attribute layout. */
  lods: THREE.BufferGeometry[];
  material: THREE.MeshStandardMaterial;
  /** Fetch, decode and KTX2 transcode time in milliseconds. */
  loadMilliseconds: number;
}

export const FORTIFICATION_MODELS_URL = `${import.meta.env.BASE_URL}models/fortifications/`;
const TRANSCODER_URL = `${import.meta.env.BASE_URL}libs/basis/`;

let renderer: THREE.WebGLRenderer | { isWebGPURenderer: true } | null = null;
let loader: GLTFLoader | null = null;
let manifest: Promise<FortificationManifest> | null = null;
const parts = new Map<string, Promise<LoadedFortificationPart>>();
const loaded = new Map<string, LoadedFortificationPart>();

/**
 * Lets this page load fortification parts. KTX2 textures are transcoded to a format the renderer supports, so
 * nothing loads until a renderer is known (and tests, which have none, keep the procedural parts).
 */
export function setFortificationRenderer(next: object): void {
  if (renderer === next) return;
  renderer = next as typeof renderer;
  loader = null;
  const ktx2 = new KTX2Loader().setTranscoderPath(TRANSCODER_URL);
  try {
    ktx2.detectSupport(next as THREE.WebGLRenderer);
  } catch {
    // A renderer without texture-format queries (a test double) keeps the procedural parts.
    ktx2.dispose();
    return;
  }
  loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
}

export function fortificationPartsAvailable(): boolean {
  return loader !== null;
}

export function loadFortificationManifest(): Promise<FortificationManifest> {
  manifest ??= fetch(`${FORTIFICATION_MODELS_URL}manifest.json`).then(response => {
    if (!response.ok) throw new Error(`Fortification manifest: HTTP ${response.status}`);
    return response.json() as Promise<FortificationManifest>;
  });
  return manifest;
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

/** Loads a part once per page and shares it among every town that uses it. */
export function loadFortificationPart(id: string): Promise<LoadedFortificationPart> {
  let promise = parts.get(id);
  if (promise) return promise;
  const gltfLoader = loader;
  if (!gltfLoader) return Promise.reject(new Error("No renderer for fortification parts"));
  promise = (async () => {
    const started = performance.now();
    const info = (await loadFortificationManifest()).parts.find(part => part.id === id);
    if (!info) throw new Error(`Fortification part ${id} is not in the manifest`);
    const gltf = await gltfLoader.loadAsync(`${FORTIFICATION_MODELS_URL}${info.file}`);
    gltf.scene.updateMatrixWorld(true);
    const lods = info.lods.map(lod => {
      const mesh = gltf.scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(lod.node));
      if (!(mesh instanceof THREE.Mesh)) throw new Error(`Fortification part ${id}: no mesh ${lod.node}`);
      return floatGeometry(mesh.geometry, mesh.matrixWorld);
    });
    const first = gltf.scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(info.lods[0].node)) as THREE.Mesh;
    const material = (first.material as THREE.MeshStandardMaterial).clone();
    gltf.scene.traverse(object => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    const part = { info, lods, material, loadMilliseconds: performance.now() - started };
    loaded.set(id, part);
    return part;
  })();
  parts.set(id, promise);
  promise.catch(() => parts.delete(id));
  return promise;
}
