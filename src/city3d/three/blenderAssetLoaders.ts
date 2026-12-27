import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

/** The page's loaders for what Blender built (glTF with meshopt, KTX2 maps): town wall parts and textured trees. */
export interface BlenderAssetLoaders {
  gltf: GLTFLoader;
  ktx2: KTX2Loader;
  /** Whether the page draws with WebGPURenderer, on either of its backends, rather than WebGLRenderer. */
  nodeMaterials: boolean;
  /** Smooth cut-out edges. WebGPURenderer's WebGL 2 backend leaves their alpha in the canvas, so the page shines through. */
  alphaToCoverage: boolean;
}

let renderer: object | null = null;
let loaders: BlenderAssetLoaders | null = null;

/**
 * KTX2 maps are transcoded to a format the renderer supports, so nothing loads until a renderer is known; a renderer
 * without texture-format queries (a test double) keeps the procedural models.
 */
export function setBlenderAssetRenderer(next: object): void {
  if (renderer === next) return;
  renderer = next;
  loaders?.ktx2.dispose();
  loaders = null;
  const ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}libs/basis/`);
  try {
    ktx2.detectSupport(next as THREE.WebGLRenderer);
  } catch {
    ktx2.dispose();
    return;
  }
  const { isWebGPURenderer, backend } = next as {
    isWebGPURenderer?: boolean;
    backend?: { isWebGPUBackend?: boolean };
  };
  loaders = {
    gltf: new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),
    ktx2,
    nodeMaterials: isWebGPURenderer === true,
    alphaToCoverage: !isWebGPURenderer || backend?.isWebGPUBackend === true
  };
}

export const blenderAssetLoaders = (): BlenderAssetLoaders | null => loaders;

/** Float copies of the glTF attributes (meshopt filters store normals and colours as normalised integers). */
export function floatGeometry(source: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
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
