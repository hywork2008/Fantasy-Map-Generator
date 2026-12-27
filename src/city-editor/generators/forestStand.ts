import type { TreeSpecies } from "@/buildings/landscape/treeSpecies";
import type { ForestSettings } from "@/city-editor/types/contracts/forest";
import type { Point } from "@/city-editor/types/primitives";
import { forestTreeRandom } from "./forestCandidates";

/** How close the trees of a wood stand and how wide they grow: one rule for the plan, the saved trees and the 3D view. */

export type ForestDensity = ForestSettings["density"];

/** Side of the square that holds one tree at most, in metres. */
export const STAND_CELL = 8;
/** The mean crown the thinner woods draw, in metres: trees of this radius stand ten metres high. */
const MEAN_CROWN = 3.35;

interface Crowns {
  min: number;
  span: number;
}
interface ForestStand {
  /** Share of the squares that hold a tree. */
  chance: number;
  /** Radii of the standing trees, in metres. */
  crown: Crowns;
  /** Radii on the plan and of the saved trees: the thinner woods have always drawn them wider there. */
  planCrown: Crowns;
  /** The crowns close over the floor; a tree at the edge stays small enough to fit instead of being left out. */
  closed: boolean;
}

const OPEN: Crowns = { min: 2.7, span: 1.3 },
  OPEN_PLAN: Crowns = { min: 3.5, span: 1.5 },
  CLOSED: Crowns = { min: 4.5, span: 1.8 };

export const FOREST_STANDS: Readonly<Record<ForestDensity, ForestStand>> = {
  sparse: { chance: 0.5, crown: OPEN, planCrown: OPEN_PLAN, closed: false },
  standard: { chance: 0.8, crown: OPEN, planCrown: OPEN_PLAN, closed: false },
  // As many trees as an old beech wood; their crowns hide about nine tenths of the ground.
  dense: { chance: 1, crown: CLOSED, planCrown: CLOSED, closed: true }
};

/** Trees of dry country, and low ones: they never close into a high wood, however dense. */
const LOW_TREES: ReadonlySet<TreeSpecies> = new Set([
  "date_palm",
  "umbrella_thorn",
  "saxaul",
  "tamarisk",
  "olive",
  "red_mangrove",
  "rowan"
]);
/** In a closed wood conifers without proportions of their own grow slender (height / crown radius). */
const SLENDER = 3.6;
const CONIFERS: ReadonlySet<TreeSpecies> = new Set(["norway_spruce", "silver_fir", "western_red_cedar"]);

/** Trees that spread wider than the others of a wood: how much, and the widest they get, in metres. */
const SPREADING: Partial<Record<TreeSpecies, number>> = { edo_higan_cherry: 1.5 };
const WIDEST_SPREAD = 7.5;
const spread = (species: TreeSpecies, radius: number): number =>
  Math.max(radius, Math.min(WIDEST_SPREAD, radius * (SPREADING[species] ?? 1)));

/** Radius in a park, planted for a crown of `radius`; no wider than the tree's own model. */
export const parkCrownRadius = (species: TreeSpecies, radius: number): number =>
  Math.max(radius, Math.min(5.8, spread(species, radius)));

/** The smallest crown at the edge of a closed wood, in metres. */
export const SMALLEST_CROWN = 2.2;
/** Every crown stays this far inside the wood, in metres. */
const EDGE_GAP = 0.1;

export const closesCanopy = (density: ForestDensity, species: TreeSpecies): boolean =>
  FOREST_STANDS[density].closed && !LOW_TREES.has(species);

const radiusOf = ({ min, span }: Crowns, roll: number) => min + roll * span;
/** The widest crown any tree of the wood can have. */
export const widestCrown = (density: ForestDensity): number =>
  Math.max(radiusOf(FOREST_STANDS[density].crown, 1), WIDEST_SPREAD);

