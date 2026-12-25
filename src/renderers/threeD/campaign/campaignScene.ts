import * as THREE from "three";
import { MeshLambertNodeMaterial } from "three/webgpu";
import { worldContext } from "@/context/worldContext";
import { mapSetting } from "@/simulation/mapOptions";
import {
  buildCampaignMesh,
  type CampaignBuildInput,
  type CampaignFocus,
  type CampaignMarker,
  type CampaignPolyline,
  campaignGridSpacingPx
} from "../../campaignMesh";
import { kmPerMapPixel } from "../../campaignWindow";
import { generateRiverFlowTexture } from "../../draw-satellite-texture";
import { getLocalTerrainTuning } from "../../localTerrainSampler";
import type { SceneLabels } from "../sceneLabels";
import type { SurroundingWater } from "../surroundingWater";
import type { TerrainErosion } from "../terrainErosion";
import type { TerrainOverlays } from "../terrainOverlays";
import { createSatelliteTexture } from "../terrainTexture";
import { createTextLabel } from "../textLabel";
import { campaignMeshEnabled, isSatelliteTerrainMode, removeTerrainMesh, type ThreeDView } from "../threeDView";
import type { WaterAnimation } from "../waterAnimation";
import { campaignBurgs, campaignCells, campaignRivers, campaignRoutes, campaignStates } from "./campaignSources";
import type { CampaignTerrain } from "./campaignTerrain";
import type { CampaignTiles } from "./campaignTiles";

type BuiltCampaign = ReturnType<typeof buildCampaignMesh>;

/** The parts of the view the campaign window replaces or uses. */
export interface CampaignSceneParts {
  erosion: TerrainErosion;
  labels: SceneLabels;
  overlays: TerrainOverlays;
  surroundings: SurroundingWater;
  terrain: CampaignTerrain;
  tiles: CampaignTiles;
  waterAnimation: WaterAnimation;
}

/** The week-of-march window: its ground, cell borders, and the rivers, routes, regiments, and burgs inside it. */
export class CampaignScene {
  private group: THREE.Group | undefined;
  private contactTimer: ReturnType<typeof setTimeout> | undefined;
  /** Marker shapes shared by every window. */
  private markerShapes: { sphere: THREE.SphereGeometry; diamond: THREE.OctahedronGeometry } | undefined;

  constructor(
    private readonly view: ThreeDView,
    private readonly parts: CampaignSceneParts
  ) {}

  /** Replaces the terrain on show by the window. No deck.gl capture. */
  async build(isCurrent: () => boolean): Promise<void> {
    const { view } = this;
    const { campaign, options, scene } = view;
    const { erosion, surroundings, tiles, waterAnimation } = this.parts;
    if (!scene || !campaign.focus) return;
    const { sceneOnly } = options;
    const useSatellite = isSatelliteTerrainMode(options);
    const wanted = () => isCurrent() && campaignMeshEnabled(view);

    if (!(await erosion.bake(useSatellite, isCurrent)) || !wanted()) return;
    let satelliteTexture: THREE.Texture | null = null;
    if (useSatellite && erosion.data) {
      satelliteTexture = await createSatelliteTexture(view, erosion.data);
      if (!wanted()) return;
      if (!satelliteTexture) {
        console.warn("Satellite terrain texture generation failed; rendering the campaign mesh with vertex colors");
      }
    }

    this.removePreviousTerrain();
    surroundings.setVisible(false);
    // Real-DEM terrain tiles use their own vertex-colored heights; yield to the window mesh
    // when the user explicitly requests eroded terrain or the satellite texture.
    const disableTiles = erosion.active || Boolean(satelliteTexture);
    if (disableTiles) tiles.dispose();

    const source = this.buildInput(campaign.focus, Boolean(satelliteTexture));
    const built = buildCampaignMesh(source);
    const mesh = this.addGround(scene, built, satelliteTexture);
    mesh.visible = !sceneOnly;
    if (satelliteTexture) waterAnimation.start();
    this.addWindowObjects(scene, built, source.packSpacingPx > 0 ? source.packSpacingPx : 1);

    this.applyCamera(built.camera);
    if (!disableTiles && tiles.sync()) mesh.visible = false;
    this.scaleMarkers();
    this.markCanvas(built.ground.vertexCount);
    view.render();
  }

