import {
  DEFAULT_CITY_POPULATION,
  defaultPopulationSettings,
  MAX_CITY_POPULATION
} from "@/city-editor/generators/populationPlan";
import {
  PLOT_FABRICS,
  PLOT_REGION_DEFAULTS,
  PLOT_REGIONS,
  type PlotFabric,
  type PlotRegion,
  plotRegionOf
} from "@/city-editor/types/contracts/burgage";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings, WallShapeChoice } from "@/city-editor/types/generation";
import type { SettlementGroup } from "@/city-editor/types/generationSettings";
import { type EnvValues, envChoice, envFlag, envInteger, pageEnv } from "@/city-editor/utils/envDefaults";
import { HISTORICAL_PERIODS, type HistoricalPeriod } from "@/types/historicalPeriod";
import { japaneseTownMaxPopulation, STRIP_TOWN_MAX_POPULATION } from "./gridTown";
import { isJapaneseBurg, SETTLEMENT_GROUPS } from "./settlementGroup";
import { VILLAGE_MAX_POPULATION, villageMaxPopulation } from "./villagePlan";
import { VECTOR_WALL_SHAPES } from "./wallShape";

/** FMG burg groups opened as towns: compact plots on medium blocks. */
const TOWN_GROUPS = new Set(["capital", "city", "town", "mining_town"]);
/** FMG burg groups of villages: the roadside village, or burgage plots with yards inside a wall above 1,000 people. */
const VILLAGE_GROUPS = new Set(["village", "hamlet"]);
const WALLED_VILLAGE_POPULATION = 1000;
/** FMG burg groups the compound engine generates (docs/plan/ce-meshless-burg-group-generation.md §4.0). */
const COMPOUND_GROUPS = new Set(["fort", "monastery", "caravanserai", "trading_post"]);

/**
 * The plot pattern an FMG burg of a Japanese culture opens with (docs/plan/ce-meshless-japanese-plot-patterns.md §4.4):
 * a village of ditched homesteads, moated where FMG gives it a wall; a small open town without a castle along its road.
 * A castle town where it has a castle, whatever its period; without one and up to 1600, a walled burg is a temple town
 * where it has a temple and an enclosed town otherwise, and an open capital or city a castle town. Any other is a town
 * of strip plots. Undefined for a compound, which lays no plots, and for a city too large for either town.
 */
function japanesePlotFabric({ burg, historicalPeriod, civilization }: BurgSiteDescriptor): PlotFabric | undefined {
  const { group, population, walls, citadel, temple } = burg;
  if (COMPOUND_GROUPS.has(group)) return undefined;
  if (VILLAGE_GROUPS.has(group) && population <= villageMaxPopulation("jp-clustered-village"))
    return walls && group === "village" ? "jp-moated-village" : "jp-clustered-village";
  if (population > STRIP_TOWN_MAX_POPULATION) return undefined;
  const period = HISTORICAL_PERIODS.indexOf((historicalPeriod ?? civilization?.period) as HistoricalPeriod),
    seat = group === "capital" || group === "city";
  if (group === "town" && !citadel && !walls && population <= villageMaxPopulation("jp-road-town"))
    return "jp-road-town";
  if (citadel) return "jp-castle-town";
  if (period >= HISTORICAL_PERIODS.indexOf("maritimeEra")) return "jp-strip-town";
  // A town FMG walls that has no castle was one that kept its own bank and moat.
  if (walls)
    return temple && !seat && population <= japaneseTownMaxPopulation("jp-temple-town")
      ? "jp-temple-town"
      : "jp-enclosed-town";
  return seat ? "jp-castle-town" : "jp-strip-town";
}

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
 * A burg of a Japanese culture takes the Japanese plots of its group instead (`japanesePlotFabric`).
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
  const japanese = isJapaneseBurg(descriptor) ? japanesePlotFabric(descriptor) : undefined;
  return { ...plots, ...(japanese ? { plotFabric: japanese } : {}), wallShape: "round" };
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

export interface VectorStandaloneDefaults {
  plotFabric: PlotFabric;
  historicalPeriod: HistoricalPeriod;
  wallShape: WallShapeChoice;
  settlementGroup: SettlementGroup;
  targetPopulation: number;
  citadel: boolean;
}

