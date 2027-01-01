import type { BuildingAppearanceProfile } from "@/buildings/appearance/types";
import {
  type BurgageProfileId,
  type BurgageSetting,
  isJapaneseTown,
  type JapaneseTownFabric,
  type PlotFabric
} from "@/city-editor/types/contracts/burgage";
import { HISTORICAL_PERIODS, type HistoricalPeriod } from "@/types/historicalPeriod";
import { tenantShare } from "./tenements";

type Range = readonly [number, number];
type EuropeanBurgageId = Exclude<
  BurgageProfileId,
  "jp-strip" | "jp-castle" | "jp-temple" | "jp-enclosed" | "jp-capital"
>;

/**
 * Narrow-and-deep strip plots fronting a street (docs/plan/ce-burgage-plot-fabric.md §2.3). Values are the
 * plan's adopted values; where they leave the sources the plan says why.
 */
export interface StripPlotProfile {
  kind: "strip";
  id: Exclude<BurgageProfileId, "binaire">;
  /** Frontage of a divided plot; two of them make one original plot (R5). */
  frontageMeters: Range;
  /** Frontage of a plot never divided. */
  undividedFrontageMeters: Range;
  /** Share of original plots left undivided. */
  undividedShare: number;
  depthMeters: Record<BurgageSetting, Range>;
  /** A single row may back onto a back lane of this width. */
  backLaneMeters?: Range;
  /** Lanes through a long row to the back of its plots. */
  crossLane: { spacingMeters: Range; widthMeters: Range };
  sources: readonly string[];
}

/** Séraphin's parcellaire binaire: narrow blocks split by an axial venelle, no open land (plan §5.7). */
export interface BinairePlotProfile {
  kind: "binaire";
  id: "binaire";
  blockWidthMeters: Range;
  blockLengthMeters: Range;
  venelleMeters: number;
  crossLaneMeters: Range;
  head: { frontageMeters: Range; depthMeters: Range };
  house: { frontageMeters: Range; depthMeters: Range };
  sources: readonly string[];
}

export type BurgagePlotProfile = StripPlotProfile | BinairePlotProfile;

const CROSS_LANE = {
  spacingMeters: [60, 120],
  widthMeters: [1.5, 2.5]
} as const;

