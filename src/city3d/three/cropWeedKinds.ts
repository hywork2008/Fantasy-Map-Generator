import { noise, smooth } from "./cropNoise";
import { type CropHabit, GROUND_PLANT_KINDS, WEED_KINDS, type WeedKind } from "./cropPeriod";

/** On open ground every plant stands whole, at `low` to `high` times the size of its model. */
const GROUND_PLANTS = {
  grass: {
    plants: [
      [0, 0.3],
      [1, 0.4],
      [2, 0.3]
    ],
    low: 0.55,
    high: 1.15,
    max: 2
  },
  mayweed: { plants: [[3, 1]], low: 0.7, high: 1.1, max: 2 },
  dock: { plants: [[4, 1]], low: 0.5, high: 0.9, max: 2 },
  thistle: { plants: [[5, 1]], low: 0.6, high: 1.1, max: 2 }
} as const;
/**
 * The manifest's plants of each kind and their shares: near the harvest many poppies stand in seed. Heights are shares of
 * the corn's, up to the tallest the plant grows (drawn up among the straw): most flower under the ears, a few beside them.
 */
export const WEED_PLANTS: Readonly<
  Record<
    WeedKind,
    { plants: readonly (readonly [plant: number, share: number])[]; low: number; high: number; max: number }
  >
> = {
  poppy: {
    plants: [
      [0, 0.27],
      [1, 0.24],
      [2, 0.14],
      [3, 0.35]
    ],
    low: 0.58,
    high: 0.93,
    max: 1.35
  },
  cornflower: {
    plants: [
      [4, 0.6],
      [5, 0.4]
    ],
    low: 0.6,
    high: 0.95,
    max: 1.4
  },
  corncockle: {
    plants: [
      [6, 0.55],
      [7, 0.45]
    ],
    low: 0.6,
    high: 0.97,
    max: 1.45
  },
  ...GROUND_PLANTS
};
/** Weeds: a jittered grid whose places are taken seldom, and often in a kind's patches (measured in squares of WEED_PATCH_METERS). */
export const WEED_METERS = 0.5;
export const WEED_PATCH_METERS = 2;
const WEED_CHANCE = { anywhere: 0.012, patch: 0.42 } as const;

const ALL_WEEDS: readonly WeedKind[] = [...WEED_KINDS, ...GROUND_PLANT_KINDS];
export const weedKinds = (habit: CropHabit) => ALL_WEEDS.filter(kind => (habit.weeds[kind] ?? 0) > 0);
/** How likely a plant of each kind is at a place of the grid. */
export const weedChances = (habit: CropHabit, kinds: readonly WeedKind[], x: number, y: number) =>
  kinds.map(kind => {
    const salt = 40 + ALL_WEEDS.indexOf(kind) * 2,
      patch = smooth((noise(x, y, 13, salt) + 0.5 * noise(x, y, 5, salt + 1) - 0.25) / 0.6);
    return habit.weeds[kind]! * (WEED_CHANCE.anywhere + WEED_CHANCE.patch * patch);
  });
