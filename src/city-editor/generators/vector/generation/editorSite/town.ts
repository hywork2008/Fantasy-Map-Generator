import { supportsBuildingHeightVariation } from "@/city-editor/generators/buildingHeightPolicy";
import { miningTownProgramme } from "@/city-editor/generators/miningTownProgramme";
import { planPopulation } from "@/city-editor/generators/populationPlan";
import { riverSettings } from "@/city-editor/generators/site/siteConfig";
import { isVectorCompoundGroup } from "@/city-editor/generators/vector/compound/support";
import { vectorFeature } from "@/city-editor/generators/vector/generation/castleChoice";
import { vectorBurial } from "@/city-editor/generators/vector/generation/civic";
import { miningMapMeters } from "@/city-editor/generators/vector/generation/miningGround";
import { isParishTown } from "@/city-editor/generators/vector/generation/parishChurches";
import {
  isJapaneseSettlement,
  isRoadsideVillagePlan,
  resolveVectorSettlementGroup,
  usesCompoundEngine
} from "@/city-editor/generators/vector/generation/settlementGroup";
import { villageHalfExtentMeters } from "@/city-editor/generators/vector/generation/villagePlan";
import { vectorWallChoice } from "@/city-editor/generators/vector/generation/wallShape";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { CityDocument } from "@/city-editor/types/document";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorCivicOptions } from "@/city-editor/types/vector/generation";
import { MESHLESS_GENERATION_RANGE_RADII } from "@/utils/requiredSiteBounds";
import { getUrbanDwellings } from "@/utils/urbanDwellings";

export interface VectorEditorGenerationInput {
  seed: string;
  settings: GenerationSettings;
  frame: CityDocument["frame"];
  /** Meshless lot occupancy: the native site is sized so its CE lots at this occupancy hold the population. */
  lotOccupancy?: number;
  /**
   * The map widened by this factor over the one the town's size gives (docs/plan/ce-meshless-widened-frame.md §5),
   * 1 or absent keeps it, and it stops at the generation range (`frameLimit`; an FMG city's also at the window FMG
   * exported).
   */
  frameScale?: number;
  /**
   * The generation range in site radii (plan §5, decision 4; absent: 10): the town is generated whole on a map this
   * wide (an FMG city's at most the window FMG exported; a roadside village's is its map) and then cut to its map
   * (§10.2), so the same town stands on any map up to it.
   */
  frameLimit?: number;
}

/** The default generation range of a standalone town in site radii (docs/plan/ce-meshless-widened-frame.md §5). */
export const DEFAULT_VECTOR_FRAME_LIMIT = MESHLESS_GENERATION_RANGE_RADII;
/**
 * The approach bearings a standalone town is asked to take (the mesh editor's `streets.manualBearings` with the far
 * end `manualBearings`): compass degrees, normalised to [0, 360). An FMG city keeps its own roads.
 */
export function manualRoadBearings(settings: GenerationSettings): number[] | undefined {
  const streets = settings.streets;
  if (settings.descriptor || streets?.farNode !== "manualBearings") return undefined;
  const bearings = (streets.manualBearings ?? []).filter(Number.isFinite).map(b => ((b % 360) + 360) % 360);
  return bearings.length ? bearings : undefined;
}

