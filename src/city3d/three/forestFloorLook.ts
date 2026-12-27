import * as THREE from "three";
import { TREE_PHENOLOGY } from "@/buildings/landscape/treePhenology";
import type { TreeSpecies } from "@/buildings/landscape/trees";
import { closesCanopy } from "@/city-editor/generators/forestStand";
import { drawableTree } from "@/city3d/adoption";
import { type TreeSeason, treeLookOptions } from "@/city3d/treeSeason";
import { createBvPrototypeCache } from "./bvInstances";

/** What a wood's floor shows this month, worked out from the trees that stand on it. */

export type Rgb = readonly [number, number, number];
type Ground = "leaves" | "needles" | "dry";

const NEEDLES: ReadonlySet<TreeSpecies> = new Set([
  "scots_pine",
  "norway_spruce",
  "western_red_cedar",
  "silver_fir",
  "canary_pine",
  "mediterranean_cypress",
  "oriental_evergreen",
  "sacred_yew"
]);
/** Trees of open, dry country: they stand far apart on bare soil and shed little. */
const DRY: ReadonlySet<TreeSpecies> = new Set(["date_palm", "umbrella_thorn", "saxaul", "tamarisk", "olive"]);
const groundOf = (species: TreeSpecies): Ground =>
  NEEDLES.has(species) ? "needles" : DRY.has(species) ? "dry" : "leaves";

export interface ForestCrownTone {
  species: TreeSpecies;
  /** Share of the wood's trees. */
  share: number;
  /** Mean linear colour of the crown from above; of the twigs while the tree is bare. */
  colour: Rgb;
  state: "leaf" | "autumn" | "bare";
}

export interface ForestFloorLook {
  /** The commonest trees, at most MAX_TONES. */
  crowns: ForestCrownTone[];
  /** Shares of the trees by what they lay on the ground. */
  ground: Record<Ground, number>;
  /** Share of the trees that stay low and open even in a dense wood. */
  low: number;
  /** Shares of the leaf-shedding trees that are turning, and that are bare. */
  autumn: number;
  bare: number;
  /** The colour of leaves just fallen: that of the turning crowns. */
  fresh: Rgb;
}

export const MAX_TONES = 5;

const tones = new Map<string, Rgb>();
/**
 * The mean linear colour of a tree's upper half as its plainest model shows it: that model is matched to the detailed ones
 * and has a colour for every look, so the floor never needs a second table of colours.
 */
export function crownColour(species: TreeSpecies, season: TreeSeason | undefined): Rgb {
  const look = treeLookOptions(season?.look(species)),
    { variant } = drawableTree(species, "low", look.options),
    key = variant.id + look.suffix,
    known = tones.get(key);
  if (known) return known;
  const lease = createBvPrototypeCache().acquire({
    id: `forest-floor:${key}`,
    cacheKey: key,
    create: () => variant.create(look.options)
  });
  const sum = [0, 0, 0];
  let area = 0;
  if (lease) {
    const { geometry, material, bounds } = lease,
      position = geometry.getAttribute("position"),
      colour = geometry.getAttribute("color"),
      index = geometry.index,
      base = (Array.isArray(material) ? material[0] : material) as THREE.Material & { color?: THREE.Color },
      [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
      from = bounds.max.y * 0.45;
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const at = [0, 1, 2].map(k => index?.getX(i + k) ?? i + k);
      a.fromBufferAttribute(position, at[0]);
      b.fromBufferAttribute(position, at[1]).sub(a);
      c.fromBufferAttribute(position, at[2]).sub(a);
      if (a.y < from) continue;
      // Leaf cards and shells may face either way; what lies flat is what shows from above.
      const seen = Math.abs(n.crossVectors(b, c).y);
      area += seen;
      for (let k = 0; k < 3; k++) {
        const own = colour ? (at.reduce((s, v) => s + colour.getComponent(v, k), 0) / 3) * seen : seen;
        sum[k] += own * (base.color ? base.color.toArray()[k] : 1);
      }
    }
    lease.release();
  }
  const tone: Rgb = area > 0 ? [sum[0] / area, sum[1] / area, sum[2] / area] : [0.1, 0.16, 0.06];
  tones.set(key, tone);
  return tone;
}

/** `sample`: the species of trees taken evenly over the wood. */
export function forestFloorLook(sample: readonly TreeSpecies[], season: TreeSeason | undefined): ForestFloorLook {
  const counts = new Map<TreeSpecies, number>();
  for (const species of sample) counts.set(species, (counts.get(species) ?? 0) + 1);
  const total = Math.max(1, sample.length),
    ground = { leaves: 0, needles: 0, dry: 0 };
  let shedding = 0,
    autumn = 0,
    bare = 0;
  const all = [...counts].map(([species, count]): ForestCrownTone => {
    const look = season?.look(species),
      state =
        look?.appearance === "bare" ? "bare" : look?.appearance === "autumn" || look?.autumnPalette ? "autumn" : "leaf";
    ground[groundOf(species)] += count / total;
    if (TREE_PHENOLOGY[species].leafHabit === "deciduous") {
      shedding += count;
      if (state === "autumn") autumn += count;
      if (state === "bare") bare += count;
    }
    return { species, share: count / total, colour: crownColour(species, season), state };
  });
  all.sort((a, b) => b.share - a.share || a.species.localeCompare(b.species));
  const crowns = all.slice(0, MAX_TONES),
    kept = crowns.reduce((n, crown) => n + crown.share, 0) || 1,
    turning = all.filter(crown => crown.state === "autumn"),
    turned = turning.reduce((n, crown) => n + crown.share, 0);
  const mean = (k: number) => turning.reduce((n, { colour, share }) => n + colour[k] * share, 0) / turned;
  return {
    crowns: crowns.map(crown => ({ ...crown, share: crown.share / kept })),
    ground,
    low: sample.filter(species => !closesCanopy("dense", species)).length / total,
    autumn: shedding ? autumn / shedding : 0,
    bare: shedding ? bare / shedding : 0,
    fresh: turned ? [mean(0), mean(1), mean(2)] : [0, 0, 0]
  };
}

/** One colour for the whole floor, until its pictures are there or when they cannot be. */
export function forestFloorPlain({ crowns }: ForestFloorLook): THREE.Color | undefined {
  if (!crowns.length) return undefined;
  const plain = new THREE.Color(0, 0, 0);
  for (const { colour, share } of crowns) {
    plain.r += colour[0] * share;
    plain.g += colour[1] * share;
    plain.b += colour[2] * share;
  }
  return plain.multiplyScalar(0.75);
}
