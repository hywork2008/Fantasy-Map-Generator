import { TREE_ASSET_MANIFEST, type TreeAssetId, type TreeAssetLook, type TreeAssetTier } from "./treeAssetManifest";
import type { TreeAppearance } from "./treePhenology";
import type { TreeAppearanceOptions } from "./treeSeasonLayers";

/** What the textured trees show in a month, and the colours their leaves take: shared by their cards and distant shells. */

type Rgb = readonly [number, number, number];
type Foliage = "leaf" | "flush" | "turning" | "autumn" | "bare" | "bloom" | "fruit";
type Tints = Record<TreeAssetTier, Rgb>;
const everyTier = (tint: Rgb): Tints => ({ near: tint, mid: tint, far: tint });

/**
 * Linear multipliers on the atlas, so each tier reads as the medium tier does where they meet (120 m). A foliage without
 * its own takes that of the leaves.
 */
const FOLIAGE_TINTS: Record<TreeAssetId, { leaf: Tints } & Partial<Record<Foliage, Tints>>> = {
  "black-alder": { leaf: everyTier([0.85, 0.88, 0.82]), bare: everyTier([0.9, 0.9, 0.9]) },
  "canary-pine": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "date-palm": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "european-hornbeam": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.7, 1.2, 0.35]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  kapok: {
    leaf: everyTier([0.85, 0.88, 0.82]),
    flush: everyTier([1.25, 1.12, 0.7]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "norway-spruce": { leaf: everyTier([0.85, 0.88, 0.82]) },
  olive: { leaf: everyTier([0.85, 0.88, 0.82]) },
  "red-mangrove": { leaf: everyTier([0.85, 0.88, 0.82]) },
  rowan: {
    leaf: everyTier([0.85, 0.88, 0.82]),
    autumn: everyTier([2.6, 0.62, 0.35]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([0.92, 0.92, 0.9])
  },
  saxaul: { leaf: everyTier([0.8, 0.84, 0.78]) },
  "scots-pine": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "silver-birch": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.7, 1.4, 0.28]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "silver-fir": { leaf: everyTier([0.85, 0.88, 0.82]) },
  tamarisk: {
    leaf: everyTier([0.85, 0.88, 0.82]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.3, 0.98, 1.2])
  },
  "umbrella-thorn": { leaf: everyTier([0.85, 0.88, 0.82]), flush: everyTier([1.05, 1.1, 0.7]) },
  "western-red-cedar": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "domestic-apple": {
    leaf: everyTier([0.82, 0.86, 0.8]),
    autumn: everyTier([2.1, 1.05, 0.4]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.1, 1.08, 1.08])
  },
  "european-pear": {
    leaf: everyTier([0.82, 0.86, 0.8]),
    autumn: everyTier([2.7, 0.85, 0.35]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.1, 1.08, 1.08])
  },
  "european-plum": {
    leaf: everyTier([0.82, 0.86, 0.8]),
    autumn: everyTier([2.35, 1.15, 0.35]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.1, 1.08, 1.08])
  },
  "european-yew": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "italian-cypress": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "oriental-arborvitae": { leaf: everyTier([0.85, 0.88, 0.82]) },
  // New leaves come out copper-pink.
  "sacred-fig": {
    leaf: everyTier([0.82, 0.86, 0.8]),
    flush: everyTier([1.85, 0.82, 0.85]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "weeping-willow": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([1.95, 1.2, 0.4]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "edo-higan-cherry": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.4, 0.2, 0.24]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.15, 1.13, 1.13])
  },
  ginkgo: {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.9, 1.35, 0.25]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "japanese-maple": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.25, 0.13, 0.19]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "japanese-zelkova": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.9, 0.54, 0.2]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "european-beech": {
    leaf: { near: [0.8, 0.84, 0.8], mid: [0.8, 0.85, 0.79], far: [0.85, 0.89, 0.86] },
    autumn: { near: [2.04, 0.67, 0.46], mid: [2.06, 0.67, 0.44], far: [2.14, 0.72, 0.49] },
    bare: { near: [0.89, 0.89, 0.9], mid: [0.86, 0.85, 0.84], far: [0.93, 0.9, 0.9] }
  },
  "pedunculate-oak": {
    leaf: { near: [0.8, 0.85, 0.77], mid: [0.79, 0.85, 0.76], far: [0.81, 0.86, 0.78] },
    autumn: { near: [1.54, 0.84, 0.58], mid: [1.53, 0.82, 0.54], far: [1.56, 0.84, 0.58] },
    bare: { near: [0.94, 0.95, 0.97], mid: [0.96, 0.97, 0.97], far: [1.02, 1.03, 1.01] }
  },
  "small-leaved-lime": {
    leaf: { near: [0.74, 0.77, 0.77], mid: [0.73, 0.76, 0.76], far: [0.73, 0.76, 0.76] },
    autumn: { near: [1.8, 1.11, 0.78], mid: [1.77, 1.08, 0.77], far: [1.77, 1.08, 0.77] },
    bare: { near: [0.8, 0.88, 0.9], mid: [0.8, 0.88, 0.9], far: [0.8, 0.88, 0.9] }
  }
};
/** Turning sprays run between two multipliers on the autumn tint: from one that lags behind to one that has turned. */
const AUTUMN_TURN: Partial<Record<TreeAssetId, readonly [Rgb, Rgb]>> = {
  // Green-gold to clear yellow.
  "silver-birch": [
    [0.72, 1.06, 1.2],
    [1.12, 0.95, 0.8]
  ],
  // Olive to dull gold.
  "domestic-apple": [
    [0.72, 1.12, 1],
    [1.1, 0.9, 0.9]
  ],
  // Orange to red.
  "european-pear": [
    [0.95, 1.5, 1],
    [1, 0.45, 1]
  ],
  // Yellow with a little orange.
  "european-plum": [
    [0.82, 1.1, 1.1],
    [1.12, 0.78, 0.9]
  ],
  // The last green to gold.
  "weeping-willow": [
    [0.72, 1.05, 1.1],
    [1.12, 0.94, 0.85]
  ],
  // Yellow-green to old gold.
  "european-hornbeam": [
    [0.74, 1.1, 1.1],
    [1.14, 0.86, 0.85]
  ],
  // Orange to dark red.
  rowan: [
    [1.05, 1.6, 1],
    [0.88, 0.32, 1]
  ],
  // Red, a few sprays still orange.
  "edo-higan-cherry": [
    [1.05, 1.7, 1],
    [0.95, 0.3, 1]
  ],
  // The last green to clear yellow.
  ginkgo: [
    [0.86, 1.05, 1.3],
    [1.1, 0.97, 0.8]
  ],
  // Scarlet to deep red.
  "japanese-maple": [
    [1.1, 1.7, 0.9],
    [0.9, 0.3, 1.1]
  ],
  // Amber to red-orange.
  "japanese-zelkova": [
    [1, 1.45, 1],
    [1, 0.55, 1]
  ],
  // Yellow-green through copper to red-brown.
  "european-beech": [
    [0.86, 1.3, 1.2],
    [1.14, 0.7, 0.8]
  ],
  // Olive through gold to russet.
  "pedunculate-oak": [
    [0.8, 1.16, 1],
    [1.2, 0.84, 1]
  ],
  // Green to gold.
  "small-leaved-lime": [
    [0.83, 1.0425, 1.17],
    [1.17, 0.9575, 0.83]
  ]
};
/** The month before: from leaves still green to the first yellow ones, on the plain atlas. */
const FIRST_TURN: readonly [Rgb, Rgb] = [
  [0.8, 0.86, 0.6],
  [2.5, 1.3, 0.26]
];
/** How far each tree has got then, from its last sprays to its first; the maple is late. */
const FIRST_TURNED: Partial<Record<TreeAssetId, readonly [number, number]>> = {
  "edo-higan-cherry": [0, 0.85],
  ginkgo: [0.3, 1],
  "japanese-maple": [0, 0.5],
  "japanese-zelkova": [0.15, 0.95]
};
/** What a tree shows where its files are named otherwise; `default`: without a month, as in the other editions. */
const SHOWS: Partial<Record<TreeAssetId, Partial<Record<TreeAppearance | "default", TreeAssetLook>>>> = {
  "date-palm": { default: "fruit", unripe: "fruit" },
  "domestic-apple": { default: "fruit" },
  "european-pear": { default: "fruit" },
  "european-plum": { default: "fruit" },
  olive: { default: "fruit" },
  rowan: { default: "fruit" },
  tamarisk: { default: "bloom" }
};

