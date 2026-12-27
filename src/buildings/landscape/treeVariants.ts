import * as THREE from "three";
import type { Author } from "@/buildings/authors";
import { type ModelCredit, type ModelVariant, variantId } from "@/buildings/modelVariants";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { createTreeAssetModel, loadTreeAsset, treeAssetReady } from "@/city3d/three/treeAssets";
import { JAPANESE_TREES, type JapaneseTree } from "./japaneseTrees";
import { createNorwaySpruceOpus } from "./norwaySpruceOpus";
import { applySeasonalLook, SEASONAL_LOOKS, type SeasonalLookSpecies } from "./seasonalLooks";
import { createSmallLeavedLimeOpus } from "./smallLeavedLimeOpus";
import { createTemperateTreeCodexMedium } from "./temperateTreeCodexMedium";
import type { TreeAssetId } from "./treeAssetManifest";
import { TREE_PHENOLOGY } from "./treePhenology";
import { TREE_QUALITIES, type TreeQuality } from "./treeQuality";
import type { TreeAppearanceOptions } from "./treeSeasonLayers";
import {
  createLandscapeTree,
  FRUIT_LAYER_EDITIONS,
  hasTreeQualityLevels,
  TREE_SPECIES,
  type TreeSpecies
} from "./trees";

/** Author of each species' model; reduced tiers credit their own authors below. */
export const TREE_AUTHORS: Record<TreeSpecies, Author> = {
  arabica_coffee: "Codex GPT-6.1 Sol",
  cacao: "Codex GPT-6.1 Sol",
  sweet_chestnut: "Codex GPT-6.1 Sol",
  lemon: "Codex GPT-6.1 Sol",
  common_fig: "Codex GPT-6.1 Sol",
  european_plum: "Codex GPT-6.1 Sol",
  european_pear: "Codex GPT-6.1 Sol",
  domestic_apple: "Codex GPT-6.1 Sol",
  scots_pine: "Codex GPT-6.1 Sol",
  european_hornbeam: "Codex GPT-6.1 Sol",
  pedunculate_oak: "Codex GPT-6.1 Sol",
  european_beech: "Codex GPT-6.1 Sol",
  garden_parkland: "Codex GPT-6.1 Sol",
  norway_spruce: "Codex GPT-6.1 Sol",
  silver_birch: "Codex GPT-6.1 Sol",
  sacred_yew: "Codex GPT-6.1 Sol",
  date_palm: "Claude Opus 5.5",
  date_palm_orchard: "Claude Opus 5.5",
  date_palm_orchard_male: "Claude Opus 5.5",
  date_palm_orchard_young: "Claude Opus 5.5",
  umbrella_thorn: "Claude Opus 5.5",
  saxaul: "Claude Opus 5.5",
  kapok: "Claude Opus 5.5",
  western_red_cedar: "Claude Opus 5.5",
  black_alder: "Claude Opus 5.5",
  olive: "Claude Opus 5.5",
  olive_orchard: "Claude Opus 5.5",
  silver_fir: "Claude Opus 5.5",
  red_mangrove: "Claude Opus 5.5",
  tamarisk: "Claude Opus 5.5",
  rowan: "Claude Opus 5.5",
  canary_pine: "Claude Opus 5.5",
  mediterranean_cypress: "Claude Opus 5.5",
  oriental_evergreen: "Claude Opus 5.5",
  sacred_bodhi_and_fig: "Claude Opus 5.5",
  peaceful_willow: "Claude Opus 5.5",
  edo_higan_cherry: "Claude Opus 5.6",
  japanese_maple: "Claude Opus 5.6",
  ginkgo: "Claude Opus 5.6",
  japanese_zelkova: "Claude Opus 5.6"
};

export function treeFamily(species: TreeSpecies): string {
  return `tree.${species.replaceAll("_", "-")}`;
}

/** Level key for CE requests: species without tiers ship one model. */
export function treeLevel(species: TreeSpecies, quality: string): string {
  return hasTreeQualityLevels(species) ? quality : "default";
}

const TIERS_ADDED: ModelCredit = {
  author: "Codex GPT-6.1 Sol",
  date: "2026-10-29",
  note: "Four quality tiers",
  commit: "45e24d51d"
};

/** Files a tree is built from, loaded once per page and look. Until then its stand-in is drawn, never nothing. */
export interface TreeFiles {
  /** The registered variant that stands in, at the same level. */
  standIn: string;
  ready(options?: TreeAppearanceOptions): boolean;
  /** Loads what `create` needs for this look; null while the page has no renderer to load for. */
  load(options?: TreeAppearanceOptions): Promise<void> | null;
}

/** Tree variants take the seasonal look; factories without seasonal layers ignore it. */
export interface TreeVariant extends ModelVariant<[TreeAppearanceOptions?]> {
  /** Present when `create` needs loaded files; before they are ready, `create` builds the stand-in. */
  files?: TreeFiles;
}

/**
 * Another author's edition takes the same recolouring looks as the registered tiers. Editions
 * without their own winter twigs show the registered tier's bare tree of the same species.
 */
