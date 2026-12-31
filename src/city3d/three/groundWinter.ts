import { dot, mix, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import type { TreeSeason } from "@/city3d/treeSeason";

/** Withered grass, linear, for a brightness of 1; its brightness beside the green it was; and the green that is left. */
const WITHERED = { straw: [0.87, 0.72, 0.38], light: 0.86, green: 0.16 } as const;
const LUMINANCE = [0.2126, 0.7152, 0.0722] as const;
/** The grass turns with the leaves, but not all of it at once. */
const TURNING = 0.4;

/**
 * How wintry the ground is, 0..1. It follows the oak, so that the ground withers in the months the trees are bare: by the
 * month's temperature, half a year later south of the equator, and never where there is no cold season.
 */
export function groundWinter(season: TreeSeason | undefined): number {
  const look = season?.look("pedunculate_oak")?.appearance;
  return look === "bare" ? 1 : look === "autumn" ? TURNING : 0;
}

/** Grass of a linear colour once it has withered. */
export function witheredColour(colour: readonly [number, number, number], winter: number): [number, number, number] {
  const light = colour.reduce((sum, c, i) => sum + c * LUMINANCE[i], 0) * WITHERED.light,
    share = winter * (1 - WITHERED.green);
  return colour.map((c, i) => c + (WITHERED.straw[i] * light - c) * share) as [number, number, number];
}

/** The same in a shader, fully withered. */
export const witheredGrass = (colour: Node<"vec3">): Node<"vec3"> =>
  mix(vec3(...WITHERED.straw).mul(dot(colour, vec3(...LUMINANCE)).mul(WITHERED.light)), colour, WITHERED.green);
