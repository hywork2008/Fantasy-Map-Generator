import { worldContext } from "@/context/worldContext";
import { findCell } from "@/services/worldCellLookup";
import { mapSetting } from "@/simulation/mapOptions";
import { normalizeHeightExponent } from "@/utils/height";
import {
  CAMPAIGN_LINE_LIFT,
  CAMPAIGN_MAX_SAMPLES_PER_SIDE,
  type CampaignBuildInput,
  type CampaignFocus
} from "../../campaignMesh";
import { campaignWindow } from "../../campaignWindow";
import {
  createLocalTerrainField,
  createLocalTerrainSampler,
  getLocalTerrainTuning,
  heightScaleExaggeration,
  type LocalTerrainField,
  type LocalTerrainFieldStats,
  type LocalTerrainSampler,
  localMetersToWorldY
} from "../../localTerrainSampler";
import type { TerrainErosion } from "../terrainErosion";
import type { TerrainSurface } from "../terrainSurface";
import type { ThreeDView } from "../threeDView";
import type { CampaignBurgs, CampaignRivers } from "./campaignSources";
import type { CampaignTiles } from "./campaignTiles";
import { buildCampaignValleys, type CellValleyStats, valleyTables } from "./campaignValleys";

type EarthGeoref = NonNullable<typeof worldContext.options.earthRegion>;

type LocalTerrainTuning = ReturnType<typeof getLocalTerrainTuning>;
type WindowBounds = ReturnType<typeof campaignWindow>;

function windowBounds({ x, y }: CampaignFocus, kmPerPx: number, { footDays }: LocalTerrainTuning): WindowBounds {
  const { graphWidth, graphHeight } = worldContext;
  return campaignWindow({ centerX: x, centerY: y, graphWidth, graphHeight, kmPerPx, spacingPx: 0, footDays });
}

/** What the height source of a window is chosen from. */
export interface CampaignWindowSource {
  kmPerPx: number;
  focus: CampaignFocus;
  burgs: CampaignBurgs;
  rivers: CampaignRivers;
  gridSpacingPx: number;
  useSatellite: boolean;
}

/** The parts of the window mesh that follow from its height source. */
export type CampaignTerrainInput = Pick<
  CampaignBuildInput,
  | "heightAt"
  | "sampleStepKm"
  | "hillshade"
  | "footDays"
  | "maxSamplesPerSide"
  | "rings"
  | "waterAt"
  | "displayPoint"
  | "rivers"
  | "liftScale"
  | "drapeStepPx"
  | "skipGround"
>;

/** Heights of the campaign window: the real DEM on a georeferenced Earth map, the cells everywhere else. */
export class CampaignTerrain {
  /** Real-DEM sampler for the current map, keyed by seed and georef. Null = checked and refused. */
  localTerrain: { key: string; sampler: LocalTerrainSampler | null } | null = null;
  /** Region-only and prefecture-level samplers of the current map, by key. */
  readonly samplers = new Map<string, LocalTerrainSampler | null>();
  /** Key of the sampler being loaded, or empty. */
  loading = "";
  /** The last real-DEM field (snapped rivers, coast). */
  field: LocalTerrainField | null = null;
  /** Dev measurement of the last real-DEM window (pads, carved rivers, moved tokens). */
  fieldStats: LocalTerrainFieldStats | null = null;
  valleyStats: CellValleyStats | null = null;
  private readonly loadingKeys = new Set<string>();
  /** Window whose DEM levels were last requested, so one window asks once. */
  private levelsKey = "";

  constructor(
    private readonly view: ThreeDView,
    private readonly surface: TerrainSurface,
    private readonly erosion: TerrainErosion,
    private readonly tiles: CampaignTiles
  ) {}

  /**
   * Height source for the campaign window. A georeferenced Earth map reads the real DEM once the
   * raster has loaded and matched the stored heights; until then, and everywhere else, the cell
   * bilinear. See docs/plan/japan-local-war-terrain.md.
   */
  input(source: CampaignWindowSource): CampaignTerrainInput {
    const tuning = getLocalTerrainTuning();
    const geo = worldContext.options?.earthRegion;
    this.fieldStats = null;
    this.valleyStats = null;
    if (this.erosion.active) return this.erodedInput(source);
    if (!geo || tuning.source === "cells") return this.cellInput(source, tuning);
    // Field from tiles: the base is the region raster only, so japan-local/ is not read at all.
    // Decided by the tuning alone, so the prefecture manifests are never fetched in this mode.
    const fromTiles = tuning.source === "dem" && tuning.tiles.enabled && tuning.tiles.fieldSource === "tiles";
    const sampler = this.samplerFor(geo, !fromTiles);
    if (!sampler) return this.cellInput(source, tuning);
    return this.demInput(source, tuning, this.tiles.fieldSampler(sampler, tuning));
  }