function seasonalEdition(
  species: TreeSpecies,
  quality: TreeQuality,
  create: () => CityStructureMeshes,
  options?: TreeAppearanceOptions
): CityStructureMeshes {
  if (options?.appearance === "bare") return createLandscapeTree(species, quality, options);
  const look = SEASONAL_LOOKS[species as SeasonalLookSpecies];
  return look ? applySeasonalLook(look, quality, create(), options) : create();
}

/** Trees made in Blender from the start: only the distant silhouette is modelled in code. */
function blenderOnlyVariants(species: JapaneseTree): TreeVariant[] {
  const family = treeFamily(species),
    author = TREE_AUTHORS[species];
  return [
    {
      id: variantId(family, "low", author),
      family,
      level: "low",
      author,
      credits: [
        { author, date: "2026-12-27", note: "Fitted foliage masses in the size and colours of the Blender tree" }
      ],
      create: options => createLandscapeTree(species, "low", options)
    },
    ...blenderEditions(species, BLENDER_EDITIONS[species]!)
  ];
}

function tieredVariants(species: TreeSpecies): TreeVariant[] {
  if ((JAPANESE_TREES as readonly TreeSpecies[]).includes(species)) return blenderOnlyVariants(species as JapaneseTree);
  const family = treeFamily(species);
  // Historical comparison models are explicit overrides, never a fallback for a new species.
  const comparisonMedium = COMPARISON_MEDIUM[species];
  const author = TREE_AUTHORS[species];
  const orchard =
    species === "domestic_apple" ||
    species === "european_pear" ||
    species === "european_plum" ||
    species === "common_fig" ||
    species === "lemon" ||
    species === "sweet_chestnut" ||
    species === "cacao" ||
    species === "arabica_coffee";
  const boreal = species === "norway_spruce" || species === "silver_birch";
  const conifer = species === "western_red_cedar" || species === "silver_fir";
  const arid = species === "date_palm" || species === "umbrella_thorn";
  const dryland = species === "saxaul" || species === "tamarisk" || species === "olive";
  const tropical = species === "kapok" || species === "red_mangrove";
  const upland = species === "black_alder" || species === "rowan" || species === "canary_pine";
  const garden =
    species === "mediterranean_cypress" ||
    species === "oriental_evergreen" ||
    species === "sacred_bodhi_and_fig" ||
    species === "peaceful_willow";
  const expanded = conifer || arid || dryland || tropical || upland || garden;
  // Grove forms keep the landscape palm's fronds and trunk generator; the olive has its own skeleton.
  const grovePalm =
    species === "date_palm_orchard" || species === "date_palm_orchard_male" || species === "date_palm_orchard_young";
  const grove = grovePalm || species === "olive_orchard";
  const variants: TreeVariant[] = TREE_QUALITIES.map(level => {
    const levelAuthor = expanded && level !== "ultra" ? "Codex GPT-6.1 Sol" : author;
    return {
      id: variantId(family, level, levelAuthor),
      family,
      level,
      author: levelAuthor,
      ...(orchard && level !== "ultra" ? { basedOn: [variantId(family, "ultra", author)] } : {}),
      ...(grovePalm
        ? {
            basedOn: [
              variantId(treeFamily("date_palm"), level, level === "ultra" ? "Claude Opus 5.5" : "Codex GPT-6.1 Sol")
            ]
          }
        : {}),
      ...(boreal && level !== "ultra" ? { basedOn: [variantId(family, "ultra", author)] } : {}),
      ...(expanded && level !== "ultra"
        ? {
            basedOn: [
              variantId(family, level === "high" ? "ultra" : "high", level === "high" ? author : "Codex GPT-6.1 Sol")
            ]
          }
        : {}),
      credits: grove
        ? [{ author, date: "2026-10-30", note: GROVE_NOTES[species as keyof typeof GROVE_NOTES] }]
        : expanded
          ? [
              {
                author: levelAuthor,
                date: "2026-10-29",
                note:
                  level === "ultra"
                    ? "Existing Opus default geometry retained as the ultra reference"
                    : level === "high"
                      ? "Reduced sprays on the original Opus branch skeleton, preserving its random sequence"
                      : arid && level === "low"
                        ? "Original curved palm frond ribbons or fitted flat umbrella canopy; reduced trunk tessellation"
                        : "Fitted high-tier foliage vertices; shared canopy-envelope normals, vertex AO, tint variation and hidden-face removal"
              },
              ...(species === "date_palm" && level === "low"
                ? [
                    {
                      author: levelAuthor,
                      date: "2026-10-30",
                      note: "Corrected low frond face winding for BV top projection"
                    }
                  ]
                : [])
            ]
          : orchard
            ? [
                {
                  author,
                  date: "2026-10-30",
                  note:
                    species === "arabica_coffee"
                      ? "New Coffea arabica: compact upright cultivated shrub, opposite horizontal laterals and glossy leaf pairs, with red oval cherries clustered at lateral nodes; four foliage tiers, not a scaled generic broadleaf tree"
                      : species === "cacao"
                        ? "New Theobroma cacao: low five-branched fan, large entire pointed leaves, copper young flushes and ribbed yellow-orange pods on short stalks from the bole and old branches; illustrative cultivated tree with four foliage tiers"
                        : species === "sweet_chestnut"
                          ? "New Castanea sativa: a broad crown on stout spreading boughs, long toothed simple leaves and green spiny burs; illustrative free-standing cultivated tree with four foliage tiers"
                          : species === "lemon"
                            ? "New Citrus x limon: short bole, compact evergreen crown, glossy elliptical leaves, occasional twig thorns and yellow elliptical fruit with apical nipples; illustrative cultivated tree with four foliage tiers"
                            : species === "common_fig"
                              ? "New Ficus carica: low stout grey boughs, a broad crown, concave three- and five-lobed leaves and green/violet figs beside leaf petioles; illustrative cultivated tree with four foliage tiers"
                              : species === "european_plum"
                                ? "New Prunus domestica: dark short bole, ascending forks, compact crown, toothed obovate leaves and bloomed purple oval drupes on short fruiting wood; illustrative cultivated tree with four foliage tiers"
                                : species === "european_pear"
                                  ? "New Pyrus communis: ascending scaffold branches, a tapering upright crown, glossy oval leaves and necked yellow-green spur-borne fruit; illustrative free-standing cultivated tree with four foliage tiers"
                                  : "New Malus domestica: short bole, spreading scaffold limbs, serrated leaves and blushed spur-borne fruit; illustrative free-standing cultivated tree with four foliage tiers"
                }
              ]
            : boreal
              ? [
                  {
                    author,
                    date: "2026-10-29",
                    note:
                      level === "ultra"
                        ? "Existing default model retained as the detailed reference"
                        : level === "high"
                          ? "Reduced foliage on the unchanged ultra branch skeleton"
                          : level === "medium"
                            ? "Whorled needle sprays or fitted pendulous leaf lobes on structural limbs"
                            : "Species-specific whorled or white-barked distant silhouette"
                  }
                ]
              : species === "european_beech" ||
                  species === "pedunculate_oak" ||
                  species === "european_hornbeam" ||
                  species === "scots_pine"
                ? [
                    {
                      author,
                      date: species === "european_hornbeam" || species === "scots_pine" ? "2026-10-30" : "2026-10-29",
                      note:
                        species === "pedunculate_oak"
                          ? "New Quercus robur: furrowed bark, crooked spreading limbs, lobed leaves and fitted foliage tiers; illustrative woodland dimensions"
                          : species === "european_hornbeam"
                            ? "New Carpinus betulus: fluted grey stem, ascending branches, pleated toothed leaves and fitted dense crown tiers; illustrative woodland dimensions"
                            : species === "scots_pine"
                              ? "New Pinus sylvestris: orange upper bark, a clear bole, irregular upper limbs, paired blue-green needles and fitted shoot tiers; illustrative woodland dimensions"
                              : "New Fagus sylvatica: smooth grey bole, ascending limbs, oval folded leaves and fitted foliage tiers; illustrative woodland dimensions"
                    }
                  ]
                : comparisonMedium && level === "low"
                  ? [
                      { ...TIERS_ADDED, note: "Seven-lobe canopy silhouette" },
                      {
                        author: "Claude Opus 5.5",
                        date: "2026-10-29",
                        note: "Crown-envelope normals, interior occlusion and leaf speckle; geometry unchanged",
                        commit: "eb36c33b8"
                      },
                      {
                        author: "Codex GPT-6.1 Sol",
                        date: "2026-10-29",
                        note: "Spread the seven crown lobes into a broad lower whorl and two leaders to match high-tier dimensions"
                      }
                    ]
                  : comparisonMedium && level === "medium"
                    ? [{ ...TIERS_ADDED, note: "Twenty-four independent lobes on short branches" }]
                    : undefined,
      create: (options?: TreeAppearanceOptions) =>
        level === "medium" && comparisonMedium
          ? seasonalEdition(species, level, comparisonMedium, options)
          : createLandscapeTree(species, level, options)
    };
  });
  const high = variantId(family, "high", "Codex GPT-6.1 Sol");
  if (comparisonMedium)
    variants.splice(2, 0, {
      id: variantId(family, "medium", "Claude Opus 5.5"),
      family,
      level: "medium",
      author: "Claude Opus 5.5",
      basedOn: [high],
      credits: [
        {
          author: "Claude Opus 5.5",
          date: "2026-10-29",
          note: "One fitted lobe per high-tier leaf spray on the high-tier branches, with the low tier's shading",
          commit: "eb36c33b8"
        },
        {
          author: "Codex GPT-6.1 Sol",
          date: "2026-10-29",
          note: "Calibrated lime lobe coverage; fitted yew lobes to the four high-tier fans with horizontal orientation, preserving Opus authorship and adoption"
        }
      ],
      create: (options?: TreeAppearanceOptions) => createLandscapeTree(species, "medium", options)
    });
  if (species === "norway_spruce") {
    const opusHigh = variantId(family, "high", "Claude Opus 5.5");
    variants.splice(
      variants.findIndex(variant => variant.level === "ultra"),
      0,
      {
        id: opusHigh,
        family,
        level: "high",
        author: "Claude Opus 5.5",
        credits: [
          {
            author: "Claude Opus 5.5",
            date: "2026-10-29",
            note: "Rebuilt from the tree itself: whorled and interwhorl limbs that dip and turn up, needles only on their outer part as fringed sprays with hanging comb branchlets (comb spruce), a needled spire, cones and dead lower stubs"
          }
        ],
        create: () => createNorwaySpruceOpus("comb")
      },
      ...(
        [
          ["brush", "Brush spruce: limbs climb from the stem, short sparse branchlets, narrower crown"],
          [
            "plate",
            "Plate spruce of boreal and high-montane stands: limbs 15-45 degrees above horizontal, flat sprays, no hanging branchlets, narrow snow-shedding crown"
          ]
        ] as const
      ).map(([form, note]) => ({
        id: variantId(family, "high", "Claude Opus 5.5", form),
        family,
        level: "high" as const,
        author: "Claude Opus 5.5" as const,
        edition: form,
        basedOn: [opusHigh],
        credits: [{ author: "Claude Opus 5.5" as const, date: "2026-10-29", note }],
        create: () => createNorwaySpruceOpus(form)
      }))
    );
    const opusPlate = variantId(family, "high", "Claude Opus 5.5", "plate");
    variants.unshift(
      {
        id: variantId(family, "low", "Claude Opus 5.5", "plate"),
        family,
        level: "low",
        author: "Claude Opus 5.5",
        edition: "plate",
        basedOn: [opusPlate],
        credits: [
          {
            author: "Claude Opus 5.5",
            date: "2026-10-29",
            note: "Plate-spruce silhouette: eight open cones whose star-shaped rims follow the climbing limb tips"
          }
        ],
        create: () => createNorwaySpruceOpus("plate", "low")
      },
      {
        id: variantId(family, "medium", "Claude Opus 5.5", "plate"),
        family,
        level: "medium",
        author: "Claude Opus 5.5",
        edition: "plate",
        basedOn: [opusPlate],
        credits: [
          {
            author: "Claude Opus 5.5",
            date: "2026-10-29",
            note: "The plate-spruce high tier on its own whorls with one fringe tooth per segment, no interwhorl limbs, limb wood, cones or dead stubs"
          }
        ],
        create: () => createNorwaySpruceOpus("plate", "medium")
      }
    );
    variants.push({
      id: variantId(family, "ultra", "Claude Opus 5.5", "plate"),
      family,
      level: "ultra",
      author: "Claude Opus 5.5",
      edition: "plate",
      basedOn: [opusPlate],
      credits: [
        {
          author: "Claude Opus 5.5",
          date: "2026-10-29",
          note: "Plate spruce at full detail: finer fringed sprays, second-order shoots fanned in each limb's plane, a fourth interwhorl limb, rounder wood and more cones"
        }
      ],
      create: () => createNorwaySpruceOpus("plate", "ultra")
    });
  }
  const fruitLayer = FRUIT_LAYER_EDITIONS[species as keyof typeof FRUIT_LAYER_EDITIONS];
  if (fruitLayer)
    for (const level of TREE_QUALITIES) {
      const base = variants.find(variant => variant.level === level && !variant.edition)!;
      variants.splice(variants.indexOf(base) + 1, 0, {
        id: variantId(family, level, "Claude Opus 5.5", fruitLayer.edition),
        family,
        level,
        author: "Claude Opus 5.5",
        edition: fruitLayer.edition,
        basedOn: [base.id],
        credits: [
          {
            author: "Claude Opus 5.5",
            date: "2026-10-30",
            note:
              species === "olive"
                ? level === "low"
                  ? "Shared fruit layer edition: no fruit at distant range, geometry unchanged"
                  : "Shared fruit layer: the triangle markers in the leaves replaced by stalked olives in pairs at leaf axils of the fruiting shoots, green to violet-black by season; medium keeps a few fruit masses"
                : level === "low"
                  ? "Shared fruit layer edition: no fruit at distant range, geometry unchanged"
                  : "Shared fruit layer: the four marker axes replaced by six branched bunches, strands carrying oval dates, yellow khalal to brown tamar, and cut bunch stalks after harvest; medium draws each bunch as one mass on its stalk"
          }
        ],
        create: (options?: TreeAppearanceOptions) => fruitLayer.models[level](options)
      });
    }
  if (species === "garden_parkland") {
    const opusHigh = variantId(family, "high", "Claude Opus 5.5");
    variants.splice(
      variants.findIndex(variant => variant.level === "ultra"),
      0,
      {
        id: opusHigh,
        family,
        level: "high",
        author: "Claude Opus 5.5",
        credits: [
          {
            author: "Claude Opus 5.5",
            date: "2026-10-29",
            note: "Own open-grown skeleton: ascending limbs to a two-layer ovoid leaf shell, outward-facing cordate leaves, sun and shade leaf colours, crown-envelope normals"
          }
        ],
        create: (options?: TreeAppearanceOptions) =>
          seasonalEdition(species, "high", () => createSmallLeavedLimeOpus("standard"), options)
      },
      {
        id: variantId(family, "high", "Claude Opus 5.5", "light"),
        family,
        level: "high",
        author: "Claude Opus 5.5",
        edition: "light",
        basedOn: [opusHigh],
        credits: [
          {
            author: "Claude Opus 5.5",
            date: "2026-10-29",
            note: "The Opus medium treatment applied to the Opus high tier: one fitted lobe per leaf spray on the same limbs"
          }
        ],
        create: (options?: TreeAppearanceOptions) =>
          seasonalEdition(species, "high", () => createSmallLeavedLimeOpus("light"), options)
      }
    );
  }
  const textured = BLENDER_EDITIONS[species],
    distant = DISTANT_TINTS[species],
    /** The tree each level drew before. */
    replaced = (level: TreeQuality) =>
      variants.find(variant => variant.level === level && variant.edition === textured?.standInEdition)!;
  const added = [
    ...(textured ? blenderEditions(species, textured, replaced) : []),
    ...(distant ? [distantEdition(species, distant, replaced("low"))] : [])
  ];
  variants.push(...added);
  return variants;
}

