import { isVillageFabric, plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { ResolvedSettlementGroup, SettlementGroup } from "@/city-editor/types/generationSettings";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { chosenSettlementGroup, vectorFortChoice } from "./castleChoice";

/** FMG's burg groups CE generates: the nine defaults in the order `getDefaultGroups` defines them, and the mining
 * town (docs/plan/ce-meshless-mining-town.md). */
export const RESOLVED_SETTLEMENT_GROUPS: readonly ResolvedSettlementGroup[] = [
  "capital",
  "city",
  "fort",
  "monastery",
  "caravanserai",
  "trading_post",
  "mining_town",
  "village",
  "hamlet",
  "town"
];
/** Every settlement group a setting may hold, `auto` first. */
export const SETTLEMENT_GROUPS: readonly SettlementGroup[] = ["auto", ...RESOLVED_SETTLEMENT_GROUPS];

/** The groups the compound engine generates once moved to it (docs/plan/ce-meshless-burg-group-generation.md §4.0). */
export const COMPOUND_SETTLEMENT_GROUPS: ReadonlySet<ResolvedSettlementGroup> = new Set([
  "fort",
  "monastery",
  "caravanserai",
  "trading_post"
]);

/** The groups without a town wall (docs/plan/ce-meshless-burg-group-generation.md §4.3 (2)): a compound has an
 * enclosure of its own, a hamlet none. A village on roadside tofts is unwalled too (`settlementWallLess`). */
export const WALL_LESS_SETTLEMENT_GROUPS: ReadonlySet<ResolvedSettlementGroup> = new Set([
  ...COMPOUND_SETTLEMENT_GROUPS,
  "hamlet"
]);
/** Whether a group has no town wall of its own. */
export const isWallLess = (group: ResolvedSettlementGroup | undefined): boolean =>
  group !== undefined && WALL_LESS_SETTLEMENT_GROUPS.has(group);

/** Whether an FMG burg is of a Japanese culture: its tradition, never the culture's name or its place on the map. */
export const isJapaneseBurg = (descriptor: BurgSiteDescriptor | undefined): boolean =>
  descriptor?.civilization?.tradition === "japanese";

/**
 * Whether a settlement is Japanese: by its plot pattern, or an FMG burg of a Japanese culture whatever its plots. It
 * never has a town wall: none stood round the towns of the fifteenth to seventeenth centuries. What ringed some was a
 * bank and moat (sogamae), which is not a wall and is to come (docs/plan/ce-meshless-japanese-plot-patterns.md §13).
 */
export const isJapaneseSettlement = (settings: Pick<GenerationSettings, "plotFabric" | "descriptor">): boolean =>
  plotRegionOf(settings.plotFabric) === "japan" || isJapaneseBurg(settings.descriptor);

/**
 * Whether the settings build no town wall, whatever their wall settings (plan §4.3 (2)): a roadside village, a fort
 * (an FMG burg of the fort group too), every compound, `auto` or chosen, and a hamlet chosen in the panels.
 */
export function vectorSettlementWallLess(
  settings: Pick<GenerationSettings, "settlementGroup" | "mode" | "config" | "descriptor" | "population" | "plotFabric">
): boolean {
  const chosen = chosenSettlementGroup(settings);
  return (
    isRoadsideVillagePlan(settings) ||
    isJapaneseSettlement(settings) ||
    isWallLess(chosen) ||
    // A group the compound engine generates has an enclosure of its own, never a town wall, `auto` too.
    usesCompoundEngine(resolveVectorSettlementGroup(settings))
  );
}

export const isResolvedSettlementGroup = (value: unknown): value is ResolvedSettlementGroup =>
  typeof value === "string" && (RESOLVED_SETTLEMENT_GROUPS as readonly string[]).includes(value);
export const isSettlementGroup = (value: unknown): value is SettlementGroup =>
  value === "auto" || isResolvedSettlementGroup(value);

/** Whether the compound engine generates this group (plan §4.0): the fort, monastery, caravanserai and trading post,
 * all four moved to it since phase G4 (the transition set `COMPOUND_ENABLED_GROUPS` of G0–G3 is gone). */
export const usesCompoundEngine = (group: ResolvedSettlementGroup | undefined): boolean =>
  group !== undefined && COMPOUND_SETTLEMENT_GROUPS.has(group);
/** Whether a skeleton is laid for the compound engine: without the town's inns, guilds, religious houses, shanty,
 * roadside ribbons and fair, which a compound never has (plan §4.0 (4)). */
export const isCompoundSkeleton = (settings: Pick<VectorGenerationSettings, "settlementGroup" | "settlement">) =>
  usesCompoundEngine(vectorSettlementGroupOf(settings));

/** The settlement group a generation's settings were resolved to; a document from before the groups that holds
 * `settlement: "fort"` alone is a fort (plan §4.1, D5). */
export function vectorSettlementGroupOf(
  settings: Pick<VectorGenerationSettings, "settlementGroup" | "settlement"> | undefined
): ResolvedSettlementGroup | undefined {
  return settings?.settlementGroup ?? (settings?.settlement === "fort" ? "fort" : undefined);
}

/** Whether the city is laid out as a roadside village of tofts (docs/plan/ce-meshless-roadside-burgage-village.md):
 * the one test of the village plan for the site's input, so the settlement groups can take it over (plan §6.1 G0). */
export const isRoadsideVillagePlan = (settings: Pick<GenerationSettings, "plotFabric">): boolean =>
  isVillageFabric(settings.plotFabric);

const hasAnyBiomeTag = (descriptor: BurgSiteDescriptor, tags: readonly string[]) =>
  !!descriptor.biome?.tags?.some(tag => tags.includes(tag));

/**
 * The group of an FMG burg (plan §4.2 A): its own group when CE generates it, else the burg's flags, its
 * people (CE's real people, not FMG's thousands) and its biome. The caps of the fort, monastery, caravanserai and
 * trading post are a little above FMG's defaults, for worlds of another population rate and for custom groups.
 */
export function fmgSettlementGroup(descriptor: BurgSiteDescriptor): ResolvedSettlementGroup {
  const burg = descriptor.burg;
  if (isResolvedSettlementGroup(burg.group)) return burg.group;
  const pop = burg.population;
  if (burg.capital) return "capital";
  if (burg.citadel && !burg.walls && !burg.plaza && !burg.port && pop <= 1500) return "fort";
  if (burg.temple && !burg.walls && !burg.plaza && !burg.port && pop <= 1000) return "monastery";
  if (!burg.port && burg.plaza && pop <= 1000 && hasAnyBiomeTag(descriptor, ["desert", "nomadic", "scrub"]))
    return "caravanserai";
  if (burg.plaza && pop <= 1000 && hasAnyBiomeTag(descriptor, ["forest", "wetland", "cold", "mountain"]))
    return "trading_post";
  if (pop >= 5000) return "city";
  if (pop <= 100 && !burg.plaza) return "hamlet";
  if (pop <= 2000 && !burg.walls) return "village";
  return "town";
}

/** Whether the settings generate a fort (plan §5.2.1 (c)): the group resolves to it, chosen or not. */
export const isFortSettlement = (
  settings: Pick<GenerationSettings, "settlementGroup" | "mode" | "descriptor" | "config" | "population" | "plotFabric">
) => resolveVectorSettlementGroup(settings) === "fort";

/** The largest hamlet (FMG's `hamlet` holds at most 100 people). */
export const HAMLET_MAX_POPULATION = 100;
/** The largest unwalled village and the smallest city (FMG's `village` max 2,000, `city` min 5,000). */
const VILLAGE_MAX = 2000,
  CITY_MIN = 5000;

/**
 * The settlement group CE meshless generates (docs/plan/ce-meshless-burg-group-generation.md §4.2): an explicit choice
 * wins; `auto` (or none) takes an FMG burg's group, or a standalone town's by its settings — a fort as before
 * (`mode: "fort"`, or `vectorFortChoice`), a roadside village or hamlet by its plot pattern, an unwalled small place,
 * a city from 5,000 people, else a town.
 */
export function resolveVectorSettlementGroup(
  settings: Pick<GenerationSettings, "settlementGroup" | "mode" | "descriptor" | "config" | "population" | "plotFabric">
): ResolvedSettlementGroup {
  if (settings.settlementGroup && settings.settlementGroup !== "auto") return settings.settlementGroup;
  if (settings.descriptor) return fmgSettlementGroup(settings.descriptor);
  const pop = settings.population?.targetPopulation,
    { walls, citadel } = settings.config.features;
  if (settings.mode === "fort" || vectorFortChoice(settings)) return "fort";
  if (isRoadsideVillagePlan(settings)) return pop !== undefined && pop <= HAMLET_MAX_POPULATION ? "hamlet" : "village";
  if (!walls && pop !== undefined && pop <= HAMLET_MAX_POPULATION) return "hamlet";
  if (!walls && !citadel && pop !== undefined && pop <= VILLAGE_MAX) return "village";
  if (pop !== undefined && pop >= CITY_MIN) return "city";
  return "town";
}