/** Radius of a standing tree. `roll`: 0..1. */
export const crownRadius = (density: ForestDensity, species: TreeSpecies, roll: number): number =>
  spread(species, radiusOf(closesCanopy(density, species) ? FOREST_STANDS[density].crown : OPEN, roll));

/** Radius on the plan and of a saved tree. */
export const planCrownRadius = (density: ForestDensity, species: TreeSpecies, roll: number): number =>
  spread(species, radiusOf(closesCanopy(density, species) ? FOREST_STANDS[density].planCrown : OPEN_PLAN, roll));

/** The crown that fits with the wood's edge `clearance` metres away, or none. A spreading tree gives up its extra width. */
export function fittingCrown(
  density: ForestDensity,
  radius: number,
  clearance: number,
  species?: TreeSpecies
): number | undefined {
  if (clearance >= radius + EDGE_GAP) return radius;
  const smaller = clearance - EDGE_GAP;
  if (FOREST_STANDS[density].closed) return smaller >= SMALLEST_CROWN ? smaller : undefined;
  return smaller >= radius / ((species && SPREADING[species]) ?? 1) ? smaller : undefined;
}

/** Height of a standing tree in units of ten metres. `heightToRadius`: the species' own proportions, where known. */
export function treeHeightScale(
  density: ForestDensity,
  species: TreeSpecies,
  radius: number,
  roll: number,
  heightToRadius?: number
): number {
  const closed = closesCanopy(density, species),
    ratio = heightToRadius ?? (closed && CONIFERS.has(species) ? SLENDER : undefined);
  return (0.8 + roll * 0.4) * (ratio === undefined ? (closed ? radius / MEAN_CROWN : 1) : (radius * ratio) / 10);
}

/** How much larger than the thinner woods' trees these grow on average: 1 outside closed woods. */
export function standGrowth(density: ForestDensity, species: readonly TreeSpecies[]): number {
  if (!species.length) return 1;
  const { min, span } = FOREST_STANDS[density].crown,
    closed = species.filter(kind => closesCanopy(density, kind)).length / species.length;
  return 1 + closed * ((min + span / 2) / MEAN_CROWN - 1);
}

/** The tree a square of the wood may hold, wherever the wood's edge runs; none where the density leaves a gap. */
export function standTree(
  seed: string,
  density: ForestDensity,
  gx: number,
  gy: number
): { id: string; point: Point } | undefined {
  const id = `${gx},${gy}`,
    key = `${seed}:tree:${id}`;
  if (forestTreeRandom(`${key}:density`) > FOREST_STANDS[density].chance) return undefined;
  return {
    id,
    point: [
      (gx + 0.2 + forestTreeRandom(`${key}:x`) * 0.6) * STAND_CELL,
      (gy + 0.2 + forestTreeRandom(`${key}:y`) * 0.6) * STAND_CELL
    ]
  };
}

/** Room a trunk with its roots takes up on the ground, in metres. */
const TRUNK = { sparse: 0.35, standard: 0.35, dense: 0.6 } as const;

/** Tells whether something `reach` metres round would stand in a trunk. Remembers the squares it has looked at. */
export function trunkTest(seed: string, density: ForestDensity): (x: number, y: number, reach: number) => boolean {
  const squares = new Map<string, Point | undefined>(),
    at = (gx: number, gy: number) => {
      const key = `${gx},${gy}`;
      if (!squares.has(key)) squares.set(key, standTree(seed, density, gx, gy)?.point);
      return squares.get(key);
    };
  return (x, y, reach) => {
    const room = reach + TRUNK[density];
    for (let gx = Math.floor((x - room) / STAND_CELL); gx <= Math.floor((x + room) / STAND_CELL); gx++)
      for (let gy = Math.floor((y - room) / STAND_CELL); gy <= Math.floor((y + room) / STAND_CELL); gy++) {
        const trunk = at(gx, gy);
        if (trunk && Math.hypot(trunk[0] - x, trunk[1] - y) < room) return true;
      }
    return false;
  };
}