type Rgb = readonly [number, number, number];
interface DistantTints {
  wood: Rgb;
  leaf: Rgb;
  autumn?: Rgb;
  bloom?: Rgb;
  date?: string;
}

/**
 * The plain low tier in the colours the Blender tiers have where they hand over to it (400 m): linear multipliers on its
 * wood and on its crown in leaf and in autumn. Its own colours stand out against the lime of the same wood.
 */
const DISTANT_TINTS: Partial<Record<TreeSpecies, DistantTints>> = {
  domestic_apple: {
    wood: [0.8, 0.74, 0.66],
    leaf: [0.6, 0.55, 0.56],
    autumn: [0.64, 0.62, 0.27],
    bloom: [0.78, 0.71, 0.66],
    date: "2026-12-28"
  },
  european_pear: {
    wood: [0.64, 0.61, 0.54],
    leaf: [0.67, 0.58, 0.6],
    autumn: [0.8, 0.87, 0.26],
    bloom: [0.92, 0.85, 0.82],
    date: "2026-12-28"
  },
  european_plum: {
    wood: [0.45, 0.41, 0.41],
    leaf: [0.54, 0.51, 0.58],
    autumn: [0.68, 0.74, 0.25],
    bloom: [0.88, 0.83, 0.8],
    date: "2026-12-28"
  },
  sacred_yew: { wood: [1.07, 1.24, 1.27], leaf: [0.43, 0.4, 0.4], date: "2026-12-28" },
  mediterranean_cypress: { wood: [1.33, 1.84, 2.37], leaf: [0.7, 0.63, 0.6], date: "2026-12-28" },
  oriental_evergreen: { wood: [1.59, 2.21, 2.78], leaf: [0.63, 0.54, 0.58], date: "2026-12-28" },
  sacred_bodhi_and_fig: { wood: [1.31, 1.22, 1.16], leaf: [0.76, 0.72, 0.73], date: "2026-12-28" },
  peaceful_willow: { wood: [2.19, 2.24, 2.22], leaf: [0.5, 0.52, 0.6], autumn: [0.67, 0.56, 0.24], date: "2026-12-28" },
  norway_spruce: { wood: [1.71, 2.24, 2.64], leaf: [0.68, 0.57, 0.47], date: "2026-12-28" },
  silver_birch: { wood: [0.67, 0.64, 0.63], leaf: [0.57, 0.58, 0.51], autumn: [0.74, 0.59, 0.18], date: "2026-12-28" },
  european_hornbeam: {
    wood: [0.68, 0.72, 0.68],
    leaf: [0.57, 0.54, 0.49],
    autumn: [0.76, 0.64, 0.22],
    date: "2026-12-28"
  },
  scots_pine: { wood: [1.97, 1.86, 1.78], leaf: [0.58, 0.54, 0.48], date: "2026-12-28" },
  silver_fir: { wood: [0.65, 0.63, 0.6], leaf: [0.63, 0.55, 0.58], date: "2026-12-28" },
  western_red_cedar: { wood: [0.98, 1.62, 2.23], leaf: [0.57, 0.55, 0.54], date: "2026-12-28" },
  black_alder: { wood: [1.63, 1.68, 1.71], leaf: [0.75, 0.74, 0.68], date: "2026-12-28" },
  rowan: {
    wood: [1.16, 1.25, 1.25],
    leaf: [0.64, 0.65, 0.65],
    autumn: [0.78, 0.93, 0.27],
    bloom: [0.47, 0.55, 0.44],
    date: "2026-12-28"
  },
  canary_pine: { wood: [1.86, 2.06, 2.22], leaf: [0.72, 0.68, 0.65], date: "2026-12-28" },
  olive: { wood: [1.83, 1.88, 1.98], leaf: [0.63, 0.65, 0.6], date: "2026-12-28" },
  date_palm: { wood: [1.22, 1.33, 1.46], leaf: [0.48, 0.54, 0.49], date: "2026-12-28" },
  umbrella_thorn: { wood: [2.64, 2.74, 2.58], leaf: [0.67, 0.74, 0.7], date: "2026-12-28" },
  saxaul: { wood: [1.43, 1.37, 1.32], leaf: [0.62, 0.65, 0.63], date: "2026-12-28" },
  tamarisk: { wood: [1.62, 2.63, 3.4], leaf: [0.47, 0.51, 0.47], bloom: [0.78, 0.6, 0.67], date: "2026-12-28" },
  kapok: { wood: [1.35, 1.35, 1.35], leaf: [0.58, 0.63, 0.58], date: "2026-12-28" },
  red_mangrove: { wood: [1.72, 1.64, 1.68], leaf: [1.06, 0.75, 0.71], date: "2026-12-28" },
  european_beech: { wood: [0.83, 0.82, 0.77], leaf: [0.8, 0.73, 0.75], autumn: [0.74, 0.72, 0.5] },
  pedunculate_oak: { wood: [0.6, 0.55, 0.5], leaf: [0.66, 0.61, 0.61], autumn: [0.74, 0.75, 0.42] }
};