export const BURGAGE_PROFILES: {
  "english-burgage": StripPlotProfile;
  hofstatt: StripPlotProfile;
  binaire: BinairePlotProfile;
  "jp-strip": StripPlotProfile;
  "jp-castle": StripPlotProfile;
  "jp-temple": StripPlotProfile;
  "jp-enclosed": StripPlotProfile;
  "jp-capital": StripPlotProfile;
} = {
  "english-burgage": {
    kind: "strip",
    id: "english-burgage",
    frontageMeters: [5, 9],
    undividedFrontageMeters: [15, 18],
    undividedShare: 0.1,
    // The sources' 60-140 m (Stratford, Burford) would spread a town far too wide; intramural depths are a game
    // adjustment (plan §2.3, §6).
    depthMeters: { intramural: [30, 50], extramural: [50, 90] },
    backLaneMeters: [2, 3],
    crossLane: CROSS_LANE,
    sources: [
      "VCH Warwickshire vol. 3 (1945), p. 247: Stratford-upon-Avon 1196, 12 x 3.5 perches",
      "VCH Explore, Panel 2 (Burford): 1.5 perches x 22-28 perches; 3 perches x 14-19 perches; half-burgage c. 1250"
    ]
  },
  hofstatt: {
    kind: "strip",
    id: "hofstatt",
    frontageMeters: [7, 9],
    undividedFrontageMeters: [14, 18],
    undividedShare: 0.2,
    depthMeters: { intramural: [32, 40], extramural: [32, 40] },
    crossLane: CROSS_LANE,
    sources: [
      "Löbbecke, Schau-ins-Land 126, S. 8: 50 x 100 Fuß = 16.20 x 32.40 m",
      "ibid. S. 17: widths 14-18 m, depths 32-40 m; S. 18: a 17 m plot divided 1252-1255"
    ]
  },
  binaire: {
    kind: "binaire",
    id: "binaire",
    blockWidthMeters: [11.5, 17],
    blockLengthMeters: [50, 70],
    venelleMeters: 0.4,
    crossLaneMeters: [2, 3],
    head: { frontageMeters: [6, 7.5], depthMeters: [12, 20] },
    house: { frontageMeters: [4.5, 7.5], depthMeters: [6, 7.5] },
    sources: [
      "Séraphin, M.S.A.M.F. hors série 2008, p. 39: Figeac, blocks 11.5-12 x c. 50 m, venelle < 0.5 m, heads 6 x 12 m",
      "ibid. p. 44: Villefranche-de-Rouergue, blocks 14-17 m wide, lanes 2-3 m, heads 7.5 x 15-20 m, houses 4.5-7.5 x 7-7.5 m"
    ]
  },
  // docs/plan/ce-meshless-japanese-plot-patterns.md §3.2: a block 120 m across holds two rows of them.
  "jp-strip": {
    kind: "strip",
    id: "jp-strip",
    frontageMeters: [6, 9],
    undividedFrontageMeters: [12, 18],
    undividedShare: 0,
    depthMeters: { intramural: [55, 65], extramural: [55, 65] },
    crossLane: CROSS_LANE,
    sources: [
      "Aichi buried cultural property centre, Kenkyu kiyo 21 (2020), p. 47: Kamimisono at Komaki (1563), blocks c. 120 x 180 m, plots 55-65 m deep, frontages 6-7 m or 7-9 m"
    ]
  },
  // The blocks' own depth; `JP_CASTLE_TOWN_PROFILE` divides them.
  "jp-castle": {
    kind: "strip",
    id: "jp-castle",
    frontageMeters: [27, 30],
    undividedFrontageMeters: [27, 30],
    undividedShare: 0,
    depthMeters: { intramural: [55, 66], extramural: [55, 66] },
    crossLane: CROSS_LANE,
    sources: ["Ichijodani, 29th excavation report: compounds 27.5-30 m along the street, 500-550 tsubo"]
  },
  // Two rows in a block some 45 m across; the frontage is a hypothesis, between Ichijodani's and Komaki's.
  "jp-temple": {
    kind: "strip",
    id: "jp-temple",
    frontageMeters: [5, 8],
    undividedFrontageMeters: [10, 16],
    undividedShare: 0,
    depthMeters: { intramural: [21, 24], extramural: [21, 24] },
    crossLane: CROSS_LANE,
    sources: [
      "Tondabayashi (city and Agency for Cultural Affairs): c. 400 m east-west by 350 m, six streets north-south and seven wards"
    ]
  },
  // `planEnclosedTownCell` lays its rows on every side of the block.
  "jp-enclosed": {
    kind: "strip",
    id: "jp-enclosed",
    frontageMeters: [5, 11.5],
    undividedFrontageMeters: [10, 20],
    undividedShare: 0,
    depthMeters: { intramural: [20, 29], extramural: [20, 29] },
    crossLane: CROSS_LANE,
    sources: [
      "Kyoto City Archaeological Research Institute, Kenkyu kiyo 8 (Uemura): Hachijo-in-cho, frontages 5.0-11.5 m, depths 20-25 m and about 29 m, late Kamakura to early Muromachi"
    ]
  },
  // Its town houses' plots are `jp-enclosed`'s; `JP_CAPITAL_TOWN_PROFILE` divides the rest. The depth is half a block's.
  "jp-capital": {
    kind: "strip",
    id: "jp-capital",
    frontageMeters: [5, 11.5],
    undividedFrontageMeters: [10, 20],
    undividedShare: 0,
    depthMeters: { intramural: [57, 63], extramural: [57, 63] },
    crossLane: CROSS_LANE,
    sources: [
      "Kyoto City Archaeological Research Institute, leaflets 17 and 319: blocks of 40 jo, streets of 4 jo (about 12 m), each block of 32 henushi"
    ]
  }
};

/**
 * The blocks of a capital such as Kyoto (docs/plan/ce-meshless-japanese-capital-town.md §3): mansions of a whole block,
 * half, a quarter or an eighth of one, as the ranks of its first plan were granted, beside rows of town houses. The shares
 * are hypotheses.
 */
export const JP_CAPITAL_TOWN_PROFILE = {
  /** Of the town's land: nearest its centre, and farthest from it. */
  mansionShare: { near: 0.8, far: 0.45, even: 0.6 },
  /** Of the blocks that would be mansions on both sides, those of one alone. */
  wholeBlockShare: 0.25,
  /** How many mansions half a block holds, each for draws below the bound: 20, 45 and 35 % of them. */
  division: [
    [1, 0.2],
    [2, 0.65],
    [4, 1]
  ],
  /** A block less deep than this is not split into two rows. */
  leastSplitMeters: 80,
  /** No mansion is narrower. */
  leastFrontageMeters: 24,
  /** A plot this wide on the street is a mansion's: a town house's is 11.5 m at most, and little more when stretched. */
  mansionFrontageMeters: 18
} as const;