  private removePreviousTerrain(): void {
    const { view } = this;
    const { labels, overlays } = this.parts;
    this.disposeGroup();
    labels.dispose();
    overlays.clear();
    removeTerrainMesh(view);
    view.mesh = undefined;
    view.texture?.dispose();
    view.texture = undefined;
    view.material?.dispose();
    view.material = undefined;
    view.geometry?.dispose();
    view.geometry = undefined;
  }

  private buildInput(focus: CampaignFocus, useSatellite: boolean): CampaignBuildInput {
    const { graphWidth, graphHeight, grid, pack } = worldContext;
    const kmPerPx = kmPerMapPixel(worldContext.distanceScale, mapSetting("distanceUnit") || "km");
    const gridSpacingPx = campaignGridSpacingPx(graphWidth, graphHeight, grid?.cellsX ?? 0, grid?.cellsY ?? 0);
    const cellCount = pack.cells?.i?.length ?? 0;
    const burgs = campaignBurgs();
    return {
      centerX: focus.x,
      centerY: focus.y,
      focusCellId: focus.cellId,
      graphWidth,
      graphHeight,
      kmPerPx,
      gridSpacingPx,
      packSpacingPx: cellCount > 0 ? Math.sqrt((graphWidth * graphHeight) / cellCount) : gridSpacingPx,
      ...this.parts.terrain.input({ kmPerPx, focus, burgs, rivers: campaignRivers(), gridSpacingPx, useSatellite }),
      waterColor: this.view.options.waterColor,
      cells: campaignCells(),
      routes: campaignRoutes(),
      ...campaignStates(),
      burgs
    };
  }

