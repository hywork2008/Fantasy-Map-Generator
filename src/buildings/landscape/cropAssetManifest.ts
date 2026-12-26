import manifestJson from "./cropAssetManifest.json";

/** Textured crops built in Blender: what scripts/buildCropAssets.mjs wrote to public/models/crops/. */

export interface CropAssetFile {
  /** Relative to the crop models folder. */
  file: string;
  bytes: number;
  sha256: string;
}

export interface CropAssetTexture extends CropAssetFile {
  width: number;
  height: number;
  levels: number;
  /** What the picture spans; for `cards`, one cell. */
  meters: number[];
  cells?: number;
  /** Mean linear colour. */
  meanColour: number[];
}

export interface CropAssetInfo extends CropAssetFile {
  blender: string;
  /** Vertex colours are stored multiplied by this, to stay below 1. */
  colourScale: number;
  /** Mean height of the ears above the soil. */
  heightMeters: number;
  /** `cards`: a clump of cut-out cards; `stand`: modelled stalks for beside the camera. */
  pieces: Record<"cards" | "stand", { node: string; triangles: number; vertices: number }>;
  /**
   * Weeds, one model each; `kind`s stand together. The last cell of `cards` holds pictures `sprite.meters` in size, in
   * rows and columns of `sprite.grid`: two upright ones of each plant, square to each other, reaching up to
   * `sprite.topMeters`, then those from above, two to a place.
   */
  weeds: {
    /** Height of the highest flowers. */
    heightMeters: number;
    sprite: { meters: number[]; topMeters: number; grid: number };
    plants: { kind: string; node: string; triangles: number; vertices: number }[];
  };
  /** `edge`: the crop's side, tiling along it; `canopy`: the crop from above, tiling both ways, height in its alpha. */
  textures: Record<"cards" | "edge" | "canopy", CropAssetTexture>;
}

export const CROP_ASSET_MANIFEST = manifestJson as {
  version: number;
  ktx: string;
  crops: Record<"wheat", CropAssetInfo>;
};
