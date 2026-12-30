import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { VILLAGE_MAX_POPULATION } from "./villagePlan";

/** FMG burg groups opened as towns: compact plots on medium blocks. */
const TOWN_GROUPS = new Set(["capital", "city", "town", "mining_town"]);
/** FMG burg groups of villages: the roadside village, or burgage plots with yards inside a wall above 1,000 people. */
const VILLAGE_GROUPS = new Set(["village", "hamlet"]);
const WALLED_VILLAGE_POPULATION = 1000;
/** FMG burg groups the compound engine generates (docs/plan/ce-meshless-burg-group-generation.md §4.0). */
const COMPOUND_GROUPS = new Set(["fort", "monastery", "caravanserai", "trading_post"]);

/**
 * The settings an FMG city opens the meshless editor with (P9k-1, the user's decision 2026-11-30): the plot pattern
 * by its burg group and wall, and a round town wall.
 * - Capital, city, town, mining town: compact plots on medium blocks (block edge multiplier 1.5).
 * - Village, hamlet: the roadside village; a walled one above 1,000 people takes burgage plots with yards, or dense
 *   burgage plots with `walledVillagePlots: "burgage-dense"` (the user's decision 2026-12-05).
 * - Fort: the compound engine's castle, camp and huts (docs/plan/ce-meshless-burg-group-generation.md G2), which lay
 *   no street blocks: its plot pattern is only what the panels show. A fort grown into a town is an FMG village.
 * - Monastery, caravanserai, trading post: the compound engine's religious house, hans or palisaded court (burg-group
 *   plan G3, G4), likewise.
 * A roadside village too large for its plan, and any other group, opens as a town.
 */
export function vectorHandoffSettings(
  descriptor: BurgSiteDescriptor,
  /** The settings the city is opened with. */
  settings: Pick<GenerationSettings, "walledVillagePlots"> = {}
): Pick<GenerationSettings, "plotFabric" | "wallShape"> {
  const { group, walls, population } = descriptor.burg,
    // Its block edge multiplier is the pattern's own 1.5 (`COMPACT_BLOCK_SCALE`), the generation panel's default.
    town = { plotFabric: "compact-medium" as PlotFabric },
    village = population > VILLAGE_MAX_POPULATION ? town : { plotFabric: "burgage-village" as PlotFabric };
  const plots =
    TOWN_GROUPS.has(group) || COMPOUND_GROUPS.has(group)
      ? town
      : VILLAGE_GROUPS.has(group)
        ? walls && population > WALLED_VILLAGE_POPULATION
          ? { plotFabric: (settings.walledVillagePlots ?? "burgage") as PlotFabric }
          : village
        : town;
  return { ...plots, wallShape: "round" };
}

const MEDIEVAL_PERIODS: ReadonlySet<string> = new Set(["earlyMedieval", "highMedieval", "lateMedieval"]);
/**
 * The plot pattern a standalone city takes when City is chosen and no pattern was picked: a walled medieval city keeps
 * yards behind its houses, as house-sized lots crowd two to four times the people of its time into the wall
 * (docs/plan/ce-meshless-walled-city-medieval-fixes.md D6). Undefined leaves the pattern as it is; an FMG city keeps
 * its handoff's (`vectorHandoffSettings`).
 */
export function vectorGroupPlotFabric(
  settings: Pick<GenerationSettings, "settlementGroup" | "historicalPeriod" | "config" | "descriptor">
): PlotFabric | undefined {
  return !settings.descriptor &&
    settings.settlementGroup === "city" &&
    settings.config.features.walls &&
    MEDIEVAL_PERIODS.has(settings.historicalPeriod ?? "")
    ? "burgage"
    : undefined;
}

/**
 * The settings a standalone city (no FMG burg, no shared link) opens the meshless editor with:
 * compact plots on medium blocks v2, the late medieval period, a citadel, an organic town wall,
 * the `fort` settlement group, and a target population of 800.
 * `previous`: the meshless settings of the same city before a switch to the mesh editor, whose values are kept.
 */
export function vectorStandaloneSettings(
  settings: GenerationSettings,
  previous?: GenerationSettings
): Pick<
  GenerationSettings,
  "plotFabric" | "historicalPeriod" | "wallShape" | "settlementGroup" | "population" | "config"
> {
  const citadel = previous ? previous.config.features.citadel : true;
  return {
    plotFabric: previous ? previous.plotFabric : "compact-medium-v2",
    historicalPeriod: previous ? previous.historicalPeriod : "lateMedieval",
    wallShape: previous ? previous.wallShape : "organic",
    settlementGroup: previous ? previous.settlementGroup : "fort",
    population: previous
      ? previous.population
        ? { ...previous.population }
        : undefined
      : { ...(settings.population ?? defaultPopulationSettings(800)), targetPopulation: 800 },
    config: { ...settings.config, features: { ...settings.config.features, citadel } }
  };
}
