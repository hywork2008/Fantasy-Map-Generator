import manifestJson from "./treeAssetManifest.json";

/** Textured trees built in Blender: what scripts/buildTreeAssets.mjs wrote to public/models/trees/. */

export interface TreeAssetFile {
  /** Relative to the tree models folder. */
  file: string;
  bytes: number;
  sha256: string;
}

/** `near` serves the ultra tier, `mid` the high tier, `far` the medium tier. */
export type TreeAssetTier = "near" | "mid" | "far";
/** One model and atlas per foliage state; leaf colours of the month are painted on when a model is made. */
export type TreeAssetLook = "leafy" | "bare" | "bloom";

export interface TreeAssetLookInfo extends TreeAssetFile {
  /** Visible crown radius and height in metres: card corners are transparent and reach further. */
  extent: { radius: number; height: number };
  tiers: Record<TreeAssetTier, { node: string; triangles: number; vertices: number; cards: number }>;
  /** `cardColour`: mean linear colour of what is drawn on the cards. */
  texture: TreeAssetFile & { width: number; height: number; levels: number; cardColour: number[] };
}

export interface TreeAssetInfo {
  blender: string;
  /** Vertex colours are stored multiplied by this, to stay below 1. */
  colourScale: number;
  /** `bloom`: only trees that flower before their leaves. */
  looks: Record<"leafy" | "bare", TreeAssetLookInfo> & { bloom?: TreeAssetLookInfo };
}

export const TREE_ASSET_MANIFEST = manifestJson as {
  version: number;
  ktx: string;
  trees: Record<
    | "edo-higan-cherry"
    | "european-beech"
    | "ginkgo"
    | "japanese-maple"
    | "japanese-zelkova"
    | "pedunculate-oak"
    | "small-leaved-lime",
    TreeAssetInfo
  >;
};
export type TreeAssetId = keyof typeof TREE_ASSET_MANIFEST.trees;