function distantEdition(species: TreeSpecies, tints: DistantTints, plain: TreeVariant): TreeVariant {
  const author = "Claude Opus 5.6",
    family = treeFamily(species);
  return {
    id: variantId(family, "low", author, "toned"),
    family,
    level: "low",
    author,
    edition: "toned",
    basedOn: [plain.id],
    credits: [
      {
        author,
        date: tints.date ?? "2026-12-26",
        note: "Geometry unchanged; wood and crown take the colours of the Blender tiers"
      }
    ],
    create: options => {
      const model = plain.create(options);
      const shown = options?.appearance ?? TREE_PHENOLOGY[species].defaultAppearance,
        crown =
          (shown === "bloom" && tints.bloom) ||
          ((shown === "autumn" || options?.autumnPalette) && tints.autumn) ||
          tints.leaf;
      model.pickables.forEach(({ geometry, material }, part) => {
        const color = geometry.getAttribute("color");
        const [r, g, b] = part === 0 ? tints.wood : crown;
        if (!color) (material as THREE.MeshLambertMaterial).color.multiply(new THREE.Color(r, g, b));
        else
          for (let i = 0; i < color.count; i++)
            color.setXYZ(i, color.getX(i) * r, color.getY(i) * g, color.getZ(i) * b);
      });
      return model;
    }
  };
}

