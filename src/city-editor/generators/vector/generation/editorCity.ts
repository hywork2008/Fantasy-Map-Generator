import { compactBlockScale, usesCompactBlockScale } from "@/city-editor/generators/compactBlocks";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { resolveFortTerrainArchetype } from "@/city-editor/generators/vector/terrain/fortTerrainArchetypes";
import { isVillageFabric, type PlotFabric, plotRegionOf, VILLAGE_FABRIC } from "@/city-editor/types/contracts/burgage";
import type { ForestSettings } from "@/city-editor/types/contracts/forest";
import type { SettlementGroup, TerrainGenerationSettings } from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorTerrainTaskSettings } from "@/city-editor/types/vector/generation";
import type { TanneryBends, VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { DEFAULT_VECTOR_FRAME_LIMIT, type VectorEditorGenerationInput, vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION } from "./pipeline";
import {
  isWallLess,
  resolveVectorSettlementGroup,
  usesCompoundEngine,
  vectorSettlementWallLess
} from "./settlementGroup";
import { DEFAULT_VECTOR_URBAN, vectorUrbanMode } from "./urban";
import { villageMaxPopulation } from "./villagePlan";
import { vectorWallChoice } from "./wallShape";

/** The choices of Generate city: the generation panel's fields, or their defaults for a city generated unseen. */
export interface VectorCityChoices {
  seed: string;
  targetPopulation: number;
  mode: VectorUrbanSettings["mode"];
  plotFabric: PlotFabric;
  /** Block edge multiplier as entered; kept only by medium-block compact patterns. */
  compactBlockScale?: number;
  lotOccupancy: number;
  tanneryBends: TanneryBends;
  /** The wall picked in the panel, used when the editor's wall settings do not decide it. */
  wall: VectorGenerationSettings["wall"];
  /** Whether the wall was picked in the panel, so it wins over the editor's wall settings. */
  wallPicked: boolean;
  /** The map's multiplier and the generation range in site radii (docs/plan/ce-meshless-widened-frame.md §13);
   * absent: the editor input's. */
  frameScale?: number;
  frameLimit?: number;
  /** The settlement group chosen (docs/plan/ce-meshless-burg-group-generation.md §4.1); absent: the editor's, else
   * `auto`. */
  settlementGroup?: SettlementGroup;
}

export type VectorCityRequest = {
  source: VectorCityDocument;
  task: {
    kind: "city";
    settings: VectorGenerationSettings;
    urban: VectorUrbanSettings;
    /** A fort's natural ground, laid with its castle in place of a skeleton on `source`. */
    ground?: VectorTerrainTaskSettings;
  };
  /** The wall the editor's settings resolved, which the panel shows. */
  editorWall?: VectorGenerationSettings["wall"];
};

/** The plot pattern with its block edge multiplier, which only medium-block compact patterns keep. */
export function vectorPlotSettings(
  plotFabric: PlotFabric,
  scale?: number
): { plotFabric: PlotFabric; compactBlockScale?: number } {
  return usesCompactBlockScale(plotFabric)
    ? { plotFabric, compactBlockScale: compactBlockScale({ plotFabric, compactBlockScale: scale }) }
    : { plotFabric };
}

/** The panel's choices for a city generated from the editor's settings without the panel (the FMG preview). */
export function defaultVectorCityChoices(editorInput: VectorEditorGenerationInput): VectorCityChoices {
  return {
    seed: editorInput.seed,
    targetPopulation: editorInput.settings.population?.targetPopulation ?? 1000,
    mode: vectorUrbanMode(editorInput.settings),
    plotFabric: editorInput.settings.plotFabric ?? "compact",
    lotOccupancy: 1,
    tanneryBends: "continuous",
    wall: "none",
    wallPicked: false
  };
}

/**
 * The source and task of Generate city. With the editor's settings the site is planned for the chosen population
 * and the wall resolved from the editor's wall settings; otherwise `fallback` supplies the source.
 */
export function vectorCityRequest(
  editorInput: VectorEditorGenerationInput | undefined,
  choices: VectorCityChoices,
  fallback: () => VectorCityDocument
): VectorCityRequest {
  const target = choices.targetPopulation,
    settlementGroup = choices.settlementGroup ?? editorInput?.settings.settlementGroup,
    // A hamlet is the roadside village's least form, one row of tofts, whatever plot pattern was picked
    // (docs/plan/ce-meshless-burg-group-generation.md §5.2.5).
    resolved = editorInput
      ? resolveVectorSettlementGroup({
          ...editorInput.settings,
          plotFabric: choices.plotFabric,
          ...(settlementGroup ? { settlementGroup } : {}),
          population: { ...editorInput.settings.population!, targetPopulation: target }
        })
      : settlementGroup,
    hamlet = resolved === "hamlet",
    plotFabric: PlotFabric = hamlet
      ? isVillageFabric(choices.plotFabric)
        ? choices.plotFabric
        : VILLAGE_FABRIC[plotRegionOf(choices.plotFabric)]
      : choices.plotFabric,
    villagePlots = isVillageFabric(plotFabric);
  // A roadside village is a village; a larger settlement is a town (plan §14.3).
  if (isVillageFabric(plotFabric) && target > villageMaxPopulation(plotFabric))
    throw new Error("urban-village-population");
  // The building generation chosen, not the one the editor opened with: it sizes the site for the facilities' land
  // and lays them out.
  // A mining town is its works: it is always built with its facilities (docs/plan/ce-meshless-mining-town.md §3).
  const mode = resolved === "mining_town" ? ("medieval-facilities" as const) : choices.mode,
    facilityLayout = mode === "medieval-facilities" ? ("population" as const) : undefined;
  // The site is planned for the chosen population, not the one the editor opened with.
  const editorSettings = editorInput && {
    ...editorInput.settings,
    facilityLayout,
    plotFabric,
    ...(settlementGroup ? { settlementGroup } : {}),
    population: {
      ...(editorInput.settings.population ?? {
        version: 1 as const,
        source: "ce-override" as const,
        housingDisplay: "auto" as const,
        frameMode: "auto" as const,
        profileId: "medieval-v1",
        profileVersion: 1
      }),
      targetPopulation: target
    }
  };
  const ground = editorInput && editorSettings && fortGround(editorInput, editorSettings, choices.seed);
  const source = ground
    ? fortSource(ground, editorSettings)
    : editorInput && editorSettings
      ? vectorInputFromEditor({
          ...editorInput,
          seed: choices.seed,
          lotOccupancy: choices.lotOccupancy,
          settings: editorSettings,
          frameScale: choices.frameScale ?? editorInput.frameScale,
          frameLimit: choices.frameLimit ?? editorInput.frameLimit
        })
      : fallback();
  source.context.targetPopulation = target;
  // The map and range asked for are kept with the city, so the panel shows them again (plan §13). Only a source
  // built from the editor's settings takes them.
  if (editorInput && editorSettings) {
    const scale = choices.frameScale ?? editorInput.frameScale,
      limit = choices.frameLimit ?? editorInput.frameLimit;
    if (scale !== undefined && scale !== 1) source.context.frameScale = scale;
    if (limit !== undefined && limit !== DEFAULT_VECTOR_FRAME_LIMIT) source.context.frameLimit = limit;
  }
  // The group the city is generated as (plan §4.2), kept with it; the group chosen stays in its requested settings.
  const group = editorSettings
    ? resolveVectorSettlementGroup(editorSettings)
    : settlementGroup && settlementGroup !== "auto"
      ? settlementGroup
      : undefined;
  if (group) source.context.settlementGroup = group;
  // A roadside village, a fort and a group chosen without a town wall are unwalled whatever wall was picked
  // (ce-meshless-roadside-burgage-village.md §4.3, plan §4.3 (2)).
  const wallLess = editorSettings
    ? vectorSettlementWallLess(editorSettings)
    : villagePlots || plotRegionOf(plotFabric) === "japan" || isWallLess(group);
  // The editor's wall settings decide the wall, resolved on this seed (P4a).
  const editorWall =
    editorInput && editorSettings && (!choices.wallPicked || wallLess)
      ? // With the chosen population: a small castle town is a fort (castle overhaul §6.1).
        vectorWallChoice(editorSettings, choices.seed, source.context.historicalPeriod, editorInput.frame.extentMeters)
      : undefined;
  return {
    source,
    task: {
      kind: "city",
      settings: {
        ...DEFAULT_VECTOR_GENERATION,
        seed: choices.seed,
        ...(editorWall ?? { wall: wallLess ? "none" : choices.wall })
      },
      urban: {
        ...DEFAULT_VECTOR_URBAN,
        mode,
        // Every person, a fort's too: its compound houses them in its castle, camp and huts (burg-group plan G2).
        population: target,
        lotOccupancy: choices.lotOccupancy,
        tanneryBends: choices.tanneryBends,
        // The compound engine is told its group (plan §4.0); the town engine runs as before without it.
        ...(usesCompoundEngine(group) ? { settlementGroup: group } : {}),
        ...vectorPlotSettings(plotFabric, choices.compactBlockScale)
      },
      ...(ground ? { ground } : {})
    },
    editorWall: editorWall?.wall
  };
}

/** The blank source a fort's land is laid on, with what was asked for. */
function fortSource(ground: VectorTerrainTaskSettings, settings: VectorEditorGenerationInput["settings"]) {
  const doc = createVectorDocument(ground.seed, ground.extentMeters ?? 1200),
    { descriptor: _descriptor, ...requested } = settings;
  if (ground.historicalPeriod) doc.context.historicalPeriod = ground.historicalPeriod;
  doc.context.requestedSettings = JSON.parse(JSON.stringify(requested));
  return doc;
}

export interface VectorTerrainChoices {
  seed: string;
  extentMeters?: number;
  terrainGeneration?: Partial<TerrainGenerationSettings>;
  forestSettings?: Partial<ForestSettings>;
  reliefScale?: number;
}

export interface VectorTerrainRequest {
  source: VectorCityDocument;
  task: { kind: "terrain"; settings: VectorTerrainTaskSettings };
}

/**
 * The woodland of natural ground under a land cover of its own choice. Terrain mode has no town whose fields could share
 * the land, so that anything but the biome's own ground is wood; a fort's woods and fields are shared out round it later.
 */
function landCoverForest(settings: VectorEditorGenerationInput["settings"] | undefined): ForestSettings | undefined {
  if (!settings?.landCover) return undefined;
  const wooded = settings.mode === "terrain" && settings.landCover.kind === "mixed";
  return {
    version: 1,
    mode: wooded ? "surroundings" : "legacy",
    density: settings.forestDensity ?? settings.forestSettings?.density ?? "standard"
  };
}

/** Source document and worker task for CE meshless Terrain mode generation. */
export function vectorTerrainRequest(
  editorInput: VectorEditorGenerationInput | undefined,
  choices: VectorTerrainChoices
): VectorTerrainRequest {
  const density = editorInput?.settings.forestDensity;
  const extentMeters = Math.max(
    400,
    editorInput?.settings.descriptor?.frame.extentMeters ??
      choices.extentMeters ??
      editorInput?.frame.extentMeters ??
      1200
  );
  const source = createVectorDocument(choices.seed, extentMeters),
    asked = editorInput?.settings;
  // The land takes its choices from the task; the flora is read from the document whenever it is drawn.
  if (asked?.vegetation)
    source.context.requestedSettings = structuredClone({ config: asked.config, vegetation: asked.vegetation });
  return {
    source,
    task: {
      kind: "terrain",
      settings: {
        seed: choices.seed,
        extentMeters,
        historicalPeriod: editorInput?.settings.historicalPeriod ?? editorInput?.settings.descriptor?.historicalPeriod,
        descriptor: editorInput?.settings.descriptor,
        terrainGeneration: choices.terrainGeneration ?? editorInput?.settings.terrainGeneration,
        // A density alone leaves the mode to the terrain's default.
        forestSettings:
          choices.forestSettings ??
          landCoverForest(editorInput?.settings) ??
          editorInput?.settings.forestSettings ??
          (density ? { density } : undefined),
        reliefScale: choices.reliefScale ?? editorInput?.settings.elevationRelief
      }
    }
  };
}

/** Whether the castle asked for is a Japanese one: by its style, else by the region of the plots or the FMG culture. */
function isJapaneseCastleChoice({
  castle,
  plotFabric,
  descriptor
}: Pick<VectorEditorGenerationInput["settings"], "castle" | "plotFabric" | "descriptor">): boolean {
  if (castle?.style && castle.style !== "auto") return castle.style === "japanese-shiro";
  return plotRegionOf(plotFabric) === "japan" || descriptor?.civilization?.fortification === "japanese";
}

/**
 * A fort's natural ground (docs/plan/ce-meshless-natural-fort-terrain.md §4): the country its landform names, or an FMG
 * burg's own heights. Undefined for any other group, and for a fort whose terrain was chosen another way
 * (`fortTerrain: "off"`, a terrain template).
 */
function fortGround(
  editorInput: VectorEditorGenerationInput,
  settings: VectorEditorGenerationInput["settings"],
  seed: string
): VectorTerrainTaskSettings | undefined {
  if (resolveVectorSettlementGroup(settings) !== "fort") return undefined;
  const { descriptor, config } = settings,
    river = descriptor ? descriptor.rivers.length > 0 : config.rivers.length > 0,
    sea = descriptor ? descriptor.waterbody?.kind === "ocean" : config.coast !== "none",
    landform = resolveFortTerrainArchetype({
      seed,
      fortTerrain: settings.fortTerrain,
      hasRivers: river,
      hasCoast: sea,
      castleStyle: settings.castle?.style,
      japanese: isJapaneseCastleChoice(settings),
      reliefClass: settings.fortRelief,
      approachMode: settings.castle?.approachMode,
      elevationPreset: settings.elevationPreset,
      terrainTemplate: settings.terrainField?.template
    });
  if (!landform) return undefined;
  // An FMG city keeps its own heights (§8); the landform is drawn only where the map gives none.
  const { task } = vectorTerrainRequest({ ...editorInput, settings }, { seed, terrainGeneration: {} });
  // Kept with the city as plain JSON.
  return JSON.parse(
    JSON.stringify({ ...task.settings, fort: { landform, reliefClass: settings.fortRelief, river, sea } })
  ) as VectorTerrainTaskSettings;
}
