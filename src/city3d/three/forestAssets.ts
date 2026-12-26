import * as THREE from "three";
import {
  FOREST_ASSET_MANIFEST,
  type ForestPiece,
  type ForestTextureUse
} from "@/buildings/landscape/forestAssetManifest";
import { type BlenderAssetLoaders, floatGeometry } from "./blenderAssetLoaders";
import { sharedAssets } from "./cropAssets";

const BASE = `${import.meta.env.BASE_URL}models/forest/`;
/** Pictures of the canopy hold numbers, not colours. */
const DATA: readonly ForestTextureUse[] = ["crowns", "spires"];

export interface ForestTexture {
  map: THREE.Texture;
  /** Floors drawn with it; the GPU copy goes with the last one. */
  users: number;
}

const texture = (use: ForestTextureUse) =>
  sharedAssets(async (loaders: BlenderAssetLoaders): Promise<ForestTexture> => {
    const map = await loaders.ktx2.loadAsync(BASE + FOREST_ASSET_MANIFEST.textures[use].file);
    map.name = `forest-${use}`;
    map.colorSpace = DATA.includes(use) ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    map.flipY = false;
    map.anisotropy = 4;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    return { map, users: 0 };
  });

/** Each picture is loaded by the first wood that shows it. Null while no renderer can draw node materials. */
export const loadForestTexture: Record<ForestTextureUse, () => Promise<ForestTexture> | null> = {
  litter: texture("litter"),
  needles: texture("needles"),
  earth: texture("earth"),
  crowns: texture("crowns"),
  spires: texture("spires")
};

export const loadForestPieces: () => Promise<Record<ForestPiece, THREE.BufferGeometry>> | null = sharedAssets(
  async loaders => {
    const { scene } = await loaders.gltf.loadAsync(BASE + FOREST_ASSET_MANIFEST.file);
    scene.updateMatrixWorld(true);
    return Object.fromEntries(
      Object.entries(FOREST_ASSET_MANIFEST.pieces).map(([name, { node }]) => {
        const mesh = scene.getObjectByName(node);
        if (!(mesh instanceof THREE.Mesh)) throw new Error(`Forest models: no mesh ${node}`);
        return [name, floatGeometry(mesh.geometry, mesh.matrixWorld)];
      })
    ) as Record<ForestPiece, THREE.BufferGeometry>;
  }
);
