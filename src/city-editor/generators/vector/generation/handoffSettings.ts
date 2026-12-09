import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { VILLAGE_MAX_POPULATION } from "./villagePlan";

/** FMG burg groups opened as towns: compact plots on medium blocks. */
const TOWN_GROUPS = new Set(["capital", "city", "town"]);
/** FMG burg groups of villages: the roadside village, or burgage plots with yards inside a wall above 1,000 people. */
const VILLAGE_GROUPS = new Set(["village", "hamlet"]);
const WALLED_VILLAGE_POPULATION = 1000;

/**
 * The settings an FMG city opens the meshless editor with (P9k-1, the user's decision 2026-11-30): the plot pattern
 * by its burg group and wall, and a round town wall.
 * - Capital, city, town: compact plots on medium blocks (block edge multiplier 1.5).
 * - Village, hamlet: the roadside village; a walled one above 1,000 people takes burgage plots with yards, or dense
 *   burgage plots with `walledVillagePlots: "burgage-dense"` (the user's decision 2026-12-05).
 * - Fort: the compound engine's castle, camp and huts (docs/plan/ce-meshless-burg-group-generation.md G2), which lay
 *   no street blocks: its plot pattern is only what the panels show. A fort grown into a town is an FMG village.
 * - Monastery: the compound engine's religious house and its outer court (burg-group plan G3), likewise.
 * - Caravanserai, trading post: burgage plots with yards when walled, else the roadside village.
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
    TOWN_GROUPS.has(group) || group === "fort" || group === "monastery"
      ? town
      : VILLAGE_GROUPS.has(group)
        ? walls && population > WALLED_VILLAGE_POPULATION
          ? { plotFabric: (settings.walledVillagePlots ?? "burgage") as PlotFabric }
          : village
        : ["caravanserai", "trading_post"].includes(group)
          ? walls
            ? { plotFabric: "burgage" as PlotFabric }
            : village
          : town;
  return { ...plots, wallShape: "round" };
}

/**
 * The settings a standalone city (no FMG burg, no shared link) opens the meshless editor with (the user's decision
 * 2026-12-08): compact plots on medium blocks v2, the late medieval period, a citadel and an organic town wall.
 * `previous`: the meshless settings of the same city before a switch to the mesh editor, whose four values are kept.
 */
export function vectorStandaloneSettings(
  settings: GenerationSettings,
  previous?: GenerationSettings
): Pick<GenerationSettings, "plotFabric" | "historicalPeriod" | "wallShape" | "config"> {
  const citadel = previous ? previous.config.features.citadel : true;
  return {
    plotFabric: previous ? previous.plotFabric : "compact-medium-v2",
    historicalPeriod: previous ? previous.historicalPeriod : "lateMedieval",
    wallShape: previous ? previous.wallShape : "organic",
    config: { ...settings.config, features: { ...settings.config.features, citadel } }
  };
}
