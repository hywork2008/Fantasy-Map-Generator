/** How a town's square, church and churchyard lie to one another and to its main road
 * (docs/plan/ce-meshless-town-churches-and-squares.md §3). */

import { makeRng } from "@/city-editor/generators/prng";
import type { Point } from "@/city-editor/types/primitives";

export type CivicSide = "north" | "east" | "south" | "west";
export const CIVIC_SIDES: readonly CivicSide[] = ["north", "east", "south", "west"];

export interface CivicPlan {
  /** The whole centre turned by this much (radians, counter-clockwise), at most an eighth of a turn either way: every
   * church keeps its long axis nearer east to west than north to south. */
  angle: number;
  /** Where the square lies from the meeting of the roads. */
  plaza: CivicSide;
  /** The square's width over its depth, of the same area; the width runs west to east before it is turned. */
  ratio: number;
  /** How much shorter the square's side away from the church is than the one beside it. */
  taper: number;
  /** Where the church stands from the square. */
  church: CivicSide;
  /** On which end of the church the churchyard lies, along the square's side: -1 to the south or west. */
  yard: 1 | -1;
  /** Where the church stands along the square's side: its middle, or flush with the end away from the yard. */
  flush: boolean;
  /** The church stands behind a row of houses, reached by an alley from the square. */
  apart: boolean;
}

/** The centre as every town had it: a square south of the crossroads, the church west of it, the churchyard south of
 * the church. Villages and towns laid out in uneven blocks still size their centre by it. */
export const PLAIN_CIVIC_PLAN: CivicPlan = {
  angle: 0,
  plaza: "south",
  ratio: 1,
  taper: 0,
  church: "west",
  yard: -1,
  flush: false,
  apart: false
};

export const sideVector = (side: CivicSide): Point =>
  ({ north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0] })[side] as Point;
const OPPOSITE: Record<CivicSide, CivicSide> = { north: "south", east: "west", south: "north", west: "east" };
export const oppositeSide = (side: CivicSide): CivicSide => OPPOSITE[side];

/** Squares by shape: near square, oblong, and the long market of a widened street. */
const RATIOS: readonly { share: number; range: readonly [number, number] }[] = [
  { share: 0.4, range: [1, 1.25] },
  { share: 0.4, range: [1.4, 1.9] },
  { share: 0.2, range: [2.1, 2.7] }
];
const APART_SHARE = 0.25;

/** A road's direction brought into an eighth of a turn either side of west to east. */
export function civicAngle(direction: Point): number {
  const quarter = Math.PI / 2,
    a = Math.atan2(direction[1], direction[0]);
  return a - Math.round(a / quarter) * quarter;
}

/**
 * The plans to try for a town, in order, each its own draw on the seed: the first the ground takes stands. All are
 * turned to the main road.
 */
export function civicPlans(seed: string, mainRoad: Point | undefined, count = 6): CivicPlan[] {
  const angle = mainRoad ? civicAngle(mainRoad) : 0;
  return Array.from({ length: count }, (_, k) => {
    const rng = makeRng(`${seed}:civic-plan:${k}`),
      plaza = CIVIC_SIDES[rng.int(0, 4)],
      // The crossroads side of the square stays open to the streets.
      sides = CIVIC_SIDES.filter(s => s !== oppositeSide(plaza)),
      church = sides[rng.int(0, 3)];
    const draw = rng(),
      shape = draw < RATIOS[0].share ? RATIOS[0] : draw < RATIOS[0].share + RATIOS[1].share ? RATIOS[1] : RATIOS[2],
      ratio = rng.range(shape.range[0], shape.range[1]),
      wide = rng() < 0.5;
    return {
      angle,
      plaza,
      ratio: wide ? ratio : 1 / ratio,
      taper: rng() < 0.5 ? rng.range(0.05, 0.25) : 0,
      church,
      yard: rng() < 0.5 ? 1 : -1,
      flush: rng() < 0.5,
      apart: rng() < APART_SHARE
    };
  });
}