/**
 * The plots of a castle town (docs/plan/ce-meshless-japanese-plot-patterns.md §3.2), after Ichijodani: compounds of
 * 27.5-30 m on the street and 500-550 tsubo, so 55-66 m deep, some smaller (one is about 17 m square); town plots of
 * about 20 tsubo with one house of 2 x 3 bays; alleys of about 2.7 m. The town plots' frontage and the share of the
 * land the compounds take are hypotheses.
 */
export const JP_CASTLE_TOWN_PROFILE = {
  compoundMeters: [27, 30],
  compoundDepth: [55, 66],
  townPlotMeters: [4.4, 6],
  townPlotDepth: [11, 17],
  townHouseDepth: [6, 8.5],
  alleyMeters: 2.7,
  /** A row shallower than this is not split off. */
  leastRowMeters: 28,
  /** A lesser compound, about as wide as deep (Ichijodani: 100 shaku, some 30 m, a side), and the lane four share; the
   * lane and the share of the compounds' ground that goes to them are hypotheses. A temple or the guardian shrine needs
   * the ground of a deep one. */
  squareMeters: [27, 31],
  leastSquareMeters: 22,
  courtLaneMeters: 4,
  courtShare: 0.35,
  /**
   * Of the plots' land, the lord's men's. The castle towns measured on maps of the 1640s and after gave them 45–87 % of
   * their own and the townspeople's land, some 70 % on average. None was measured before 1600; Kuroiwa in Tosa, about 1590, had
   * 30 of the lord's men beside some 40 plots of its market (docs/plan/ce-meshless-japanese-town-composition.md).
   */
  warriorShare: { medieval: 0.55, earlyModern: 0.65 },
  /** Of a block's land before 1600, against the town's share: most nearest the castle, least farthest from it. */
  compoundShare: { near: 1.45, far: 0.55, even: 1 },
  /** From 1600 the lord's men live apart, round the castle: their share of a block there, and beyond, where
   * the temples of the town's edge take such plots. */
  quarterShare: { within: 0.97, beyond: 0.2 }
} as const;

/** Whether a town's lord's men live in quarters of their own, as from about 1600 on. */
export const hasWarriorQuarter = (period: HistoricalPeriod | undefined): boolean =>
  !!period && HISTORICAL_PERIODS.indexOf(period) >= HISTORICAL_PERIODS.indexOf("maritimeEra");

/**
 * The strips of a post town (docs/plan/ce-meshless-japanese-plot-patterns.md §5.5): one row on either side of its road.
 * Daigahara on the Koshu road averaged some 4 ken (7.3 m) of frontage in 1601 and Zenkojimachi 5.5 ken (10 m), their
 * strips more than 30 ken (55 m) deep.
 */
export const jpRoadTownProfile = (): VillageToftProfile => ({
  ...JP_HOMESTEAD_PROFILE,
  id: "jp-road-strip",
  frontageMeters: [5.5, 11],
  backSkewMeters: 0,
  laneSpacingMeters: undefined,
  minFrontageMeters: 5.5,
  tier2FrontageMeters: [5.5, 11],
  depthMeters: { tier1: [48, 62], tier2: [48, 62] },
  rowDepthStep: 0.1,
  streetMeters: [6, 7],
  crossLane: CROSS_LANE,
  sources: [
    "Ito Hirohisa, Bulletin of the National Museum of Japanese History 127 (2006): Daigahara and Zenkojimachi in the 1601 surveys"
  ]
});

/** The 18 ft perch of the planned villages of northern England (Sheppard 1974). */
export const VILLAGE_PERCH_METERS = 5.4864;

/**
 * Tofts of a roadside village (docs/plan/ce-meshless-roadside-burgage-village.md §2.4): wider than town burgages,
 * laid out in perches, split nearest the centre when the roads cannot take the village (§5.6).
 */
