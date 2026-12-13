import type { ResolvedSettlementGroup } from "@/city-editor/types/generationSettings";
import { URBAN_DWELLING_SIZE } from "@/utils/urbanDwellings";

/**
 * The support huts of each compound group (docs/plan/ce-meshless-burg-group-generation.md §5.2): one dwelling each,
 * `share` of the people at most, never more than `max` huts. The rest of the people live in the core structures.
 */
export const COMPOUND_SUPPORT_HUTS: Readonly<
  Record<"fort" | "monastery" | "caravanserai" | "trading_post", { max: number; share: number }>
> = {
  // Default 0 support huts outside forts so military garrison stays inside the enclosure (design doc 1 §6.1, §8 (1)).
  fort: { max: 0, share: 0 },
  monastery: { max: 8, share: 0.08 },
  caravanserai: { max: 4, share: 0.06 },
  trading_post: { max: 6, share: 0.08 }
};

export type VectorCompoundGroup = keyof typeof COMPOUND_SUPPORT_HUTS;
export const isVectorCompoundGroup = (group: ResolvedSettlementGroup | undefined): group is VectorCompoundGroup =>
  group !== undefined && Object.hasOwn(COMPOUND_SUPPORT_HUTS, group);

/** The support huts of a compound of `population` people: monotone in the people (plan §5.2.1 (b), R2-4). */
export function compoundSupportDwellings(group: VectorCompoundGroup, population: number): number {
  const { max, share } = COMPOUND_SUPPORT_HUTS[group];
  return Math.min(max, Math.floor((Math.max(0, population) * share) / URBAN_DWELLING_SIZE));
}
/** The people the support huts are built for (`P_support`). */
export const compoundSupportPopulation = (population: number, dwellings: number) =>
  Math.min(population, Math.round(dwellings * URBAN_DWELLING_SIZE));
/** The people a compound's core structures are to house (`P_core_target`). */
export const compoundCoreTarget = (group: VectorCompoundGroup, population: number) =>
  Math.max(0, population - compoundSupportPopulation(population, compoundSupportDwellings(group, population)));

/** The monks a monastery's own ranges are expected to sleep, and the people one outer-court building houses on
 * average (docs/plan/ce-meshless-burg-group-generation.md §5.2.2 (b): 60–80 monks; dormitory 30, hospice 40,
 * infirmary 25). */
const EXPECTED_MONASTERY_INNER = 70;
const EXPECTED_CURIA_CAPACITY = 95 / 3;
/** Ground a monastery's precinct takes with a little of its outer court (`fitMonastery` 62 × 47.5 m with its margin),
 * and a further outer-court building with its share of the court round it. */
const MONASTERY_PRECINCT_M2 = 6500;
const CURIA_BUILDING_M2 = 1100;
/** The land a monastery of `population` people takes, to size its site before its precinct is laid out. */
export function monasteryLandM2(population: number): number {
  const core = compoundCoreTarget("monastery", population),
    curia = Math.ceil(Math.max(0, core - EXPECTED_MONASTERY_INNER) / EXPECTED_CURIA_CAPACITY);
  return MONASTERY_PRECINCT_M2 + curia * CURIA_BUILDING_M2;
}

/** A han's ground with its forecourt and the road before it, by the people it houses (plan §5.2.3 (b) 2: 35 × 35 m
 * for 80, 55 × 50 m for 200, 75 × 65 m for 380), and a caravan corral's (30 × 20 m with its tethers) for 40 more. */
const HAN_LAND: readonly [number, number][] = [
  [80, 35 * 35 * 2],
  [200, 55 * 50 * 2],
  [380, 75 * 65 * 2]
];
const CORRAL_LAND_M2 = 1100;
const hanLand = (people: number) => (HAN_LAND.find(([capacity]) => capacity >= people) ?? HAN_LAND[2])[1];
/** The land a caravanserai of `population` people takes: its han, a second for more than one holds, and corrals. */
export function caravanseraiLandM2(population: number): number {
  const core = compoundCoreTarget("caravanserai", population),
    rest = Math.max(0, core - 380),
    second = rest > 40 ? Math.min(rest, 380) : 0;
  return hanLand(core) + (second ? hanLand(second) : 0) + Math.ceil(Math.max(0, rest - second) / 40) * CORRAL_LAND_M2;
}

/** The land a trading post of `population` people takes (plan §5.2.4): its palisaded court, 35–70 m a side with its
 * clear ground round it, and the seasonal camp of those its factor's house and bunkhouses (20 + 24 each, at most
 * six) do not hold, about 30 m² a person with its paths. */
export function tradingPostLandM2(population: number): number {
  const core = compoundCoreTarget("trading_post", population),
    bunkhouses = Math.max(1, Math.min(6, Math.ceil((core - 20) / 24))),
    side = Math.min(70, 35 + 6 * bunkhouses);
  return (side + 16) ** 2 + Math.max(0, core - 20 - 24 * bunkhouses) * 30;
}
