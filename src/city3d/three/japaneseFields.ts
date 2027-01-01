import { cropHash } from "./cropNoise";
import { type CropHabit, type CropKind, cropHabit } from "./cropPeriod";

/**
 * The farming year of a Japanese town's fields, month by month (docs/plan/ce-japanese-seasonal-fields.md). Months are
 * those of the northern half of the globe: `TreeSeason.northernMonth`.
 */

/** A crop that stands in a field: the kind whose models it takes, how it grew and its tint beside the ripe crop's. */
export interface StandingCrop {
  kind: CropKind;
  habit: CropHabit;
  tint: readonly [number, number, number];
}

export interface PaddyMonth {
  /** Flooded, or drained and dry. */
  flooded: boolean;
  /** The share of the water young plants hide. */
  seedlings: number;
  crop?: StandingCrop;
  /** The sheaves of the month before hang on their racks. */
  racks: boolean;
}

/** A dry field: its standing crop, or what its rows show, 0..1 and its sRGB colour. */
export interface DryMonth {
  crop?: StandingCrop;
  rows: number;
  colour: string;
}

const PLAIN = [1, 1, 1] as const;
const grown = (
  kind: CropKind,
  height?: number,
  more: Partial<CropHabit> = {},
  tint: StandingCrop["tint"] = PLAIN
): StandingCrop => {
  const habit = cropHabit(kind, undefined);
  return { kind, habit: { ...habit, height: height ?? habit.height, ...more }, tint };
};

const water = (seedlings = 0, crop?: StandingCrop): PaddyMonth => ({ flooded: true, seedlings, crop, racks: false }),
  drained = (crop?: StandingCrop, racks = false): PaddyMonth => ({ flooded: false, seedlings: 0, crop, racks }),
  RIPE = grown("rice");

/**
 * January to December. Middling rice was reaped in the first half of October and late rice in that of November, as far
 * as is known; the sheaves hung for twenty to thirty days. The water is let off before the harvest.
 */
const PADDY_YEAR: readonly PaddyMonth[] = [
  drained(),
  drained(),
  water(),
  water(),
  water(0.12, grown("greenrice", 0.2, { sparse: true })),
  water(0.35, grown("greenrice", 0.42, { sparse: true })),
  water(0.8, grown("greenrice", 0.75)),
  water(0.9, grown("greenrice")),
  drained(grown("rice", undefined, {}, [0.66, 1, 0.72])),
  drained(RIPE),
  drained(undefined, true),
  drained()
];
/** Bundles of paddies under late rice: an assumption. */
const LATE_SHARE = 0.35;

const nameHash = (id: string) => {
  let name = 0;
  for (let i = 0; i < id.length; i++) name = (Math.imul(name, 31) + id.charCodeAt(i)) | 0;
  return name;
};
/** Whether a bundle of paddies bears late rice, a month behind the other; the same in every month and every view. */
export const isLateRice = (bundle: string): boolean => cropHash(nameHash(bundle), 0, 62) < LATE_SHARE;

/** The paddies of a month, 1–12. */
export function paddyMonth(month: number, late: boolean): PaddyMonth {
  // Only the harvest is later: in the spring and summer all paddies look the same.
  return PADDY_YEAR[late && (month === 11 || month === 12) ? month - 2 : month - 1];
}

const YOUNG = "#87935a",
  LEAVES = "#6f8a45",
  STUBBLE = "#b88f70";
const rows = (share: number, colour = LEAVES): DryMonth => ({ rows: share, colour }),
  under = (crop: StandingCrop): DryMonth => ({ crop, rows: 0.9, colour: LEAVES });

/** Barley or wheat from the autumn to the early summer, and beans after it. */
const CORN_YEAR: readonly DryMonth[] = [
  rows(0.15, YOUNG),
  rows(0.15, YOUNG),
  rows(0.5, YOUNG),
  under(grown("greenrice", 0.6, { level: false }, [1, 1, 1.1])),
  under(grown("barley", 1.1, {}, [0.68, 0.8, 0.55])),
  under(grown("barley", 1.1)),
  rows(0.75),
  rows(0.95),
  rows(0.85),
  rows(0.2, STUBBLE),
  rows(0),
  rows(0.1, YOUNG)
];
/** Millet and the like through the summer, after bare soil. */
const MILLET_YEAR: readonly DryMonth[] = [
  rows(0.1, STUBBLE),
  rows(0.1, STUBBLE),
  rows(0),
  rows(0),
  rows(0.2),
  rows(0.6),
  under(grown("greenrice", 0.8, { level: false }, [1.15, 1, 1.1])),
  under(grown("greenrice", undefined, { level: false }, [1.15, 1, 1.1])),
  under(grown("rice", undefined, { level: false }, [0.8, 0.82, 0.9])),
  rows(0.25, STUBBLE),
  rows(0.2, STUBBLE),
  rows(0.1, STUBBLE)
];

/** The dry fields of a month, 1–12, by the course they have in the city's data. */
export const dryMonth = (month: number, course: "winter" | "spring"): DryMonth =>
  (course === "winter" ? CORN_YEAR : MILLET_YEAR)[month - 1];