export interface VillageToftProfile {
  id: "village-toft" | "jp-homestead" | "jp-road-strip";
  /** Frontages of an undivided toft, in perches; a profile with `frontageMeters` has none. */
  toftPerches: readonly number[];
  /** Uneven frontages in both rows: a block is divided so that each stays within these bounds. */
  frontageMeters?: Range;
  /** A cluster rather than a row: lanes leave the road this far apart, and their plots are taken as the road's are. */
  laneSpacingMeters?: number;
  /** The back corners neighbouring plots share move sideways by up to this. */
  backSkewMeters?: number;
  /** No split leaves a plot narrower than this (`english-burgage` frontage). */
  minFrontageMeters: number;
  /** Tier-2 plots start at a split toft's frontage. */
  tier2FrontageMeters: Range;
  depthMeters: { tier1: Range; tier2: Range };
  /** Neighbouring rows on one side of an arm differ by at most this share in depth. */
  rowDepthStep: number;
  /** Between the plot fronts on either side of the road. */
  streetMeters: Range;
  backLaneMeters: Range;
  /** `reachMeters`: the most a cross lane runs from the front to its road; without it, any distance. */
  crossLane: { spacingMeters: Range; widthMeters: Range; reachMeters?: number };
  /** Reach of an arm laid first, and the most it reaches (§5.6). */
  armMeters: { first: number; max: number };
  /** A candidate costs `weight` × its road distance from the centre + `base` (§5.6, game adjustments). The bases put
   * every plot of the first reach before any split or second-row plot, and a toft is split only once the roads
   * reach about 230 m (V7: tofts left whole keep their longhouses). */
  cost: Record<"first" | "beyond" | "split" | "secondSplit" | "tier2", { weight: number; base: number }>;
  /** A road straying further than this from its eased line breaks the blocks along it. */
  easeToleranceMeters: number;
  sources: readonly string[];
}

export const VILLAGE_TOFT_PROFILE: VillageToftProfile = {
  id: "village-toft",
  toftPerches: [3, 3.5, 4],
  minFrontageMeters: 5,
  tier2FrontageMeters: [8.2, 11],
  depthMeters: { tier1: [50, 90], tier2: [30, 50] },
  rowDepthStep: 0.1,
  streetMeters: [8, 15],
  backLaneMeters: [3, 4],
  crossLane: CROSS_LANE,
  armMeters: { first: 175, max: 750 },
  cost: {
    first: { weight: 1, base: 0 },
    beyond: { weight: 1.5, base: 0 },
    split: { weight: 2, base: 350 },
    secondSplit: { weight: 3, base: 700 },
    tier2: { weight: 2.5, base: 175 }
  },
  easeToleranceMeters: 8,
  sources: [
    "Historic England list entries 1017691, 1019521, 1017068, 1019026: tofts c. 15-50 m wide, mostly c. 20 m; a 4 m track behind the tofts (Uckerby)",
    "Sheppard, Agricultural History Review 22 (1974): the 18 ft perch in regular Yorkshire village plans",
    "Historic England list entry 1019026 (Wolfhampcote): main street 8-15 m",
    "Passini, Espacios urbanos a lo largo del Camino de Santiago: an initial burgo of 200-350 m along the road"
  ]
};

/**
 * Ditched homesteads of a Japanese village of the fifteenth and sixteenth centuries
 * (docs/plan/ce-meshless-japanese-plot-patterns.md §3.2). The widths are ditch spacings read off published plans; depths,
 * lanes and the number of homesteads between them are hypotheses.
 */
export const JP_HOMESTEAD_PROFILE: VillageToftProfile = {
  ...VILLAGE_TOFT_PROFILE,
  id: "jp-homestead",
  toftPerches: [],
  frontageMeters: [20, 45],
  backSkewMeters: 2.5,
  // Two rows of homesteads on either side of each lane.
  laneSpacingMeters: 190,
  minFrontageMeters: 20,
  tier2FrontageMeters: [20, 45],
  depthMeters: { tier1: [25, 45], tier2: [25, 45] },
  rowDepthStep: 0.4,
  streetMeters: [6, 7],
  backLaneMeters: [2, 3],
  crossLane: { spacingMeters: [65, 160], widthMeters: [2, 3], reachMeters: 25 },
  sources: [
    "Aichi buried cultural property centre, Kenkyu kiyo 21 (2020), pp. 42-51: Nakamiya, Uchikatamae, Minami-toyama, ditches c. 12-55 m apart; Umahiki-yokote, frontages 12-33 m",
    "Gojo site, Mikawa: 32 ditched homesteads along both sides of its roads, late fifteenth to early sixteenth century"
  ]
};

/**
 * Homesteads within the ring of a moated village (docs/plan/ce-meshless-japanese-plot-patterns.md §3.2). The surviving
 * villages give the size and shape of the ring; the plots within it and the moat's width are hypotheses, the width
 * between the moats of 3 m at Wakatsuki and 6.5 m at Shimogyo.
 */
export const JP_MOATED_PROFILE = {
  frontageMeters: [15, 30],
  meanFrontageMeters: 21,
  depthMeters: [20, 33],
  moatMeters: [3.5, 6]
} as const;