interface BlenderEdition {
  asset: TreeAssetId;
  /** Its branches follow the registered ultra tier; otherwise the tree is a design of its own. */
  onRegisteredBranches: boolean;
  /** The level whose registered tree stands in at every level; otherwise each level has its own. */
  standInLevel?: "low";
  /** The edition CE drew before, where that was not the plain one. */
  standInEdition?: string;
  date?: string;
  notes: Record<"medium" | "high" | "ultra", string>;
}

/** Leaf sprays and twigs as alpha-cut cards, built in Blender (assets-src/trees) and loaded when first drawn. */
const BLENDER_EDITIONS: Partial<Record<TreeSpecies, BlenderEdition>> = {
  garden_parkland: {
    asset: "small-leaved-lime",
    onRegisteredBranches: true,
    notes: {
      medium:
        "The ultra edition with 187 cards twice as wide as the high edition's on a trunk and straight limbs; in winter one card per twig grows from bent limbs",
      high: "The ultra edition with 845 larger cards in place of 2,880 and no twig wood",
      ultra:
        "Blender-built on the Codex branch skeleton: heart-shaped leaves drawn as four sprays on one atlas, ridged bark, crown-envelope normals; autumn colour turns spray by spray, and winter has its own zigzag twigs with buds"
    }
  },
  european_beech: {
    asset: "european-beech",
    onRegisteredBranches: false,
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built high-forest beech with its own branches: a clean silver-grey bole kept to the top, climbing limbs that level out, two-ranked oval leaves held in flat plates, copper autumn from yellow-green to red-brown, and winter zigzag twigs with long pointed buds"
    }
  },
  pedunculate_oak: {
    asset: "pedunculate-oak",
    onRegisteredBranches: false,
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built woodland oak with its own branches: a stout buttressed bole that breaks up into crooked limbs of unequal reach, lobed leaves in rosettes gathered into tufts, plated bark, autumn from olive to russet, and winter shoots ending in bud clusters"
    }
  },
  norway_spruce: {
    asset: "norway-spruce",
    onRegisteredBranches: false,
    standInEdition: "plate",
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built boreal spruce: a dark spire of whorled limbs that sag and turn up at the tip, needle sprays hanging from them, scaly red-brown bark; evergreen"
    }
  },
  silver_birch: {
    asset: "silver-birch",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built birch: a white stem scarred with black and rugged at the foot, thin climbing limbs with hanging sprays of small toothed leaves, clear yellow autumn and purple-brown winter twigs"
    }
  },
  european_hornbeam: {
    asset: "european-hornbeam",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built hornbeam: a fluted steel-grey bole that breaks into many climbing limbs, a dense crown of pleated toothed leaves, old-gold autumn and winter twigs with pressed buds"
    }
  },
  scots_pine: {
    asset: "scots-pine",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built woodland Scots pine: a long clean bole, grey-brown below and orange above, dead snags, and an uneven crown of blue-green needle cushions; evergreen"
    }
  },
  silver_fir: {
    asset: "silver-fir",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built mountain fir: a pale straight bole, level limbs in regular tiers with flat glossy sprays, and a blunt top; evergreen"
    }
  },
  western_red_cedar: {
    asset: "western-red-cedar",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built rainforest cedar: a swollen fluted base, J-shaped limbs, hanging fern-like sprays of scale leaves and a nodding leader; evergreen"
    }
  },
  black_alder: {
    asset: "black-alder",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built carr alder: three dark stems from one stool, notched round leaves that fall green, and small black cones with catkins on the winter twigs"
    }
  },
  rowan: {
    asset: "rowan",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built mountain rowan: a slim grey stem beside a second one, leaves of thirteen leaflets, and sprays of their own for cream flower heads and for scarlet berries; orange to dark red autumn"
    }
  },
  canary_pine: {
    asset: "canary-pine",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built Canary pine: thick russet bark blackened by fire at the foot, tufts sprouting from the trunk, tiers of limbs and long drooping needles; evergreen"
    }
  },
  olive: {
    asset: "olive",
    onRegisteredBranches: false,
    standInEdition: "drupes",
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built old olive: a folded, spiralling bole that parts into twisted stems, narrow leaves with a third showing their whitish underside, and sprays of their own with dark drupes"
    }
  },
  date_palm: {
    asset: "date-palm",
    onRegisteredBranches: false,
    standInEdition: "bunches",
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with 24 flat fronds in place of 54 folded ones, cut from the same atlases",
      high: "The ultra edition with 40 fronds of three segments in place of 54 of five",
      ultra:
        "Blender-built oasis palm: a stem armoured with leaf bases, fronds as folded ribbons that bow under their weight, suckers at the foot, and flower strands or date bunches from atlases of their own"
    }
  },
  umbrella_thorn: {
    asset: "umbrella-thorn",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built savanna thorn: a low fork, ribs that rise and level out under a flat, thin parasol of feathered leaves; the dry season drops half of the sprays, the rains bring lighter ones"
    }
  },
  saxaul: {
    asset: "saxaul",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra: "Blender-built desert saxaul: crooked pale stems and hanging tufts of leafless jointed green shoots"
    }
  },
  tamarisk: {
    asset: "tamarisk",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built tamarisk: thin stems arching from one root, grey-green feathery plumes, sprays of their own with pink spikes, and fine red winter twigs"
    }
  },
  kapok: {
    asset: "kapok",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built kapok: plank buttresses, a tall smooth grey bole, level limbs in four storeys and hand-shaped leaves; bare for part of the dry season, lighter when the leaves return"
    }
  },
  red_mangrove: {
    asset: "red-mangrove",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built mangrove: a short bole on fifteen arching, forking prop roots dark up to the tide mark, thick leaves in rosettes and hanging propagules; evergreen"
    }
  },
  sacred_yew: {
    asset: "european-yew",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built churchyard yew: a thick bole of grown-together flutes in thin red-brown bark, low spreading limbs and a broad dark dome of two-ranked needle sprays; evergreen, without arils"
    }
  },
  mediterranean_cypress: {
    asset: "italian-cypress",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built graveyard cypress: a tight dark spindle, a twelfth as wide as tall, of standing scale-leaf sprays with a few round brown cones; evergreen"
    }
  },
  oriental_evergreen: {
    asset: "oriental-arborvitae",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built temple arborvitae: a short stripped bole twisting into three upright leaders, and flat sprays that stand on edge like fans, with small bluish cones; evergreen"
    }
  },
  sacred_bodhi_and_fig: {
    asset: "sacred-fig",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built temple fig: a ribbed pale bole, great arching limbs with a few aerial roots, and heart-shaped leaves drawn out into tails; bare for a short part of the dry season, copper-pink when the leaves return"
    }
  },
  peaceful_willow: {
    asset: "weeping-willow",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built graveyard willow: a ridged short bole, arching limbs and curtains of long whips with narrow leaves that reach down towards the ground, gold autumn, and bare yellow-brown whips in winter"
    }
  },
  domestic_apple: {
    asset: "domestic-apple",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlases",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built backyard apple: a short bole with shed flakes, low spreading limbs and a round dense crown, with sprays of their own for pink-flushed blossom among young leaves and for red-cheeked fruit; dull gold autumn and winter twigs"
    }
  },
  european_pear: {
    asset: "european-pear",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlases",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built pear: a leader kept to the top, steep limbs in a tall egg-shaped crown, glossy leaves, white blossom on bare twigs, necked yellow-green fruit and orange to red autumn"
    }
  },
  european_plum: {
    asset: "european-plum",
    onRegisteredBranches: false,
    date: "2026-12-28",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlases",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built plum: a small tree forked low into a vase of dark limbs, white blossom on bare twigs, bloomed purple fruit and yellow autumn"
    }
  },
  edo_higan_cherry: {
    asset: "edo-higan-cherry",
    onRegisteredBranches: false,
    standInLevel: "low",
    date: "2026-12-27",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlases",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built wild higan cherry: long arching limbs from a short bole, bark with level pores, umbels of notched whitish-pink flowers on bare twigs from an atlas of their own, pointed leaves, yellow to red autumn and winter twigs"
    }
  },
  japanese_maple: {
    asset: "japanese-maple",
    onRegisteredBranches: false,
    standInLevel: "low",
    date: "2026-12-27",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built wood-edge maple: a stem forked low, foliage in level tiers, seven-lobed leaves on slender stalks, autumn from yellow to deep red and paired winter twigs"
    }
  },
  ginkgo: {
    asset: "ginkgo",
    onRegisteredBranches: false,
    standInLevel: "low",
    date: "2026-12-27",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built temple ginkgo: a leader kept to the top, limbs climbing at about 45 degrees, fan leaves bunched on short spurs, clear yellow autumn and stout knobbed winter shoots"
    }
  },
  japanese_zelkova: {
    asset: "japanese-zelkova",
    onRegisteredBranches: false,
    standInLevel: "low",
    date: "2026-12-27",
    notes: {
      medium: "The ultra edition with a few wide cards on a trunk and plain limbs, cut from the same atlas",
      high: "The ultra edition with a third of the cards, each larger, and no twig wood",
      ultra:
        "Blender-built keyaki: a short bole that opens like a vase into steep limbs, smooth grey bark shedding flakes, toothed pointed leaves, autumn from yellow to red-brown and a fan of fine winter twigs"
    }
  }
};