  /** Ground of the real DEM: its own levels, the field fitted to the map's burgs and rivers, or the terrain tiles. */
  private demInput(
    { kmPerPx, focus, burgs, rivers, useSatellite }: CampaignWindowSource,
    tuning: LocalTerrainTuning,
    sampler: LocalTerrainSampler
  ): CampaignTerrainInput {
    const { campaign, options } = this.view;
    // `japanBin` reads only the region raster; `dem` asks for the level matching the local ground step.
    const dem = tuning.source === "dem";
    const outerStepKm = tuning.stepKm ?? 2;
    const contact = dem && campaign.contact;
    const exaggeration = tuning.exaggeration ?? heightScaleExaggeration(options.scale);
    const bounds = windowBounds(focus, kmPerPx, tuning);
    if (dem) this.loadLevels(sampler, bounds, `${focus.x}|${focus.y}|${tuning.footDays}`);
    // Rings finer than the finest installed level only add vertices (1 km / 500 m are distributed).
    const finestKm = sampler.levelSteps.length ? Math.min(...sampler.levelSteps) / 1000 : outerStepKm;
    const clampRings = (rings: { halfKm: number; stepKm: number }[]) =>
      rings.map(ring => ({ halfKm: ring.halfKm, stepKm: Math.max(ring.stepKm, finestKm) }));
    // Real rivers replace the FMG rivers in the window when they are baked.
    const realRivers =
      tuning.riverSource === "real" && sampler.realRivers.length
        ? sampler.realRivers.filter(river =>
            river.points.some(([x, y]) => x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY)
          )
        : null;
    // Valleys follow the FMG rivers where they are (docs/plan/fmg-cell-valleys.md): no snapping,
    // no narrow carve. Baked real rivers already lie in their valleys.
    const valleys = dem && tuning.valley.enabled && !realRivers;
    const field = dem
      ? createLocalTerrainField(sampler, {
          kmPerPx,
          bounds,
          burgs,
          rivers: realRivers ?? rivers,
          cellWaterAt: (x, y) => (worldContext.pack.cells.h[findCell(x, y)] ?? 20) < 20,
          burgPadKm: tuning.burgPadKm,
          riverCorridorM: tuning.riverCorridorM,
          riverMaxCarveM: valleys ? 0 : tuning.riverMaxCarveM,
          riverSnapKm: realRivers || valleys ? 0 : tuning.riverSnapKm
        })
      : null;
    if (field) this.fieldStats = field.stats;
    this.field = field;
    // With terrain tiles drawing the ground, lines and markers sit on the tiles' own heights.
    const tiles = dem && this.tiles.layer?.isLoaded() ? this.tiles.layer : undefined;
    if (tiles) this.tiles.dataVersion = tiles.dataVersion;
    const { graphWidth, graphHeight } = worldContext;
    const demMeters = (x: number, y: number, stepKm?: number) =>
      field
        ? field.metersAt(x, y, (stepKm ?? outerStepKm) * 1000)
        : sampler.metersAt(x, y, dem ? (stepKm ?? outerStepKm) * 1000 : undefined);
    const valleyField = valleys
      ? buildCampaignValleys(
          kmPerPx,
          bounds,
          rivers,
          (x, y) => demMeters(x, y, 0.25),
          tuning.valley,
          valleyTables().probeKm
        )
      : null;
    if (valleyField) this.valleyStats = valleyField.stats;
    // The tiles carve their own heights (every level of detail) with the same valleys.
    this.tiles.layer?.setHeightModifier(
      valleyField
        ? {
            key: `${focus.x}|${focus.y}|${tuning.footDays}|${JSON.stringify(tuning.valley)}|${kmPerPx}`,
            bounds: valleyField.boundsPx,
            at: (x, y, m) => Math.max(0.5, valleyField.carvePx(x, y, m))
          }
        : null
    );
    const fieldMeters = valleyField
      ? (x: number, y: number, stepKm?: number) => {
          const m = demMeters(x, y, stepKm);
          return m > 0.5 ? Math.max(0.5, valleyField.carvePx(x, y, m)) : m;
        }
      : demMeters;
    const meters = tiles
      ? (x: number, y: number, stepKm?: number) =>
          tiles.metersAt(x, y, graphWidth, graphHeight) ?? fieldMeters(x, y, stepKm)
      : fieldMeters;
    return {
      skipGround: Boolean(tiles),
      heightAt: (x, y, stepKm) => localMetersToWorldY(meters(x, y, stepKm), kmPerPx, exaggeration),
      sampleStepKm: outerStepKm,
      rings: clampRings(contact ? tuning.contact.rings : tuning.rings),
      maxSamplesPerSide: tuning.maxSamplesPerSide,
      hillshade: useSatellite ? false : tuning.hillshade,
      footDays: tuning.footDays,
      rivers: field?.rivers ?? realRivers ?? rivers,
      // CAMPAIGN_LINE_LIFT (0.75) becomes 15 m above the DEM; lines bend every 250 m with the ground.
      liftScale: localMetersToWorldY(15, kmPerPx, exaggeration) / CAMPAIGN_LINE_LIFT,
      drapeStepPx: kmPerPx > 0 ? 0.25 / kmPerPx : undefined,
      waterAt: field && tuning.demCoast ? field.waterAt : undefined,
      displayPoint: field && tuning.demCoast ? field.displayPoint : undefined
    };
  }