/** What the editor's settings ask for, resolved once for every step of `editorSite/`. */
export type EditorTown = ReturnType<typeof openEditorTown>;
export function openEditorTown(request: VectorEditorGenerationInput) {
  const { settings, seed } = request;
  const frameScale = request.frameScale ?? 1;
  if (!Number.isFinite(frameScale) || frameScale < 1) throw new Error("frame-scale");
  const frameLimit = request.frameLimit ?? DEFAULT_VECTOR_FRAME_LIMIT;
  if (!Number.isFinite(frameLimit) || frameLimit < 1 || frameLimit > 40) throw new Error("frame-limit");
  const bearings = manualRoadBearings(settings);
  // A roadside village is laid along its approaches, not on a round site (ce-meshless-roadside-burgage-village.md
  // §5.1): its site holds only the centre, and its map reaches as far as its roads must run.
  // A compound (docs/plan/ce-meshless-burg-group-generation.md §4.0) is laid out by its own engine, whatever its plot
  // pattern: never as a roadside village.
  const group = resolveVectorSettlementGroup(settings),
    compound = usesCompoundEngine(group) && isVectorCompoundGroup(group) ? group : undefined,
    villagePlan = isRoadsideVillagePlan(settings) && !compound,
    // A mining town's crews: its trades, and the ground beyond it its works need (docs/plan/ce-meshless-mining-town.md).
    mining =
      group === "mining_town" && settings.population
        ? miningTownProgramme(settings.population.targetPopulation, settings.descriptor?.economy)
        : undefined,
    /** The map a town of this radius takes at least, for its works beyond it. */
    worksMap = (radius: number) => (mining ? miningMapMeters(radius, mining) : 0);
  const village = villagePlan && !settings.descriptor;
  const input =
    village && settings.population
      ? {
          ...request,
          frame: {
            ...request.frame,
            extentMeters: Math.max(
              request.frame.extentMeters,
              Math.ceil(2 * villageHalfExtentMeters(getUrbanDwellings(settings.population.targetPopulation)))
            )
          }
        }
      : request;
  const period = settings.historicalPeriod ?? settings.descriptor?.historicalPeriod ?? "ageOfExploration";
  // The burial culture sites the cemetery: beside the church, outside the town or on a bank (P6a).
  const burial = vectorBurial(settings.burialProfile ?? settings.descriptor?.burialProfile, period),
    // An FMG city's plaza and temple are its own (the burg's flags, as the mesh editor's programme reads them).
    civicOptions: VectorCivicOptions = {
      ...settings.config.features,
      ...(settings.descriptor
        ? { plaza: settings.descriptor.burg.plaza, temple: settings.descriptor.burg.temple }
        : {}),
      // A hamlet has no plaza; a capital's plaza is wider, its church a large one, and without its castle a palace
      // or government hall stands on its plaza (docs/plan/ce-meshless-burg-group-generation.md §5.2.5).
      ...(group === "hamlet" ? { plaza: false } : {}),
      ...(group === "capital" ? { capital: true, palace: !vectorFeature(settings, "citadel") } : {}),
      // An isolated fort has no parish church or village around it, so it does not place a standalone cemetery
      // (historical placement: burials belong to a parish churchyard or the castle's own chapel).
      burial: group === "fort" ? "none" : burial.site
    };
  const frame = settings.population
    ? planPopulation(
        settings.population,
        period,
        input.frame.extentMeters,
        settings.buildingHeightPolicy?.version === 1 &&
          supportsBuildingHeightVariation(period, settings.descriptor?.civilization?.tradition)
          ? 1
          : undefined,
        settings.housingAreaScale ?? 1
      )
    : input.frame;
  const native =
    !settings.descriptor &&
    settings.config.coast === "none" &&
    !settings.config.relief &&
    settings.config.rivers.length <= 1 &&
    riverSettings(settings.config).every(
      r => r.placement === "through" && (r.form === "straight" || r.form === "gentle")
    );
  // A wall shape narrower than the round site it is drawn in would leave the houses it was sized for outside it:
  // the site grows so the walled area matches (P4a). A walled town is sized to fill its interior (gate-ribbon §3.6);
  // what the estimate misses goes to the roadside beyond the gates.
  const wall = vectorWallChoice(settings, seed, period, input.frame.extentMeters);
  const fort = wall.settlement === "fort";
  if (compound) {
    civicOptions.plaza = false;
    civicOptions.temple = false;
  }
  // A Japanese town had no square, and a church is not its worship: its temples and shrines are to come
  // (docs/plan/ce-meshless-japanese-plot-patterns.md J5).
  if (!compound && plotRegionOf(settings.plotFabric) === "japan") {
    civicOptions.plaza = false;
    civicOptions.temple = false;
    civicOptions.burial = "none";
  }
  /** An unwalled town is laid out along its main roads in uneven blocks, its centre after them: its site is only the
   * land it needs (docs/plan/ce-meshless-unwalled-irregular-town.md). */
  const patches =
    wall.wall === "none" &&
    !compound &&
    !villagePlan &&
    // A bastioned trace kept in a Japanese town's settings is not built.
    (isJapaneseSettlement(settings) || !settings.townFortification) &&
    !!settings.population &&
    input.lotOccupancy !== undefined;
  // A walled town's square, church and churchyard lie by a plan of its own, and it has more churches than one
  // (docs/plan/ce-meshless-town-churches-and-squares.md).
  const parishTown = isParishTown(group, wall.wall !== "none") && !settings.townFortification && !villagePlan;
  if (parishTown) civicOptions.varied = wall.innerWall ? "compact" : true;
  // Only a site sized for its own lots (meshless occupancy) takes its own frame; a mesh-sized one keeps the mesh map's.
  const ownFrame = wall.wall !== "none" && input.lotOccupancy !== undefined && !!settings.population;
  const curvedRivers = !settings.descriptor;
  return {
    settings,
    seed,
    frameScale,
    frameLimit,
    bearings,
    group,
    compound,
    villagePlan,
    mining,
    worksMap,
    village,
    input,
    period,
    burial,
    civicOptions,
    frame,
    native,
    wall,
    fort,
    patches,
    parishTown,
    ownFrame,
    curvedRivers
  };
}
