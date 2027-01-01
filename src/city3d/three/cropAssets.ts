import * as THREE from "three";
import {
  CROP_ASSET_MANIFEST,
  type CropAssetPiece,
  type CropAssetTexture
} from "@/buildings/landscape/cropAssetManifest";
import { type BlenderAssetLoaders, blenderAssetLoaders, floatGeometry } from "./blenderAssetLoaders";
import type { CropMaterials } from "./cropMaterials";
import type { CropHabit, CropKind, TurfKind } from "./cropPeriod";
import type { GroundMaterials } from "./groundMaterials";

/** Files loaded once per page and kept in memory. */
interface Shared<Use extends string> {
  textures: Record<Use, THREE.Texture>;
  /** Layers drawn with the textures; their GPU copies go with the last one. */
  users: number;
}

/** A crop's files (scripts/buildCropAssets.mjs). */
export interface CropAssets extends Shared<"cards" | "edge" | "canopy"> {
  cards: THREE.BufferGeometry;
  stand: THREE.BufferGeometry;
  /** The weeds of the manifest, one by one. */
  weeds: THREE.BufferGeometry[];
  createMaterials(habit: CropHabit, groundOffset?: number): CropMaterials;
}

/** The soil, the rough grass and the plants of open ground. */
export interface GroundAssets extends Shared<"plants" | "soil" | "turf"> {
  clods: THREE.BufferGeometry;
  weeds: THREE.BufferGeometry[];
  createMaterials(groundOffset?: number, cover?: TurfKind): GroundMaterials;
}

/** Once per page: a new renderer drops the old one's transcoder, so an unfinished load starts again with the new one's. */
export function sharedAssets<T>(load: (loaders: BlenderAssetLoaders) => Promise<T>): () => Promise<T> | null {
  let loaded: T | undefined, pending: { loaders: BlenderAssetLoaders; promise: Promise<T> } | undefined;
  return () => {
    if (loaded) return Promise.resolve(loaded);
    const loaders = blenderAssetLoaders();
    if (!loaders?.nodeMaterials) return null;
    if (pending?.loaders === loaders) return pending.promise;
    const promise = load(loaders).then(
      assets => {
        loaded ??= assets;
        if (pending?.promise === promise) pending = undefined;
        return loaded;
      },
      error => {
        if (pending?.promise === promise) pending = undefined;
        throw error;
      }
    );
    pending = { loaders, promise };
    return promise;
  };
}

const BASE = `${import.meta.env.BASE_URL}models/crops/`;

async function loadTexture(loaders: BlenderAssetLoaders, { file }: CropAssetTexture, tiles: "both" | "across" | "not") {
  const map = await loaders.ktx2.loadAsync(BASE + file);
  map.name = file;
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  map.wrapS = tiles === "not" ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  map.wrapT = tiles === "both" ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return map;
}

/** What gives a model's pieces by their entries in the manifest. */
async function loadPieces(loaders: BlenderAssetLoaders, file: string) {
  const { scene } = await loaders.gltf.loadAsync(BASE + file);
  scene.updateMatrixWorld(true);
  return ({ node }: CropAssetPiece) => {
    const mesh = scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(node));
    if (!(mesh instanceof THREE.Mesh)) throw new Error(`Crop model ${file}: no mesh ${node}`);
    return floatGeometry(mesh.geometry, mesh.matrixWorld);
  };
}

const crop = (kind: CropKind) =>
  sharedAssets(async (loaders): Promise<CropAssets> => {
    const { file, pieces, weeds, textures: maps } = CROP_ASSET_MANIFEST.crops[kind];
    const [piece, cards, edge, canopy, { cropMaterials }] = await Promise.all([
      loadPieces(loaders, file),
      loadTexture(loaders, maps.cards, "not"),
      loadTexture(loaders, maps.edge, "across"),
      loadTexture(loaders, maps.canopy, "both"),
      import("./cropMaterials")
    ]);
    const textures = { cards, edge, canopy };
    return {
      cards: piece(pieces.cards),
      stand: piece(pieces.stand),
      weeds: weeds?.plants.map(piece) ?? [],
      textures,
      createMaterials: (habit, groundOffset) =>
        cropMaterials(kind, textures, loaders.alphaToCoverage, habit, groundOffset),
      users: 0
    };
  });
const crops: Record<CropKind, ReturnType<typeof crop>> = {
  wheat: crop("wheat"),
  barley: crop("barley"),
  oats: crop("oats"),
  beans: crop("beans"),
  rice: crop("rice"),
  greenrice: crop("greenrice")
};

/** Null while no renderer can say which textures it takes, or when it cannot draw node materials. */
export const loadCropAssets = (kind: CropKind): Promise<CropAssets> | null => crops[kind]();

export const loadGroundAssets: () => Promise<GroundAssets> | null = sharedAssets(async loaders => {
  const { file, pieces, weeds, textures: maps } = CROP_ASSET_MANIFEST.ground;
  const [piece, plants, soil, turf, { groundMaterials }] = await Promise.all([
    loadPieces(loaders, file),
    loadTexture(loaders, maps.plants, "not"),
    loadTexture(loaders, maps.soil, "both"),
    loadTexture(loaders, maps.turf, "both"),
    import("./groundMaterials")
  ]);
  const textures = { plants, soil, turf };
  return {
    clods: piece(pieces.clods),
    weeds: weeds.plants.map(piece),
    textures,
    createMaterials: (groundOffset, cover) => groundMaterials(textures, loaders.alphaToCoverage, groundOffset, cover),
    users: 0
  };
});
