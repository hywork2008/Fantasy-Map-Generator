import { compactBlockScale, usesCompactBlockScale } from "@/city-editor/generators/compactBlocks";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { resolveFortTerrainArchetype } from "@/city-editor/generators/vector/terrain/fortTerrainArchetypes";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { ForestSettings } from "@/city-editor/types/contracts/forest";
import type { SettlementGroup, TerrainGenerationSettings } from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import type { TanneryBends, VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { DEFAULT_VECTOR_FRAME_LIMIT, type VectorEditorGenerationInput, vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION } from "./pipeline";
import {
  isWallLess,
  resolveVectorSettlementGroup,
  usesCompoundEngine,
  vectorSettlementWallLess
} from "./settlementGroup";
import type { VectorTerrainTaskSettings } from "./terrainGeneration";
import { DEFAULT_VECTOR_URBAN, vectorUrbanMode } from "./urban";
import { VILLAGE_MAX_POPULATION } from "./villagePlan";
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
  task: { kind: "city"; settings: VectorGenerationSettings; urban: VectorUrbanSettings };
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
    hamlet =
      (editorInput
        ? resolveVectorSettlementGroup({
            ...editorInput.settings,
            plotFabric: choices.plotFabric,
            ...(settlementGroup ? { settlementGroup } : {}),
            population: { ...editorInput.settings.population!, targetPopulation: target }
          })
        : settlementGroup) === "hamlet",
    plotFabric: PlotFabric = hamlet ? "burgage-village" : choices.plotFabric,
    villagePlots = plotFabric === "burgage-village";
  // A roadside village is a village; a larger settlement is a town (plan §14.3).
  if (villagePlots && target > VILLAGE_MAX_POPULATION) throw new Error("urban-village-population");
  // The building generation chosen, not the one the editor opened with: it sizes the site for the facilities' land
  // and lays them out.
  const facilityLayout = choices.mode === "medieval-facilities" ? ("population" as const) : undefined;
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
  const source =
    editorInput && editorSettings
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
  const wallLess = editorSettings ? vectorSettlementWallLess(editorSettings) : villagePlots || isWallLess(group);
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
        mode: choices.mode,
        // Every person, a fort's too: its compound houses them in its castle, camp and huts (burg-group plan G2).
        population: target,
        lotOccupancy: choices.lotOccupancy,
        tanneryBends: choices.tanneryBends,
        // The compound engine is told its group (plan §4.0); the town engine runs as before without it.
        ...(usesCompoundEngine(group) ? { settlementGroup: group } : {}),
        ...vectorPlotSettings(plotFabric, choices.compactBlockScale)
      }
    },
    editorWall: editorWall?.wall
  };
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

/** Source document and worker task for CE meshless Terrain mode generation. */
export function vectorTerrainRequest(
  editorInput: VectorEditorGenerationInput | undefined,
  choices: VectorTerrainChoices
): VectorTerrainRequest {
  const extentMeters = Math.max(
    400,
    editorInput?.settings.descriptor?.frame.extentMeters ??
      choices.extentMeters ??
      editorInput?.frame.extentMeters ??
      1200
  );
  return {
    source: createVectorDocument(choices.seed, extentMeters),
    task: {
      kind: "terrain",
      settings: {
        seed: choices.seed,
        extentMeters,
        historicalPeriod: editorInput?.settings.historicalPeriod ?? editorInput?.settings.descriptor?.historicalPeriod,
        descriptor: editorInput?.settings.descriptor,
        terrainGeneration: choices.terrainGeneration ?? editorInput?.settings.terrainGeneration,
        forestSettings: choices.forestSettings ?? editorInput?.settings.forestSettings,
        reliefScale: choices.reliefScale ?? editorInput?.settings.elevationRelief
      }
    }
  };
}

/**
 * A fort's natural ground, asked for by `fortGround: "natural"`; undefined where the fort is generated as before. Its
 * castle is laid where the ground suits it (docs/plan/ce-meshless-natural-fort-terrain.md §10, N2).
 */
export function vectorFortGroundRequest(
  editorInput: VectorEditorGenerationInput | undefined,
  seed: string,
  settlementGroup?: SettlementGroup,
  targetPopulation?: number
): VectorTerrainRequest | undefined {
  const settings = editorInput?.settings;
  if (settings?.fortGround !== "natural") return undefined;
  const group = resolveVectorSettlementGroup({ ...settings, ...(settlementGroup ? { settlementGroup } : {}) });
  if (group !== "fort") return undefined;
  const { descriptor, config } = settings,
    river = descriptor ? descriptor.rivers.length > 0 : config.rivers.length > 0,
    sea = descriptor ? descriptor.waterbody?.kind === "ocean" : config.coast !== "none",
    landform = resolveFortTerrainArchetype({
      seed,
      fortTerrain: settings.fortTerrain,
      hasRivers: river,
      hasCoast: sea,
      castleStyle: settings.castle?.style,
      siteTerrain: settings.castle?.siteTerrain,
      approachMode: settings.castle?.approachMode,
      elevationPreset: settings.elevationPreset,
      terrainTemplate: settings.terrainField?.template,
      natural: true
    });
  if (!landform) return undefined;
  const request = vectorTerrainRequest(editorInput, {
    seed,
    // An FMG city keeps its own heights (§8); the landform is drawn only where the map gives none.
    terrainGeneration: {}
  });
  const population = targetPopulation ?? settings.population?.targetPopulation ?? descriptor?.burg.population ?? 0,
    choice = vectorWallChoice(
      {
        ...settings,
        settlementGroup: "fort",
        ...(settings.population ? { population: { ...settings.population, targetPopulation: population } } : {})
      },
      seed,
      request.task.settings.historicalPeriod ?? "highMedieval",
      editorInput!.frame.extentMeters
    );
  request.task.settings.fort = {
    landform,
    reliefClass: settings.fortRelief,
    river,
    sea,
    population,
    ...(choice.castle ? { castle: { ...DEFAULT_VECTOR_GENERATION, seed, ...choice } } : {})
  };
  return request;
}