function blenderEditions(
  species: TreeSpecies,
  { asset, onRegisteredBranches, standInLevel, date = "2026-12-26", notes }: BlenderEdition,
  replaced?: (level: TreeQuality) => TreeVariant
): TreeVariant[] {
  const author = "Claude Opus 5.6",
    family = treeFamily(species),
    ultra = variantId(family, "ultra", author, "blender");
  return (
    [
      ["medium", "far"],
      ["high", "mid"],
      ["ultra", "near"]
    ] as const
  ).map(([level, tier]) => {
    const before = level === "medium" && COMPARISON_MEDIUM[species] ? undefined : replaced?.(level);
    const standIn =
      before?.id ??
      variantId(family, standInLevel ?? level, COMPARISON_MEDIUM[species] ? "Claude Opus 5.5" : TREE_AUTHORS[species]);
    const basedOn = level !== "ultra" ? [ultra] : onRegisteredBranches ? [standIn] : undefined;
    return {
      id: variantId(family, level, author, "blender"),
      family,
      level,
      author,
      edition: "blender",
      ...(basedOn && { basedOn }),
      credits: [{ author, date, note: notes[level] }],
      files: {
        standIn,
        ready: options => treeAssetReady(asset, options),
        load: options => loadTreeAsset(asset, options)
      },
      create: options =>
        createTreeAssetModel(asset, tier, options) ??
        before?.create(options) ??
        createLandscapeTree(species, level, options)
    };
  });
}

