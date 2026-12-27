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
export type TreeAssetLook = "leafy" | "bare" | "bloom" | "fruit";

export interface TreeAssetLookInfo extends TreeAssetFile {
  /** Visible crown radius and height in metres: card corners are transparent and reach further. */
  extent: { radius: number; height: number };
  tiers: Record<TreeAssetTier, { node: string; triangles: number; vertices: number; cards: number }>;
  /** `cardColour`, `barkColour`: mean linear colours of what is drawn on the cards and of the bark. */
  texture: TreeAssetFile & {
    width: number;
    height: number;
    levels: number;
    cardColour: number[];
    barkColour: number[];
  };
}

export interface TreeAssetInfo {
  blender: string;
  /** Vertex colours are stored multiplied by this, to stay below 1. */
  colourScale: number;
  /** Evergreens have no `bare`; `bloom` and `fruit` only where flowers or fruit show from afar. */
  looks: { leafy: TreeAssetLookInfo } & Partial<Record<TreeAssetLook, TreeAssetLookInfo>>;
}

export const TREE_ASSET_MANIFEST = manifestJson as {
  version: number;
  ktx: string;
  trees: Record<
    | "black-alder"
    | "canary-pine"
    | "date-palm"
    | "domestic-apple"
    | "edo-higan-cherry"
    | "european-beech"
    | "european-hornbeam"
    | "european-pear"
    | "european-plum"
    | "european-yew"
    | "ginkgo"
    | "italian-cypress"
    | "japanese-maple"
    | "japanese-zelkova"
    | "kapok"
    | "norway-spruce"
    | "olive"
    | "oriental-arborvitae"
    | "pedunculate-oak"
    | "red-mangrove"
    | "rowan"
    | "sacred-fig"
    | "saxaul"
    | "scots-pine"
    | "silver-birch"
    | "silver-fir"
    | "small-leaved-lime"
    | "tamarisk"
    | "umbrella-thorn"
    | "weeping-willow"
    | "western-red-cedar",
    TreeAssetInfo
  >;
};
export type TreeAssetId = keyof typeof TREE_ASSET_MANIFEST.trees;