/** The defaults of a standalone meshless city without env variables. */
export const VECTOR_STANDALONE_DEFAULTS: Readonly<VectorStandaloneDefaults> = {
  plotFabric: "compact-medium-v2",
  historicalPeriod: "lateMedieval",
  wallShape: "organic",
  settlementGroup: "city",
  targetPopulation: DEFAULT_CITY_POPULATION,
  citadel: true
};

function envPlotFabric(env: EnvValues, fallback: PlotFabric): PlotFabric {
  const rawRegion = env.VITE_CE_PLOT_REGION,
    regionText = typeof rawRegion === "string" ? rawRegion.trim() : "";
  if (!regionText) return envChoice(env, "VITE_CE_PLOT_FABRIC", PLOT_FABRICS, fallback);
  const region = envChoice(env, "VITE_CE_PLOT_REGION", PLOT_REGIONS, plotRegionOf(fallback));
  if (!PLOT_REGIONS.includes(regionText as PlotRegion)) {
    return envChoice(env, "VITE_CE_PLOT_FABRIC", PLOT_FABRICS, fallback);
  }
  const regionFabrics = PLOT_FABRICS.filter(fabric => plotRegionOf(fabric) === region);
  return envChoice(env, "VITE_CE_PLOT_FABRIC", regionFabrics, PLOT_REGION_DEFAULTS[region]);
}

/** Whether a standalone city of a plot pattern has a castle unless told otherwise: not a Japanese village or post town,
 * nor a temple town or a town of the townspeople's own, nor the capital, whose first castle was built in 1569. */
export const standaloneCitadel = (fabric: PlotFabric): boolean =>
  plotRegionOf(fabric) !== "japan" || fabric === "jp-castle-town" || fabric === "jp-strip-town";

/** `VECTOR_STANDALONE_DEFAULTS` with the values of the `VITE_CE_*` variables that are set (`.env.sample`). */
export function vectorStandaloneDefaults(env: EnvValues = pageEnv()): VectorStandaloneDefaults {
  const base = VECTOR_STANDALONE_DEFAULTS,
    plotFabric = envPlotFabric(env, base.plotFabric);
  return {
    plotFabric,
    historicalPeriod: envChoice(env, "VITE_CE_HISTORICAL_PERIOD", HISTORICAL_PERIODS, base.historicalPeriod),
    wallShape: envChoice<WallShapeChoice>(env, "VITE_CE_WALL_SHAPE", ["auto", ...VECTOR_WALL_SHAPES], base.wallShape),
    settlementGroup: envChoice(env, "VITE_CE_SETTLEMENT_GROUP", SETTLEMENT_GROUPS, base.settlementGroup),
    targetPopulation: envInteger(env, "VITE_CE_POPULATION", 1, MAX_CITY_POPULATION, base.targetPopulation),
    citadel: envFlag(env, "VITE_CE_CITADEL", base.citadel && standaloneCitadel(plotFabric))
  };
}

/**
 * The settings a standalone city (no FMG burg, no shared link) opens the meshless editor with
 * (`vectorStandaloneDefaults`).
 * `previous`: the meshless settings of the same city before a switch to the mesh editor, whose values are kept.
 */
export function vectorStandaloneSettings(
  settings: GenerationSettings,
  previous?: GenerationSettings,
  defaults: VectorStandaloneDefaults = vectorStandaloneDefaults()
): Pick<
  GenerationSettings,
  "plotFabric" | "historicalPeriod" | "wallShape" | "settlementGroup" | "population" | "config"
> {
  const citadel = previous ? previous.config.features.citadel : defaults.citadel;
  return {
    plotFabric: previous ? previous.plotFabric : defaults.plotFabric,
    historicalPeriod: previous ? previous.historicalPeriod : defaults.historicalPeriod,
    wallShape: previous ? previous.wallShape : defaults.wallShape,
    settlementGroup: previous ? previous.settlementGroup : defaults.settlementGroup,
    population: previous
      ? previous.population
        ? { ...previous.population }
        : undefined
      : { ...(settings.population ?? defaultPopulationSettings()), targetPopulation: defaults.targetPopulation },
    config: { ...settings.config, features: { ...settings.config.features, citadel } }
  };
}