const GROVE_NOTES = {
  olive_orchard:
    "New managed Olea europaea of the traditional rain-fed grove, pruned to the open vase: a short clean trunk, four scaffold limbs from one crotch, an open centre, a low wide crown with hanging fruiting shoots and a raised skirt; landscape-olive leaves and the shared drupe fruit layer",
  date_palm_orchard:
    "Managed fruiting female of the irrigated oasis grove: upright cleaned trunk with trimmed leaf-base stubs, no dead fronds or offshoots, eight bunches bent down below the crown in the shared fruit layer",
  date_palm_orchard_male:
    "Managed male pollinator of the irrigated oasis grove: the female's cleaned trunk and crown without bunches, with erect cream inflorescences out of split spathes when in flower",
  date_palm_orchard_young:
    "Young grove palm before bearing: a short thick stem, a crown of shorter fronds rising near the ground and two offshoots kept until they are separated"
} as const;

const COMPARISON_MEDIUM: Partial<Record<TreeSpecies, () => ReturnType<typeof createLandscapeTree>>> = {
  garden_parkland: () => createTemperateTreeCodexMedium("lime"),
  sacred_yew: () => createTemperateTreeCodexMedium("yew")
};

export const TREE_VARIANTS: readonly TreeVariant[] = TREE_SPECIES.flatMap(species =>
  hasTreeQualityLevels(species)
    ? tieredVariants(species)
    : [
        {
          id: variantId(treeFamily(species), "default", TREE_AUTHORS[species]),
          family: treeFamily(species),
          level: "default",
          author: TREE_AUTHORS[species],
          create: () => createLandscapeTree(species)
        }
      ]
);
