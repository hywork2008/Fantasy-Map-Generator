import * as THREE from "three";
import { worldContext } from "@/context/worldContext";
import { getEarthRegion } from "@/data/earthRegions";
import { findCell } from "@/services/worldCellLookup";
import { mapSetting } from "@/simulation/mapOptions";
import { kmPerMapPixel } from "../../campaignWindow";
import {
  getLocalTerrainTuning,
  heightScaleExaggeration,
  type LocalTerrainSampler,
  localMetersToWorldY
} from "../../localTerrainSampler";
import { TerrainTileLayer } from "../../terrainTiles/terrainTileLayer";
import { ALPINE_TILE_PALETTE, JAPAN_TILE_PALETTE } from "../../terrainTiles/tileMesh";
import { createTileTerrainSampler } from "../../terrainTiles/tileTerrainSampler";
import type { ThreeDView } from "../threeDView";

interface StateColors {
  key: string;
  at: (x: number, y: number) => readonly [number, number, number] | null;
}

/** Quadtree DEM tiles in place of the window ground (`tiles.enabled` tuning, regions with a tile pyramid). */
export class CampaignTiles {
  layer: TerrainTileLayer | undefined;
  /** Tile data the lines and markers on show were built from. */
  dataVersion = -1;
  cachedFieldSampler: { layer: TerrainTileLayer; base: LocalTerrainSampler; sampler: LocalTerrainSampler } | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private stateColorCache: StateColors | undefined;

  constructor(private readonly view: ThreeDView) {}

  /**
   * Creates or drops the tile layer for the current tuning; true while it replaces the ground.
   * The window ground stays visible until the tile index has loaded (or if it never does).
   */
  sync(): boolean {
    const regionId = worldContext.options?.earthRegion?.id;
    const tileDir = regionId ? getEarthRegion(regionId)?.localTerrain?.tileDir : undefined;
    const regionPalette = regionId ? getEarthRegion(regionId)?.localTerrain?.palette : undefined;
    const enabled = getLocalTerrainTuning().tiles.enabled && getLocalTerrainTuning().source === "dem" && tileDir;
    if (!enabled || !this.view.scene) {
      this.dispose();
      return false;
    }
    // Another region's pyramid: start over.
    if (this.layer && this.layer.directory !== tileDir) this.dispose();
    if (!this.layer) {
      const layer = new TerrainTileLayer(
        () => {
          this.view.render();
          this.refreshLines();
        },
        tileDir,
        regionPalette === "alpine" ? ALPINE_TILE_PALETTE : JAPAN_TILE_PALETTE
      );
      this.layer = layer;
      void layer.ready.then(ok => {
        if (ok && this.layer === layer) {
          if (this.view.mesh?.name === "campaign-ground") this.view.mesh.visible = false;
          this.update();
          this.view.render();
        }
      });
    }
    if (this.layer.group.parent !== this.view.scene) this.view.scene.add(this.layer.group);
    this.update();
    return this.layer.isLoaded();
  }

  /**
   * Lines and markers take their heights from the tiles loaded when the window was built. Once
   * loading settles with newer heights, rebuild them (no ground: the tiles draw it).
   */
  private refreshLines(): void {
    const layer = this.layer;
    if (!layer || !this.view.campaign.focus || layer.getStats().pendingBuilds > 0) return;
    if (layer.dataVersion === this.dataVersion) return;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      if (this.layer === layer && layer.dataVersion !== this.dataVersion && this.view.campaign.focus)
        this.view.redraw({ refreshTerrainTexture: false });
    }, 400);
  }

  /** `tiles.fieldSource: "tiles"` reads the field heights from the loaded tile layer. */
  fieldSampler(base: LocalTerrainSampler, tuning: ReturnType<typeof getLocalTerrainTuning>): LocalTerrainSampler {
    const layer = this.layer;
    if (tuning.tiles.fieldSource !== "tiles" || !tuning.tiles.enabled || !layer?.isLoaded()) return base;
    const cached = this.cachedFieldSampler;
    if (cached?.layer === layer && cached.base === base) return cached.sampler;
    const sampler = createTileTerrainSampler(layer, base, worldContext.graphWidth, worldContext.graphHeight);
    this.cachedFieldSampler = { layer, base, sampler };
    return sampler;
  }

  update(): void {
    const layer = this.layer;
    const { camera } = this.view;
    if (!layer || !camera) return;
    const tuning = getLocalTerrainTuning();
    const kmPerPx = kmPerMapPixel(worldContext.distanceScale, mapSetting("distanceUnit") || "km");
    const exaggeration = tuning.exaggeration ?? heightScaleExaggeration(this.view.options.scale);
    const canvas = this.view.Renderer?.domElement;
    layer.update(camera, canvas instanceof HTMLCanvasElement ? canvas.clientHeight || canvas.height : 800, {
      graphWidth: worldContext.graphWidth,
      graphHeight: worldContext.graphHeight,
      worldYPerMeter: localMetersToWorldY(1, kmPerPx, exaggeration),
      exaggeration,
      maxScreenErrorPx: tuning.tiles.maxScreenErrorPx,
      maxTiles: tuning.tiles.maxTiles,
      maxZoom: tuning.tiles.maxZoom,
      wireframe: Boolean(this.view.options.wireframe),
      focus: this.view.campaign.focus,
      farKm: tuning.tiles.farKm,
      farZoom: tuning.tiles.farZoom,
      prefectures: tuning.tiles.prefectures,
      mapColor: tuning.tiles.mapColors === "states" ? this.stateColors() : null
    });
  }

  /** State colours on a coarse map-pixel grid for the tile overlay (`tiles.mapColors`). */
  private stateColors(): StateColors {
    const { pack, graphWidth, graphHeight } = worldContext;
    const states = pack.states ?? [];
    const key = `states|${graphWidth}|${graphHeight}|${pack.cells.i.length}|${states.map(s => s?.color ?? "").join(",")}`;
    if (this.stateColorCache?.key === key) return this.stateColorCache;
    const step = 2;
    const width = Math.ceil(graphWidth / step);
    const height = Math.ceil(graphHeight / step);
    const grid = new Uint16Array(width * height);
    for (let j = 0; j < height; j++)
      for (let i = 0; i < width; i++) grid[j * width + i] = pack.cells.state[findCell(i * step, j * step)] ?? 0;
    const palette = states.map(state => {
      if (!state?.i || state.removed || !state.color?.startsWith("#")) return null;
      const color = new THREE.Color(state.color);
      return [color.r, color.g, color.b] as const;
    });
    const cache = {
      key,
      at: (x: number, y: number) => {
        const i = Math.min(width - 1, Math.max(0, Math.round(x / step)));
        const j = Math.min(height - 1, Math.max(0, Math.round(y / step)));
        return palette[grid[j * width + i]] ?? null;
      }
    };
    this.stateColorCache = cache;
    return cache;
  }

  dispose(): void {
    clearTimeout(this.refreshTimer);
    this.layer?.dispose();
    this.layer = undefined;
  }
}
