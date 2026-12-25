import * as THREE from "three";
import type { MapControls } from "three/examples/jsm/controls/MapControls.js";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { type MeshLambertNodeMaterial, WebGPURenderer } from "three/webgpu";
import type { CampaignFocus } from "../campaignMesh";
import type { ThreeDOptions } from "./options";

export interface MeshRebuildOptions {
  /** Re-render the 2D map bitmap before rebuilding the 3D geometry. */
  refreshTerrainTexture: boolean;
  /** Keep scene overlays at their previous heights while a terrain-only change is processed. */
  preserveTerrainOverlays: boolean;
  /** Drives the 3D options lock while the latest erosion request is running. */
  erosionBuild: boolean;
}

/** The week-of-march window shown in place of the whole world. */
export interface CampaignViewState {
  /** The clicked map point; null shows the whole world. */
  focus: CampaignFocus | null;
  /** The next window places the camera itself. */
  cameraDirty: boolean;
  /** Camera is near the ground: the window carries the contact rings (100 m). */
  contact: boolean;
}

/** What the parts of the 3D view share: the scene on show, its terrain, and the ways to draw it again. */
export interface ThreeDView {
  readonly options: ThreeDOptions;
  readonly campaign: CampaignViewState;
  /** `viewMesh`, `viewGlobe` or `heightmap3DView`. */
  readonly viewType: string;
  readonly Renderer: WebGPURenderer | undefined;
  readonly scene: THREE.Scene | undefined;
  readonly camera: THREE.PerspectiveCamera | undefined;
  readonly controls: MapControls | OrbitControls | undefined;
  /** The terrain on show; the mesh may hold a subdivided copy of `geometry`. */
  mesh: THREE.Mesh | undefined;
  geometry: THREE.BufferGeometry | undefined;
  material: MeshLambertNodeMaterial | THREE.MeshBasicMaterial | undefined;
  texture: THREE.Texture | undefined;
  render(): void;
  redraw(options?: Partial<MeshRebuildOptions>): void;
}

/** Opaque 8-bit output. The default half-float target exists for HDR, and this view does not tone-map. */
export function createMapWebGPURenderer(canvas: HTMLCanvasElement): WebGPURenderer {
  return new WebGPURenderer({
    canvas,
    antialias: true,
    alpha: false,
    outputBufferType: THREE.UnsignedByteType
  });
}

/** Satellite terrain uses a dedicated texture and suspends Deck; Three.js scene overlays still remain available. */
export function isSatelliteTerrainMode(options: Readonly<ThreeDOptions>): boolean {
  return Boolean(options.satellite && !options.isGlobe && !options.wireframe && !options.sceneOnly);
}

export function campaignMeshEnabled({ campaign, options, viewType }: ThreeDView): boolean {
  return viewType === "viewMesh" && campaign.focus !== null && options.isGlobe !== true;
}

/**
 * Takes the terrain mesh out of the scene and disposes what only the mesh holds: the subdivided
 * copy of `view.geometry`, and a material left on screen by a superseded rebuild that kept the
 * overlays. `view.geometry`, `view.material` and `keepMaterial` stay with their callers.
 */
export function removeTerrainMesh(view: ThreeDView, keepMaterial?: THREE.Material): void {
  const mesh = view.mesh;
  if (!mesh) return;
  view.scene?.remove(mesh);
  if (mesh.geometry !== view.geometry) mesh.geometry.dispose();
  const material = mesh.material as THREE.Material;
  if (material !== view.material && material !== keepMaterial) material.dispose();
}
