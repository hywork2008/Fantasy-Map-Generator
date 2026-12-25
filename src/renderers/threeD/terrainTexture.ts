import * as THREE from "three";
import { worldContext } from "@/context/worldContext";
import { getMapURL } from "@/io/export";
import { layerIsOn } from "@/runtime/layerVisibility";
import { generateSatelliteTexture } from "../draw-satellite-texture";
import type * as ErosionBake from "../erosion-bake";
import type { TerrainErosion } from "./terrainErosion";
import { campaignMeshEnabled, isSatelliteTerrainMode, type ThreeDView } from "./threeDView";

/** The 2D map as the terrain's bitmap, or null when no canvas is available. */
export async function captureTerrainTexture(view: ThreeDView): Promise<THREE.CanvasTexture | null> {
  // Same SVG-snapshot texture source viewGlobe already uses (globe.ts), rather
  // than a deck.gl offscreen bake: without a live on-screen Deck to copy pixels from (i.e. the
  // user is in "svg" 2D render mode, not "webglHybrid"), the deck.gl offscreen-device path had
  // no choice but to construct its own raw WebGL2 context and hand it to a fresh Deck instance
  // via the `gl:` prop — bypassing Deck's own device setup. That produced land colors ~15%
  // darker than the true SVG fill (confirmed empirically: identical CPU-side fillColor input,
  // wrong GPU output, reproducing with or without the mask extension in the render). Going
  // through the browser's native SVG rasterization instead sidesteps that path entirely and is
  // pixel-correct by construction, matching what viewGlobe already relies on.
  // Map Labels bake flat into the terrain bitmap when the Labels layer is on (independent of
  // Options3d "Show 3D labels", which adds floating sprites). Icons stay out of the bake —
  // viewMesh draws low-poly 3D icons instead. Routes are floating 3D lines.
  const labelsLayerOn = layerIsOn("toggleLabels");
  const mapUrl = await getMapURL("mesh", {
    fullMap: true,
    // Labels layer → flat terrain texture. Independent of Options3d "Show 3D labels" sprites.
    noLabels: !labelsLayerOn,
    // Icons stay as low-poly 3D meshes (never bake SVG icons into the terrain bitmap).
    noIcons: true,
    noRoutes: true,
    noScaleBar: true
  });
  // Floor resolution so a stale store value of 1 does not produce a 1×1 blank texture.
  const maxDimension = Math.max(512, Math.min(view.options.resolutionScale || 2048, 8192));
  const aspect = worldContext.graphWidth / worldContext.graphHeight;
  const width = aspect >= 1 ? maxDimension : Math.round(maxDimension * aspect);
  const height = aspect >= 1 ? Math.round(maxDimension / aspect) : maxDimension;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      // Opaque backdrop so any residual transparent SVG pixels do not composite with the
      // WebGPU clear colour (black) and read as a nightscape-like void.
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve();
    };
    img.onerror = () => reject(new Error("Failed to load mesh texture SVG"));
    img.src = mapUrl;
  });

  // No explicit colorSpace tag here, matching the CanvasTexture of globe.ts — both
  // now source from the same getMapURL SVG rasterization, and tagging this one SRGBColorSpace
  // while leaving the globe's at the default caused the two to decode differently and rendered
  // the mesh view's terrain noticeably darker than the globe/standard SVG view.
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  if (view.Renderer) texture.anisotropy = view.Renderer.getMaxAnisotropy();
  return texture;
}

/** The satellite ground drawn from an erosion bake; null when there is no bake or the drawing fails. */
export async function createSatelliteTexture(
  { options, Renderer }: ThreeDView,
  bake: ErosionBake.ErosionBakeResult | null
): Promise<THREE.Texture | null> {
  if (!bake) return null;
  return generateSatelliteTexture(Renderer!, bake, {
    scale: options.scale,
    maxOutput: Math.max(512, Math.min(options.resolutionScale, 8192))
  });
}

/** Replaces the bitmap of the terrain on show after a layer change, without rebuilding the mesh. */
export class TerrainTexture {
  // A full map texture is rendered by a short-lived deck.gl instance. Keep at most one such
  // render in flight: rapidly enabling several layers must resolve to one final bitmap, rather
  // than competing GPU renders that can temporarily exhaust the shared WebGL resources.
  private inFlight = false;
  private queued = false;
  // Layer changes can arrive while the initial full-map bitmap is still rendering and before
  // `material` exists. Preserve the latest request rather than silently losing it.
  private pending = false;
  private retryTimer: number | null = null;
  private retryCount = 0;

  constructor(
    private readonly view: ThreeDView,
    private readonly erosion: TerrainErosion
  ) {}

  request(): void {
    if (!this.view.material || !this.view.Renderer) return;
    this.queued = true;
    if (!this.inFlight) void this.flush();
  }

  /** Requests a new bitmap now, or once the first mesh stands. */
  requestWhenReady(): void {
    if (this.view.material && this.view.Renderer) this.request();
    else this.pending = true;
  }

  /** Makes the request that arrived while the mesh was built. */
  requestPending(): void {
    if (!this.pending) return;
    this.pending = false;
    this.request();
  }

  private async flush(): Promise<void> {
    const { view } = this;
    this.inFlight = true;
    try {
      while (this.queued) {
        this.queued = false;
        if (!view.material || !view.Renderer || !view.options.isOn || view.options.sceneOnly) continue;
        if (campaignMeshEnabled(view)) continue;

        if (isSatelliteTerrainMode(view.options)) {
          const satelliteTexture = await createSatelliteTexture(view, this.erosion.data);
          if (satelliteTexture && view.material) {
            view.material.map = satelliteTexture;
            view.render();
          }
          // Satellite mode deliberately never falls back to a composited Deck bitmap.
          continue;
        }

        const material = view.material;
        const nextTexture = await captureTerrainTexture(view);
        // Keep the visible bitmap until the last requested deck.gl frame is ready. Any frame made
        // obsolete while it was rendering is discarded without touching the terrain material.
        if (
          view.material !== material ||
          !view.options.isOn ||
          view.options.sceneOnly ||
          this.queued ||
          campaignMeshEnabled(view)
        ) {
          nextTexture?.dispose();
          continue;
        }
        if (!nextTexture) {
          this.retry(material);
          continue;
        }

        const previousTexture = view.texture;
        view.texture = nextTexture;
        // CanvasTexture normally marks itself dirty in its constructor, but this canvas is fed
        // by a separate WebGL renderer. Mark it explicitly so Three uploads the replacement
        // bitmap even when the preceding texture used the same dimensions.
        nextTexture.needsUpdate = true;
        view.material.map = nextTexture;
        view.material.transparent = false;
        view.material.depthWrite = true;
        view.material.needsUpdate = true;
        previousTexture?.dispose();
        this.retryCount = 0;
        view.render();
      }
    } finally {
      this.inFlight = false;
      // A layer toggle may land after the `while` condition observed an empty queue but before
      // the in-flight flag is cleared. Start one more pass so that final request is never lost.
      if (this.queued) void this.flush();
    }
  }

  private retry(material: THREE.Material): void {
    const { view } = this;
    if (this.retryTimer !== null || this.retryCount >= 2) return;
    this.retryCount++;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      if (view.material !== material || !view.options.isOn || view.options.sceneOnly) return;
      this.request();
    }, 180);
  }

  /** Drops every request; a capture in flight finds the view closed. */
  reset(): void {
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retryCount = 0;
    this.queued = false;
    this.pending = false;
  }
}
