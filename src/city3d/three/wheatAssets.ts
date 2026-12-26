import * as THREE from "three";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import { type BlenderAssetLoaders, blenderAssetLoaders, floatGeometry } from "./blenderAssetLoaders";
import type { WheatMaterials } from "./wheatMaterials";
import type { WheatHabit } from "./wheatPeriod";

/** The wheat's files (scripts/buildCropAssets.mjs), loaded once per page and kept in memory. */
export interface WheatAssets {
  cards: THREE.BufferGeometry;
  stand: THREE.BufferGeometry;
  /** The weeds of the manifest, one by one. */
  weeds: THREE.BufferGeometry[];
  textures: Record<"cards" | "edge" | "canopy", THREE.Texture>;
  createMaterials(habit: WheatHabit, groundOffset?: number): WheatMaterials;
  /** Layers drawn with the textures; their GPU copies go with the last one. */
  users: number;
}

let loaded: WheatAssets | undefined;
let pending: { loaders: BlenderAssetLoaders; promise: Promise<WheatAssets> } | undefined;

async function load(loaders: BlenderAssetLoaders): Promise<WheatAssets> {
  const info = CROP_ASSET_MANIFEST.crops.wheat,
    base = `${import.meta.env.BASE_URL}models/crops/`;
  const texture = async (use: keyof WheatAssets["textures"]) => {
    const map = await loaders.ktx2.loadAsync(base + info.textures[use].file);
    map.name = info.textures[use].file;
    map.colorSpace = THREE.SRGBColorSpace;
    map.flipY = false;
    map.anisotropy = 4;
    map.wrapS = use === "cards" ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    map.wrapT = use === "canopy" ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    return map;
  };
  const [model, cards, edge, canopy, { wheatMaterials }] = await Promise.all([
    loaders.gltf.loadAsync(base + info.file),
    texture("cards"),
    texture("edge"),
    texture("canopy"),
    import("./wheatMaterials")
  ]);
  model.scene.updateMatrixWorld(true);
  const piece = ({ node }: { node: string }) => {
    const mesh = model.scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(node));
    if (!(mesh instanceof THREE.Mesh)) throw new Error(`Crop model ${info.file}: no mesh ${node}`);
    return floatGeometry(mesh.geometry, mesh.matrixWorld);
  };
  const textures = { cards, edge, canopy };
  return {
    cards: piece(info.pieces.cards),
    stand: piece(info.pieces.stand),
    weeds: info.weeds.plants.map(piece),
    textures,
    createMaterials: (habit, groundOffset) => wheatMaterials(textures, loaders.alphaToCoverage, habit, groundOffset),
    users: 0
  };
}

export const loadedWheatAssets = (): WheatAssets | undefined => loaded;

/** Null while no renderer can say which textures it takes, or when it cannot draw node materials. */
export function loadWheatAssets(): Promise<WheatAssets> | null {
  if (loaded) return Promise.resolve(loaded);
  const loaders = blenderAssetLoaders();
  if (!loaders?.nodeMaterials) return null;
  // A new renderer drops the old one's transcoder, so an unfinished load starts again with the new one's.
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
}