/**
 * Land a dwelling takes on these plots against the compact lots the meshless site size was fitted on (plan §6).
 * Measured 2026-11-18 on the walled synthetic inputs of 1,000–5,000 people (docs/plan/ce-burgage-plot-fabric.md §8.2),
 * and lowered in B5 (§8.5) once rear houses fill the yards before the town grows.
 */
export const BURGAGE_LAND_FACTOR: Record<BurgageProfileId, number> = {
  "english-burgage": 2,
  hofstatt: 2.5,
  binaire: 1,
  "jp-strip": 3,
  "jp-castle": 1,
  "jp-temple": 1.3,
  "jp-enclosed": 2.6,
  "jp-capital": 4.2
};

/** Land a facility's site takes on these plots: the whole plots under it, yards with them, and the plots beside it
 * that the half-a-row rule keeps for houses (plan §5.5). Measured in B5 (plan §8.5): lower values left facilities
 * without rows to take. */
export const BURGAGE_FACILITY_LAND_FACTOR: Record<BurgageProfileId, number> = {
  "english-burgage": 4.5,
  hofstatt: 4.5,
  binaire: 1,
  "jp-strip": 4.5,
  "jp-castle": 1.6,
  "jp-temple": 2,
  "jp-enclosed": 3,
  "jp-capital": 4.2
};

/** The same for dense burgage (plan §8.7): yards built over inside the wall, so a dwelling takes about as much land as
 * on compact lots. Measured on the walled synthetic inputs (plan §8.7). */
export const DENSE_BURGAGE_LAND_FACTOR: Record<EuropeanBurgageId, number> = {
  "english-burgage": 1.2,
  hofstatt: 1.2,
  binaire: 1
};
export const DENSE_BURGAGE_FACILITY_LAND_FACTOR: Record<EuropeanBurgageId, number> = {
  "english-burgage": 2,
  hofstatt: 2,
  binaire: 1
};

/** The plot type of each Japanese town. */
export const JAPANESE_TOWN_PROFILE: Readonly<Record<JapaneseTownFabric, BurgageProfileId>> = {
  "jp-strip-town": "jp-strip",
  "jp-castle-town": "jp-castle",
  "jp-temple-town": "jp-temple",
  "jp-enclosed-town": "jp-enclosed",
  "jp-capital-town": "jp-capital"
};

/** The land factor of generation settings for houses or facilities: 1 for compact lots. */
export function burgageLandFactor(
  settings: { plotFabric?: string; buildingAppearanceProfile?: unknown; historicalPeriod?: HistoricalPeriod },
  use: "housing" | "facility" = "housing"
): number {
  const japanese = JAPANESE_TOWN_PROFILE[settings.plotFabric as JapaneseTownFabric];
  if (japanese) {
    if (use === "facility") return BURGAGE_FACILITY_LAND_FACTOR[japanese];
    const factor = BURGAGE_LAND_FACTOR[japanese];
    if (japanese === "jp-castle") return factor * (hasWarriorQuarter(settings.historicalPeriod) ? 1.5 : 1.25);
    // Tenants live behind the houses of the street, on no land of their own; a capital's mansions keep theirs.
    const spared = (japanese === "jp-capital" ? 0.3 : 0.9) * tenantShare(settings.historicalPeriod);
    return factor * (1 - spared);
  }
  if (settings.plotFabric !== "burgage" && settings.plotFabric !== "burgage-dense") return 1;
  const profile = burgageProfileFor(settings.buildingAppearanceProfile as BuildingAppearanceProfile);
  const dense = settings.plotFabric === "burgage-dense";
  return (
    use === "facility"
      ? dense
        ? DENSE_BURGAGE_FACILITY_LAND_FACTOR
        : BURGAGE_FACILITY_LAND_FACTOR
      : dense
        ? DENSE_BURGAGE_LAND_FACTOR
        : BURGAGE_LAND_FACTOR
  )[profile];
}

/** The plot type of a housing culture (plan §5.1). */
export function burgageProfileFor(appearance: BuildingAppearanceProfile | undefined): EuropeanBurgageId {
  if (appearance === "northern-urban") return "hofstatt";
  if (appearance === "mediterranean") return "binaire";
  return "english-burgage";
}

/** Town blocks laid out in burgage or other strip plots, houses at their fronts and yards behind. */
export const isBurgageFabric = (
  fabric: PlotFabric | undefined
): fabric is "burgage" | "burgage-dense" | JapaneseTownFabric =>
  fabric === "burgage" || fabric === "burgage-dense" || isJapaneseTown(fabric);