  private addGround(scene: THREE.Scene, { ground }: BuiltCampaign, satelliteTexture: THREE.Texture | null): THREE.Mesh {
    const { view } = this;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(ground.positions, 3));
    if (!satelliteTexture) geometry.setAttribute("color", new THREE.BufferAttribute(ground.colors, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(ground.uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(ground.indices, 1));
    geometry.computeVertexNormals();
    view.geometry = geometry;
    if (satelliteTexture) {
      const material = new MeshLambertNodeMaterial();
      material.map = satelliteTexture;
      this.parts.waterAnimation.apply(material, generateRiverFlowTexture());
      view.material = material;
    } else
      view.material = new THREE.MeshBasicMaterial({
        vertexColors: true,
        wireframe: Boolean(view.options.wireframe)
      });

    const mesh = new THREE.Mesh(geometry, view.material);
    mesh.name = "campaign-ground";
    if (satelliteTexture) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    view.mesh = mesh;
    scene.add(mesh);
    mesh.updateMatrixWorld();
    return mesh;
  }

  private addWindowObjects(scene: THREE.Scene, { polylines, markers }: BuiltCampaign, spacing: number): void {
    const group = new THREE.Group();
    group.name = "campaign-window";
    scene.add(group);
    this.group = group;
    this.markerShapes ??= {
      sphere: new THREE.SphereGeometry(1, 10, 8),
      diamond: new THREE.OctahedronGeometry(1, 0)
    };
    const { sphere, diamond } = this.markerShapes;
    const radius = Math.max(spacing * 0.12, 0.35);

    for (const line of polylines) group.add(createLine(line));
    for (const marker of markers) {
      group.add(createMarker(marker, marker.kind === "regiment" ? diamond : sphere, radius));
      if (marker.kind === "burg" && marker.name) this.addBurgLabel(marker.name, marker.position, spacing);
    }
  }

  private addBurgLabel(text: string, position: CampaignMarker["position"], spacing: number): void {
    const sprite = createTextLabel({
      text,
      font: "Almendra SC",
      size: 14,
      color: "#24180f",
      quality: 8,
      anisotropy: this.view.Renderer!.getMaxAnisotropy()
    });
    const width = Math.max(spacing * 0.9, 1.5);
    const aspect = sprite.scale.y / Math.max(sprite.scale.x, 1e-6);
    sprite.scale.set(width, width * aspect, 1);
    sprite.center.set(0.5, 0);
    sprite.position.set(position[0], position[1], position[2]);
    sprite.renderOrder = 3;
    sprite.size = width;
    sprite.userData.baseWidth = width;
    sprite.userData.aspect = aspect;
    this.parts.labels.add(sprite);
  }

  /** Follows a camera move. */
  onCameraMove(): void {
    this.scaleMarkers();
    this.updateContact();
    this.parts.tiles.update();
  }

  private applyCamera(frame: BuiltCampaign["camera"]): void {
    const { camera, campaign, controls } = this.view;
    if (!camera || !controls || !campaign.cameraDirty) return;
    campaign.cameraDirty = false;
    controls.target.set(frame.target[0], frame.target[1], frame.target[2]);
    camera.position.set(frame.position[0], frame.position[1], frame.position[2]);
    controls.minDistance = frame.minDistance;
    controls.maxDistance = frame.maxDistance;
    camera.near = 0.1;
    camera.far = Math.max(2000, frame.maxDistance * 4);
    camera.updateProjectionMatrix();
    controls.update();
  }

  /**
   * Contact mode follows the camera: closer than `enterKm` to the target rebuilds the window
   * with the 100 m ring, farther than `leaveKm` drops it. Debounced so a zoom gesture rebuilds once.
   */
  private updateContact(): void {
    const { camera, campaign, controls, viewType } = this.view;
    if (!campaign.focus || !camera || !controls || viewType !== "viewMesh") return;
    const tuning = getLocalTerrainTuning();
    if (tuning.source !== "dem" || !worldContext.options?.earthRegion) return;
    // Tiles refine with the camera; rebuilding the window for contact would only redo the lines.
    if (this.parts.tiles.layer?.isLoaded()) return;
    const kmPerPx = kmPerMapPixel(worldContext.distanceScale, mapSetting("distanceUnit") || "km");
    const distanceKm = camera.position.distanceTo(controls.target) * kmPerPx;
    const next = distanceKm < (campaign.contact ? tuning.contact.leaveKm : tuning.contact.enterKm);
    if (next === campaign.contact) return;
    clearTimeout(this.contactTimer);
    this.contactTimer = setTimeout(() => {
      campaign.contact = next;
      this.view.redraw({ refreshTerrainTexture: false });
    }, 300);
  }

  /** Keeps burg spheres, tokens and labels a steady size on screen instead of kilometres wide. */
  private scaleMarkers(): void {
    const { camera, controls } = this.view;
    if (!this.group || !camera || !controls) return;
    const distance = camera.position.distanceTo(controls.target);
    for (const child of this.group.children) {
      const base = child.userData.baseRadius as number | undefined;
      if (base) child.scale.setScalar(Math.min(base, distance * 0.012));
    }
    for (const label of this.parts.labels.all) {
      const base = label.userData.baseWidth as number | undefined;
      const aspect = label.userData.aspect as number | undefined;
      if (!base || !aspect) continue;
      const width = Math.min(base, distance * 0.1);
      label.scale.set(width, width * aspect, 1);
    }
  }

  /** Marks the canvas for the harnesses; without a vertex count the marks go. */
  private markCanvas(vertexCount?: number): void {
    const canvas = this.view.Renderer?.domElement;
    if (!(canvas instanceof HTMLCanvasElement)) return;
    if (vertexCount !== undefined) {
      canvas.dataset.campaign = "window";
      canvas.dataset.campaignVertices = String(vertexCount);
      return;
    }
    delete canvas.dataset.campaign;
    delete canvas.dataset.campaignVertices;
  }

  private disposeGroup(): void {
    const { group } = this;
    if (!group) return;
    group.traverse(object => {
      const drawable = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (!drawable.geometry) return;
      if (drawable.geometry !== this.markerShapes?.sphere && drawable.geometry !== this.markerShapes?.diamond)
        drawable.geometry.dispose();
      drawable.material?.dispose();
    });
    this.view.scene?.remove(group);
    this.group = undefined;
  }

  /** Removes what the window added to the scene, for the whole world to take its place. */
  clear(): void {
    this.disposeGroup();
    this.parts.tiles.dispose();
    this.markCanvas();
  }

  dispose(): void {
    this.disposeGroup();
    this.parts.tiles.dispose();
    this.markerShapes?.sphere.dispose();
    this.markerShapes?.diamond.dispose();
    this.markerShapes = undefined;
  }
}

function createLine(line: CampaignPolyline): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(line.positions, 3));
  const material = new THREE.LineBasicMaterial({
    color: new THREE.Color(line.color[0], line.color[1], line.color[2]),
    depthWrite: false
  });
  const segments = new THREE.LineSegments(geometry, material);
  segments.renderOrder = line.kind === "focus" ? 2 : 1;
  return segments;
}

function createMarker(marker: CampaignMarker, geometry: THREE.BufferGeometry, radius: number): THREE.Mesh {
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(marker.color[0], marker.color[1], marker.color[2])
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.scale.setScalar(radius);
  mesh.userData.baseRadius = radius;
  mesh.position.set(marker.position[0], marker.position[1], marker.position[2]);
  mesh.renderOrder = 2;
  return mesh;
}
