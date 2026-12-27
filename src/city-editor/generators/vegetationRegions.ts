import type { TreeSpecies } from "@/buildings/landscape/treeSpecies";
import { type TreeBiome, treeBiomeForClimate } from "@/city-editor/generators/landscapeVegetation";
import type { LandscapeClimate } from "@/city-editor/types/contracts/landscape";
import type { Point } from "@/city-editor/types/primitives";
import type { VegetationRegion } from "@/data/vegetationRegions";
import { forestTreeRandom } from "./forestCandidates";

/** Species and their weights. */
type Mixture = readonly (readonly [TreeSpecies, number])[];
interface RegionalFlora {
  /** Share of the woodland that is cherry groves. */
  groves: number;
  /** The wood between the groves. */
  woodland: Mixture;
  /** Parks and gardens. */
  garden: Mixture;
}

/**
 * Visual mixtures (docs/plan/ce-japanese-seasonal-trees.md §3), not calibrated natural distributions. Kin already
 * modelled stand for trees that look much the same from a town: pedunculate oak for konara and mizunara, European beech
 * for buna, silver birch for shirakaba. No conifers: from afar any of them reads as a fir.
 */
const FLORAS: Record<VegetationRegion, RegionalFlora> = {
  japanSatoyama: {
    groves: 0.25,
    woodland: [
      ["japanese_maple", 41],
      ["japanese_zelkova", 38],
      ["pedunculate_oak", 21]
    ],
    garden: [
      ["edo_higan_cherry", 40],
      ["japanese_maple", 25],
      ["japanese_zelkova", 20],
      ["ginkgo", 15]
    ]
  },
  japanMountain: {
    groves: 0.1,
    woodland: [
      ["japanese_maple", 45],
      ["european_beech", 29],
      ["japanese_zelkova", 17],
      ["silver_birch", 5],
      ["pedunculate_oak", 4]
    ],
    garden: [
      ["japanese_maple", 40],
      ["edo_higan_cherry", 35],
      ["japanese_zelkova", 25]
    ]
  },
  japanScenic: {
    groves: 0.45,
    woodland: [
      ["japanese_zelkova", 46],
      ["japanese_maple", 38],
      ["ginkgo", 16]
    ],
    garden: [
      ["edo_higan_cherry", 50],
      ["japanese_maple", 35],
      ["ginkgo", 15]
    ]
  }
};
/** Trees of a graveyard or temple yard whose own planting is a churchyard's. */
const YARD: Mixture = [
  ["oriental_evergreen", 60],
  ["ginkgo", 40]
];
const CHURCHYARD: ReadonlySet<TreeSpecies> = new Set(["sacred_yew", "mediterranean_cypress"]);

/** Temperate country, where these floras grow. */
const ZONES: ReadonlySet<TreeBiome> = new Set(["preferred", "temperate", "cedar", "conifer", "fir"]);
const COLDEST_C = 3;

/** Whether the climate is one the regional floras grow in; elsewhere the biome's own trees stand. */
export const growsRegionalFlora = (zone: TreeBiome, temperatureC: number | undefined): boolean =>
  ZONES.has(zone) && (temperatureC === undefined || temperatureC > COLDEST_C);

/** Mean width of a patch of wood, in metres: some eight trees across. */
const PATCH = 64;
/** Trees that stand among the others: cherries outside their groves, and other trees within them. */
const STRAY = 0.03;
/** Share of the trees between the groves that are of their patch's own kind. */
const FOLLOWS_PATCH = 0.45;

type PatchCentre = readonly [x: number, y: number, name: string];
const centres = new Map<string, PatchCentre>();
const KEPT_CENTRES = 20_000;
function centreOf(seed: string, gx: number, gy: number): PatchCentre {
  const name = `${seed}:patch:${gx}:${gy}`;
  let centre = centres.get(name);
  if (!centre) {
    if (centres.size >= KEPT_CENTRES) centres.clear();
    centre = [(gx + forestTreeRandom(`${name}:x`)) * PATCH, (gy + forestTreeRandom(`${name}:y`)) * PATCH, name];
    centres.set(name, centre);
  }
  return centre;
}

/** The patch a point lies in: the wood is divided among scattered centres, so patches have uneven outlines. */
function patchAt(seed: string, x: number, y: number): string {
  const gx = Math.floor(x / PATCH),
    gy = Math.floor(y / PATCH);
  let nearest = Infinity,
    name = "";
  for (let i = gx - 1; i <= gx + 1; i++)
    for (let j = gy - 1; j <= gy + 1; j++) {
      const centre = centreOf(seed, i, j),
        distance = (centre[0] - x) ** 2 + (centre[1] - y) ** 2;
      if (distance < nearest) {
        nearest = distance;
        name = centre[2];
      }
    }
  return name;
}

const isGrove = (patch: string, { groves }: RegionalFlora) => forestTreeRandom(`${patch}:grove`) < groves;

/** The cherry groves of a wood; none without a flora that has them. */
export function cherryGroves(
  climate: LandscapeClimate & { seed: string }
): { species: TreeSpecies; at(x: number, y: number): boolean } | undefined {
  if (!climate.vegetation || !growsRegionalFlora(treeBiomeForClimate(climate), climate.temperatureC)) return undefined;
  const flora = FLORAS[climate.vegetation];
  return { species: "edo_higan_cherry", at: (x, y) => isGrove(patchAt(climate.seed, x, y), flora) };
}

function pick(mixture: Mixture, roll: number): TreeSpecies {
  let left = roll * mixture.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [species, weight] of mixture) {
    left -= weight;
    if (left < 0) return species;
  }
  return mixture[mixture.length - 1][0];
}

/** The tree of a regional flora at a point, or none where the climate or the planting keeps its own. */
export function regionalTree(
  preferred: TreeSpecies,
  climate: LandscapeClimate & { seed: string },
  zone: TreeBiome,
  [x, y]: Point,
  context: "planting" | "woodland"
): TreeSpecies | undefined {
  if (!climate.vegetation || !growsRegionalFlora(zone, climate.temperatureC)) return undefined;
  const { seed } = climate,
    own = `${seed}:flora:${x}:${y}`;
  if (preferred !== "garden_parkland") return CHURCHYARD.has(preferred) ? pick(YARD, forestTreeRandom(own)) : undefined;
  const flora = FLORAS[climate.vegetation];
  if (context === "planting") return pick(flora.garden, forestTreeRandom(own));
  const patch = patchAt(seed, x, y),
    stray = forestTreeRandom(`${own}:stray`) < STRAY;
  if (isGrove(patch, flora) !== stray) return "edo_higan_cherry";
  const follows = forestTreeRandom(`${own}:follows`) < FOLLOWS_PATCH;
  return pick(flora.woodland, forestTreeRandom(follows ? `${patch}:kind` : own));
}
