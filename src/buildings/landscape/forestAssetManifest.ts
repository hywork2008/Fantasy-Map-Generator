import type { CropAssetFile, CropAssetPiece } from "./cropAssetManifest";
import manifestJson from "./forestAssetManifest.json";

/** The forest floor built in Blender: what scripts/buildForestAssets.mjs wrote to public/models/forest/. */

export interface ForestAssetTexture extends CropAssetFile {
  width: number;
  height: number;
  levels: number;
  meters: number[];
  /** Mean linear colour of a picture, and of its alpha. */
  meanColour?: number[];
  meanAlpha?: number;
  /** Means of the four channels of a canopy: light, crown number, bare twigs, height. */
  means?: number[];
}
/** `litter`, `needles`, `earth`: the ground from above; `crowns`, `spires`: closed canopies from above, as data. */
export type ForestTextureUse = "litter" | "needles" | "earth" | "crowns" | "spires";
export type ForestPiece = "rock0" | "rock1" | "rock2" | "fern" | "shrub" | "grass" | "log";

export const FOREST_ASSET_MANIFEST = manifestJson as CropAssetFile & {
  version: number;
  ktx: string;
  blender: string;
  /** Vertex colours are stored multiplied by this. */
  colourScale: number;
  pieces: Record<ForestPiece, CropAssetPiece>;
  textures: Record<ForestTextureUse, ForestAssetTexture>;
};
