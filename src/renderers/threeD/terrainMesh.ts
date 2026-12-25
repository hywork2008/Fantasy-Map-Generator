import * as THREE from "three";
import { MeshLambertNodeMaterial } from "three/webgpu";
import { generateRiverFlowTexture } from "../draw-satellite-texture";
import type { CampaignScene } from "./campaign/campaignScene";
import type { SceneLabels } from "./sceneLabels";
import type { SurroundingWater } from "./surroundingWater";
import type { TerrainErosion } from "./terrainErosion";
import { createCellGeometry, createErodedGeometry, subdivided } from "./terrainGeometry";
import type { TerrainOverlays } from "./terrainOverlays";
import type { TerrainSurface } from "./terrainSurface";
import { captureTerrainTexture, createSatelliteTexture, type TerrainTexture } from "./terrainTexture";
import {
  campaignMeshEnabled,
  isSatelliteTerrainMode,
  type MeshRebuildOptions,
  removeTerrainMesh,
  type ThreeDView
} from "./threeDView";
import type { WaterAnimation } from "./waterAnimation";

/** The parts of the view a new terrain mesh touches. */
export interface TerrainMeshParts {
  campaign: CampaignScene;
  erosion: TerrainErosion;
  labels: SceneLabels;
  overlays: TerrainOverlays;
  surface: TerrainSurface;
  surroundings: SurroundingWater;
  texture: TerrainTexture;
  waterAnimation: WaterAnimation;
}

/** Builds the terrain on show: the whole world, or the campaign window. */
export class TerrainMeshBuilder {
  // Mesh creation waits on a Deck full-map capture. Multiple controls can be used while that
  // capture is pending, so serialize builds and let only the newest request commit a scene.
  private requestId = 0;
  private queue: Promise<void> = Promise.resolve();
  private erosionPending = false;

  constructor(
    private readonly view: ThreeDView,
    private readonly parts: TerrainMeshParts
  ) {}

  get erosionBuildPending(): boolean {
    return this.erosionPending;
  }

  setErosionBuildPending(pending: boolean): void {
    if (this.erosionPending === pending) return;
    this.erosionPending = pending;
    document.dispatchEvent(new CustomEvent<boolean>("fmg:3d-erosion-build-state", { detail: pending }));
  }

  request(options: MeshRebuildOptions): void {
    const requestId = ++this.requestId;
    const isCurrent = () => {
      const { isGlobe, isOn } = this.view.options;
      return isOn === true && isGlobe !== true && requestId === this.requestId;
    };
    const build = async (): Promise<void> => {
      if (!isCurrent()) return;
      try {
        // Let React paint the disabled erosion controls before a GPU readback / CPU terrain pass
        // can monopolize the main thread. The current request is checked again after that frame.
        if (options.erosionBuild) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        if (!isCurrent()) return;
        this.parts.waterAnimation.stop();
        this.parts.surface.refreshCells();
        if (campaignMeshEnabled(this.view)) await this.parts.campaign.build(isCurrent);
        else await this.buildWorld(options, isCurrent);
      } finally {
        if (options.erosionBuild && requestId === this.requestId) this.setErosionBuildPending(false);
      }
    };

    this.queue = this.queue.then(build, build).catch(error => {
      console.error("3D mesh rebuild failed:", error);
    });
  }

  /** An in-flight terrain texture capture cannot be cancelled, but it must never attach its
   * result to a renderer that has already been stopped. */
  cancel(): void {
    this.requestId++;
    this.setErosionBuildPending(false);
  }

  private async buildWorld(
    { refreshTerrainTexture, preserveTerrainOverlays }: MeshRebuildOptions,
    isCurrent: () => boolean
  ): Promise<void> {
    const { view } = this;
    const { options } = view;
    const { campaign, erosion, labels, overlays, surface, surroundings, texture, waterAnimation } = this.parts;
    campaign.clear();

    const { sceneOnly } = options;
    const useSatellite = isSatelliteTerrainMode(options);
    const usesTerrainTexture = !options.wireframe && !useSatellite && !sceneOnly;
    let nextTexture: THREE.CanvasTexture | undefined;
    if (usesTerrainTexture && (refreshTerrainTexture || !view.texture)) {
      nextTexture = (await captureTerrainTexture(view)) ?? undefined;
      if (!isCurrent()) {
        nextTexture?.dispose();
        return;
      }
    }

    const previousTexture = view.texture;
    const previousMaterial = view.material;
    if (nextTexture) view.texture = nextTexture;
    else if (useSatellite || sceneOnly) view.texture = undefined;
    const disposePrevious = (): void => {
      previousMaterial?.dispose();
      if (previousTexture !== view.texture) previousTexture?.dispose();
    };

    // A terrain-only erosion rebuild keeps the previous mesh on-screen while the bake runs.
    // Its material and texture must stay alive until the replacement mesh is committed below.
    if (!preserveTerrainOverlays) disposePrevious();
    const material = createWorldMaterial(useSatellite);
    view.material = material;
    if (options.wireframe) material.wireframe = true;
    else if (usesTerrainTexture) {
      material.map = view.texture ?? null;
      material.transparent = false;
      material.depthWrite = true;
    }

    if (!(await erosion.bake(useSatellite, isCurrent))) return;

    view.geometry?.dispose();
    removeTerrainMesh(view, previousMaterial);
    if (preserveTerrainOverlays) disposePrevious();

    const geometry = erosion.active
      ? createErodedGeometry(surface, options.erosionDetail)
      : createCellGeometry(surface);
    view.geometry = geometry;
    const mesh = new THREE.Mesh(!erosion.active && options.subdivide ? subdivided(geometry) : geometry, material);
    view.mesh = mesh;

    if (useSatellite) {
      const satelliteTexture = await createSatelliteTexture(view, erosion.data);
      if (satelliteTexture) {
        material.map = satelliteTexture;
        waterAnimation.apply(material as MeshLambertNodeMaterial, generateRiverFlowTexture());
        waterAnimation.start();
      } else
        console.warn("Satellite terrain texture generation failed; rendering the height mesh without a map texture");
    }

    mesh.rotation.x = -Math.PI / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = !sceneOnly;
    view.scene!.add(mesh);
    surroundings.setVisible(!sceneOnly);
    mesh.updateMatrixWorld();
    if (!preserveTerrainOverlays) overlays.schedule();
    view.render();

    // If the user changed a layer while the capture above awaited its first deck.gl frame,
    // the initial bitmap can reflect the old layer state. Immediately request one fresh bitmap
    // now that a material exists; TerrainTexture coalesces further rapid toggles.
    texture.requestPending();

    if (!preserveTerrainOverlays && options.labels3d && !useSatellite) {
      labels.create();
      view.render();
    }
  }
}

/**
 * The map texture is already composited by deck.gl. Lighting it again makes overlapping,
 * semi-transparent layers clip to white, so preserve its 2D colours with an unlit material.
 * Satellite terrain remains lit because its procedural texture intentionally includes relief.
 * The satellite branch needs a Node material (MeshLambertNodeMaterial) rather than the classic
 * MeshLambertMaterial: WaterAnimation drives its colorNode, and onBeforeCompile-style
 * GLSL patching has no equivalent in the WebGPURenderer node-material pipeline.
 */
function createWorldMaterial(useSatellite: boolean): MeshLambertNodeMaterial | THREE.MeshBasicMaterial {
  return useSatellite ? new MeshLambertNodeMaterial() : new THREE.MeshBasicMaterial();
}
