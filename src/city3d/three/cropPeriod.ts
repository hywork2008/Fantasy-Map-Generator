import { HISTORICAL_PERIODS, type HistoricalPeriod, isHistoricalPeriod } from "@/types/historicalPeriod";

/** What is sown on the winter field and on the strips of the spring field. */
export const SPRING_CROPS = ["barley", "oats", "beans"] as const;
export type SpringCrop = (typeof SPRING_CROPS)[number];
/** Rice in the ear, and rice in the blade from the seedling on. */
export type RiceKind = "rice" | "greenrice";
export type CropKind = "wheat" | SpringCrop | RiceKind;
/** Grass over a flat surface of the scene: the headlands between the bundles of strips, the meadow, and worn ground. */
export type TurfKind = "headland" | "meadow" | "trodden";
/** Everything the layers draw: the crops, the ploughed fallow and the grass. */
export type FieldKind = CropKind | "fallow" | TurfKind;

/** Flowers among the corn, in the order of their plants in the manifest. */
export const WEED_KINDS = ["poppy", "cornflower", "corncockle"] as const;
/** What grows on open ground: its plants in the manifest's `ground`. */
export const GROUND_PLANT_KINDS = ["grass", "mayweed", "dock", "thistle"] as const;
export type WeedKind = (typeof WEED_KINDS)[number] | (typeof GROUND_PLANT_KINDS)[number];

/** How a crop of a time grew; without a height, bare soil. */
export interface CropHabit {
  /** Mean height of the tops of the ears above the soil, metres. */
  height: number;
  /** Tall, weak straw goes down in patches before the harvest. */
  lodges: boolean;
  /** How narrow a clump gets beside an open edge, 0..1: so narrow that none of its cards leans out through the crop's side. */
  slimness?: number;
  /** It stands on level ground, not on a ploughed ridge. */
  level?: boolean;
  /** Single young plants, between which one sees the ground: no surface closes over them. */
  sparse?: boolean;
  /** Flowers among the corn, as shares of the most there ever were. */
  weeds: Readonly<Partial<Record<WeedKind, number>>>;
}

const UNWEEDED = { poppy: 1, cornflower: 1, corncockle: 1 };
const LANDRACE: CropHabit = { height: 1.6, lodges: true, weeds: UNWEEDED };

/**
 * Wheat by historical period; the sources are in docs/plan/ce-meshless-crop-fields.md §2. Landraces commonly reached
 * 1.6 m, still so about 1800, though the tallest and weakest lines were being weeded out from the middle of the 18th
 * century. The seedsmen's Squareheads Master of the 1860s stood at about 1.3 m and Yeoman of 1916 at about 1.1 m. Dwarfing
 * genes brought 0.8-0.85 m from the 1970s. Assumptions: antiquity as the middle ages, and the values between two sources.
 *
 * Sources give the course of the weeds, not amounts, which are chosen by eye: better cleaned seed, from the end of the
 * 19th century, told on the corncockle first, whose seed is sown with the corn; weedkillers left hardly any flowers.
 */
export const WHEAT_BY_PERIOD: Readonly<Record<HistoricalPeriod, CropHabit>> = {
  classicalAntiquity: LANDRACE,
  lateAntiquity: LANDRACE,
  earlyMedieval: LANDRACE,
  highMedieval: LANDRACE,
  lateMedieval: LANDRACE,
  ageOfExploration: LANDRACE,
  maritimeEra: LANDRACE,
  preIndustrialEra: { height: 1.5, lodges: true, weeds: UNWEEDED },
  steamEra: { height: 1.3, lodges: true, weeds: UNWEEDED },
  industrialChemistryEra: { height: 1.2, lodges: false, weeds: UNWEEDED },
  petroleumEra: { height: 1.1, lodges: false, weeds: { poppy: 0.9, cornflower: 0.7, corncockle: 0.25 } },
  rocketryEra: { height: 0.9, lodges: false, weeds: { poppy: 0.03, cornflower: 0.01, corncockle: 0 } }
};

/** The landraces' when the period is unknown. */
export const wheatHabit = (period: string | undefined): CropHabit =>
  isHistoricalPeriod(period) ? WHEAT_BY_PERIOD[period] : LANDRACE;

const crop = (height: number, lodges: boolean): CropHabit => ({ height, lodges, slimness: 0.12, weeds: {} });
const BARLEY = crop(1.3, true),
  OATS = crop(1.25, true),
  BEANS = crop(1.2, false),
  /** The blades alone reach 1.05 m; the landraces' ears hang at about 1.15 m. Both are assumptions. */
  RICE = { ...crop(1.15, false), level: true },
  GREEN_RICE = { ...crop(1.05, false), level: true };
const lasting = (habit: CropHabit, later: Partial<Record<HistoricalPeriod, CropHabit>> = {}) =>
  Object.fromEntries(HISTORICAL_PERIODS.map(period => [period, later[period] ?? habit])) as unknown as Readonly<
    Record<HistoricalPeriod, CropHabit>
  >;

/**
 * Spring crops by historical period (docs/plan/ce-meshless-crop-fields.md §2). Chevallier, a barley landrace grown from
 * 1820, stood at 1.2-1.45 m in trials beside 0.7-0.9 m of a variety of 2004; about a thousand European oat landraces at
 * 1.24 m on average; field beans grow 0.5-1.8 m tall. No source tells the heights before 1820 or their course after it:
 * the landraces' height up to 1880 and the steps down to the dwarfed crops of the 20th century are assumptions.
 */
export const CROP_BY_PERIOD: Readonly<Record<CropKind, Readonly<Record<HistoricalPeriod, CropHabit>>>> = {
  wheat: WHEAT_BY_PERIOD,
  barley: lasting(BARLEY, {
    industrialChemistryEra: crop(1.15, false),
    petroleumEra: crop(1.05, false),
    rocketryEra: crop(0.8, false)
  }),
  oats: lasting(OATS, { petroleumEra: crop(1.15, false), rocketryEra: crop(1, false) }),
  beans: lasting(BEANS),
  rice: lasting(RICE),
  greenrice: lasting(GREEN_RICE)
};

/** A crop of the given period, the landraces when it is unknown. */
export const cropHabit = (kind: CropKind, period: string | undefined): CropHabit =>
  CROP_BY_PERIOD[kind][isHistoricalPeriod(period) ? period : "highMedieval"];

/** The fallow: ploughed in spring and again about midsummer, and grazed; weeds come up again between. */
export const FALLOW_HABIT: CropHabit = {
  height: 0,
  lodges: false,
  weeds: { grass: 1.7, mayweed: 0.35, dock: 0.12, thistle: 0.2 }
};
/** Headlands and field tracks: rough grass, trodden by teams and grazed. */
export const HEADLAND_HABIT: CropHabit = {
  height: 0,
  lodges: false,
  weeds: { grass: 5, mayweed: 0.25, dock: 0.05, thistle: 0.07 }
};
/** Meadow and the open ground before the walls: grass kept short by scythe and beasts, with coarse weeds in patches. */
export const MEADOW_HABIT: CropHabit = {
  height: 0,
  lodges: false,
  weeds: { grass: 6, mayweed: 0.12, dock: 0.16, thistle: 0.12 }
};
/** Ground trodden bare at the walls' feet and before the gates. */
export const TRODDEN_HABIT: CropHabit = { height: 0, lodges: false, weeds: { grass: 0.8, dock: 0.04, thistle: 0.03 } };