  /** Levels load per window: draw with what is loaded, then redraw once this window's levels arrive. */
  private loadLevels(sampler: LocalTerrainSampler, bounds: WindowBounds, key: string): void {
    if (sampler.pendingLevels(bounds) <= 0 || this.levelsKey === key) return;
    this.levelsKey = key;
    void sampler.ensureLevels(bounds).then(loaded => {
      if (loaded && this.windowOnShow()) this.view.redraw({ refreshTerrainTexture: false });
    });
  }

  private windowOnShow(): boolean {
    const { campaign, options, viewType } = this.view;
    return Boolean(campaign.focus && options.isOn && viewType === "viewMesh");
  }

  private erodedInput({ kmPerPx, rivers, useSatellite }: CampaignWindowSource): CampaignTerrainInput {
    const { erosionDetail } = this.view.options;
    const bakeStepPx = Math.max(worldContext.graphWidth, worldContext.graphHeight) / Math.max(1, erosionDetail);
    return {
      heightAt: (x: number, y: number) => this.surface.heightAt(x, y),
      rivers,
      sampleStepKm: kmPerPx > 0 ? bakeStepPx * kmPerPx : undefined,
      maxSamplesPerSide: Math.max(CAMPAIGN_MAX_SAMPLES_PER_SIDE, Math.min(erosionDetail, 512)),
      hillshade: !useSatellite,
      drapeStepPx: Math.max(bakeStepPx, 0.25)
    };
  }

  /**
   * Cell-bilinear ground with valleys carved along the FMG rivers in the window
   * (docs/plan/fmg-cell-valleys.md). The mesh height is linear in meters, so the valley is cut
   * in meters and scaled back.
   */
  private cellInput(
    { kmPerPx, focus, rivers, gridSpacingPx, useSatellite }: CampaignWindowSource,
    tuning: LocalTerrainTuning
  ): CampaignTerrainInput {
    const flat = { heightAt: (x: number, y: number) => this.surface.heightAt(x, y), rivers };
    const valley = tuning.valley;
    if (!valley.enabled || !(kmPerPx > 0)) return flat;
    const exponent = normalizeHeightExponent(mapSetting("heightExponent"));
    const worldPerMeter = this.view.options.scale / 82 ** exponent;
    if (!(worldPerMeter > 0)) return flat;
    const bounds = windowBounds(focus, kmPerPx, tuning);
    const groundM = (x: number, y: number) => this.surface.heightAt(x, y) / worldPerMeter;
    const field = buildCampaignValleys(kmPerPx, bounds, rivers, groundM, valley, gridSpacingPx * kmPerPx);
    this.valleyStats = field.stats;
    return {
      heightAt: (x, y) => field.metersPx(x, y) * worldPerMeter,
      rivers,
      // A valley is a few km wide: sample the window like the DEM ground, and shade it so it reads.
      // Twice the DEM step: the cell ground has no detail of its own between valleys.
      sampleStepKm: (tuning.stepKm ?? 1) * 2,
      rings: tuning.rings.map(ring => ({ halfKm: ring.halfKm, stepKm: Math.max(0.5, ring.stepKm * 2) })),
      maxSamplesPerSide: tuning.maxSamplesPerSide,
      hillshade: useSatellite ? false : tuning.hillshade,
      // Lines bend with the valley walls instead of cutting under them.
      drapeStepPx: 0.25 / kmPerPx
    };
  }

  private samplerFor(geo: EarthGeoref, prefectureLevels = true): LocalTerrainSampler | null {
    const key = `${worldContext.seed}|${geo.id}|${worldContext.graphWidth}x${worldContext.graphHeight}|${prefectureLevels ? "levels" : "region"}`;
    const cached = this.samplers.get(key);
    if (cached !== undefined) {
      this.localTerrain = { key, sampler: cached };
      return cached;
    }
    if (this.loadingKeys.has(key)) return null;
    this.loadingKeys.add(key);
    this.loading = key;
    void createLocalTerrainSampler(
      geo,
      worldContext.grid,
      worldContext.graphWidth,
      worldContext.graphHeight,
      mapSetting("heightExponent"),
      { prefectureLevels }
    )
      .catch(error => {
        console.warn("Local terrain DEM unavailable", error);
        return null;
      })
      .then(sampler => {
        this.loadingKeys.delete(key);
        if (this.loading === key) this.loading = "";
        // One map at a time: drop samplers of another seed or size.
        const prefix = key.slice(0, key.lastIndexOf("|"));
        for (const other of [...this.samplers.keys()]) if (!other.startsWith(`${prefix}|`)) this.samplers.delete(other);
        this.samplers.set(key, sampler);
        this.localTerrain = { key, sampler };
        if (sampler && this.windowOnShow()) {
          this.view.campaign.cameraDirty = true;
          this.view.redraw({ refreshTerrainTexture: false });
        }
      });
    return null;
  }
}
