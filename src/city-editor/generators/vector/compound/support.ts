import type { ResolvedSettlementGroup } from "@/city-editor/types/generationSettings";
import { URBAN_DWELLING_SIZE } from "@/utils/urbanDwellings";

/**
 * The support huts of each compound group (docs/plan/ce-meshless-burg-group-generation.md §5.2): one dwelling each,
 * `share` of the people at most, never more than `max` huts. The rest of the people live in the core structures.
 */
export const COMPOUND_SUPPORT_HUTS: Readonly<
  Record<"fort" | "monastery" | "caravanserai" | "trading_post", { max: number; share: number }>
> = {
  fort: { max: 4, share: 0.08 },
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