export function lookOf(id: TreeAssetId, options?: TreeAppearanceOptions): TreeAssetLook {
  const appearance = options?.appearance,
    own = appearance === "bare" || appearance === "bloom" || appearance === "fruit" ? appearance : "leafy",
    look = SHOWS[id]?.[appearance ?? "default"] ?? own;
  return TREE_ASSET_MANIFEST.trees[id].looks[look] ? look : "leafy";
}
const foliageOf = (look: TreeAssetLook, options?: TreeAppearanceOptions): Foliage => {
  if ((look === "fruit" || look === "leafy") && options?.autumnPalette) return "autumn";
  if (look !== "leafy") return look;
  if (options?.appearance === "turning" || options?.appearance === "flush") return options.appearance;
  return options?.appearance === "autumn" || options?.autumnPalette ? "autumn" : "leaf";
};

/** The look a month shows, and the linear multipliers on its atlas for a spray whose place hashes to `hash` (0..1). */
export function foliagePaint(id: TreeAssetId, options?: TreeAppearanceOptions) {
  const look = lookOf(id, options),
    foliage = foliageOf(look, options),
    turning = foliage === "turning",
    tints = FOLIAGE_TINTS[id],
    turn = turning ? FIRST_TURN : foliage === "autumn" ? AUTUMN_TURN[id] : undefined,
    [from, to] = (turning && FIRST_TURNED[id]) || [0, 1];
  return {
    look,
    foliage,
    colourAt(tier: TreeAssetTier, hash: number): number[] {
      const tint: Rgb = turning ? [1, 1, 1] : (tints[foliage] ?? tints.leaf)[tier],
        turned = from + (to - from) * hash;
      return tint.map((c, k) => c * (turn ? turn[0][k] + (turn[1][k] - turn[0][k]) * turned : 1));
    }
  };
}
