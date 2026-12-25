import * as THREE from "three";
import type { ModelQuality } from "@/buildings/modelQuality";
import { RIVER_DROP_MIN } from "@/city-editor/generators/riverSurface";
import type { ForestQualityPreference } from "@/city-editor/types/contracts/forest";
import type { SimplificationPreferences } from "@/city-editor/types/contracts/simplification";
import type { CityDocument } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import { sceneVariants } from "@/city3d/adoption";
import { treeSeason } from "@/city3d/treeSeason";
import { editorText } from "@/i18n/editorMessages";
import { frameCamera, planView, restoreCamera, saveCamera, visibleHalfExtent } from "./city3d/cityCamera";
import { type CityLayers, createCityLayers } from "./city3d/cityLayers";
import { createCityPicker } from "./city3d/cityPicker";
import { createCitySelection } from "./city3d/citySelection";
import { type CityStage, createCityStage } from "./city3d/cityStage";
import { createLightingPanel, readViewSettings } from "./city3d/lightingPanel";
import { createShadowThrottle } from "./city3d/shadowThrottle";
import { createPlacementGhost, type PlacementGhost } from "./freeform/placementGhost";
import { type City3dPerformanceSnapshot, type City3dRenderMetrics, collectSceneMetrics } from "./renderMetrics";
import { createSkyBackdrop } from "./skyBackdrop";
import { updateSun } from "./sunLighting";

interface Mount {
  own(cleanup: () => void): void;
  listen(
    target: EventTarget,
    type: string,
    handler: (event: Event) => void,
    options?: boolean | AddEventListenerOptions
  ): void;
}

/**
 * CE-only 3D view. WebGL starts on the first open. Buildings follow the fabric
 * object. Water follows the stamp and the ce-water parent. A pan does not
 * rebuild either, and closing the view keeps the scene.
 */
export interface City3dMountOptions {
  canvasHost: HTMLElement;
  map: HTMLElement;
  scope: Mount;
  getDocument: () => CityDocument;
  /** Current 2D viewBox half-size in plan meters. */
  getViewHalfSize?: () => number;
  getViewCenter?: () => readonly [number, number];
  onReturnTo2d?: (center: readonly [number, number], halfView: number) => void;
  /** Requested detailed-model quality; each model falls back to the tiers it ships. */
  getModelQuality?: () => ModelQuality;
  getSimplification?: () => SimplificationPreferences;
  /** Forest display preference is independent of housing detail and city contents. */
  getForestQuality?: () => ForestQualityPreference;
  isFmgLinked?: () => boolean;
  /** Draw-grid spacing for a height field. Absent uses the automatic spacing. */
  getTerrainSpacing?: () => number | "auto";
  /** Metres the river surface sits below the land it touches. Absent keeps 1 m. */
  getRiverDropMeters?: () => number;
  /**
   * Building-tool cursor. `ghost().level` is an absolute field elevation;
   * the view subtracts the terrain datum before drawing.
   */
  placement?: {
    active(): boolean;
    rotating(): boolean;
    hover(point: Point | null, ctrl: boolean): void;
    place(point: Point, shift: boolean, ctrl: boolean): void;
    cancel(): void;
    wheel(deltaDegrees: number, ctrl: boolean, fine: boolean): void;
    ghost(): PlacementGhost | null;
  };
}

export function mountCity3d(initialOptions: City3dMountOptions): {
  sync(): void;
  resetCamera(): void;
  dispose(): void;
  getPerformance(): City3dPerformanceSnapshot | null;
  /** Per-frame metrics without walking the resident scene. */
  getFramePerformance(): Pick<City3dPerformanceSnapshot, "frame" | "forest" | "forestQuality" | "housing"> | null;
  restoreView(saved: NonNullable<City3dPerformanceSnapshot["camera"]>): void;
  getPlanView(): { center: readonly [number, number]; halfView: number } | null;
  /** Adopted BV variants drawn by the open 3D view; null while it is closed. */
  getModelVariants(): string[] | null;
  /** Move the live scene into a rebuilt editor mount (language change) without regenerating meshes. */
  adopt(next: City3dMountOptions): void;
} {
  let options = initialOptions;
  const viewport = document.createElement("div");
  viewport.className = "ce-3d";
  viewport.hidden = true;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ce-view-toggle";
  button.textContent = editorText("cityEditor.messages.view3d");
  const readout = document.createElement("output");
  readout.className = "ce-3d-readout";
  readout.hidden = true;
  const zoomReadout = document.createElement("output");
  zoomReadout.className = "ce-3d-zoom";
  zoomReadout.hidden = true;
  zoomReadout.title = editorText("cityEditor.messages.zoom3dHint");
  options.canvasHost.append(viewport, button, readout, zoomReadout);

  const settings = readViewSettings();
  const siteDescriptor = () => options.getDocument().fabric?.generation?.settings.descriptor;
  if (options.isFmgLinked?.()) settings.scenery.style = "none";
  const requestRender = () => {
    if (!disposed && !viewport.hidden && !raf) raf = requestAnimationFrame(tick);
  };
  const createPanel = () =>
    createLightingPanel({
      settings,
      siteDescriptor,
      listen: (target, type, handler) => options.scope.listen(target, type, handler),
      onSunChange: () => {
        lightSun();
        requestRender();
      },
      onSeasonChange: () => sync(),
      requestRender
    });

  /** The renderer and what stands in its scene, from the first opening on. */
  let opened: {
    stage: CityStage;
    layers: CityLayers;
    picker: ReturnType<typeof createCityPicker>;
    selection: ReturnType<typeof createCitySelection>;
    /** The building about to be placed, made when it is first asked for. */
    ghost?: ReturnType<typeof createPlacementGhost>;
  } | null = null;
  let opening: Promise<boolean> | null = null;
  const atmosphere = new THREE.Fog(0xc5c5bf);
  const sky = createSkyBackdrop(requestRender);
  let atmosphereRange = 600;
  let mapHalfExtent = 1;
  let shadowBounds = new THREE.Box3();
  let cameraChanged = false;
  /** The radius of the city the camera was last framed for; 0 frames it at the next refresh. */
  let framedRadius = 0;
  let raf = 0;
  let disposed = false;
  let pointer: { x: number; y: number } | null = null;
  let lastRender: City3dRenderMetrics | null = null;
  let lightingPanel = createPanel();
  options.canvasHost.append(lightingPanel.root);

  // WebGPU updates a light's shadow from light.shadow, not from renderer.shadowMap.needsUpdate.
  const markShadows = () => {
    if (opened) opened.stage.sun.shadow.needsUpdate = true;
  };
  const shadows = createShadowThrottle(markShadows, requestRender);
  const lightSun = () => {
    if (opened) updateSun(opened.stage.sun, shadowBounds, settings.sun);
    markShadows();
  };

  const resize = () => {
    if (!opened || viewport.hidden) return;
    const { renderer, camera } = opened.stage;
    const rect = options.canvasHost.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestRender();
  };

  const frameCity = (city: CityDocument) => {
    if (!opened) return;
    const center = options.getViewCenter?.() ?? [0, 0];
    const elevation = opened.layers.land.terrain?.heightAt([center[0], center[1]]) ?? 0;
    const halfView = Math.max(1, options.getViewHalfSize?.() ?? city.frame.extentMeters / 2);
    frameCamera(opened.stage, center, elevation, halfView);
    framedRadius = Math.max(30, city.frame.cityRadiusMeters);
  };

  /** Starts the renderer at the first opening. A renderer that starts at once answers at once. */
  const ensure = (): boolean | Promise<boolean> => {
    if (disposed) return false;
    if (opened) return true;
    if (opening) return opening;
    const furnish = (stage: CityStage | null): boolean => {
      if (!stage) return false;
      const layers = createCityLayers(stage.scene, stage.ground, requestRender);
      opened = {
        stage,
        layers,
        picker: createCityPicker(stage, layers),
        selection: createCitySelection({ scene: stage.scene, layers, readout, requestRender })
      };
      return true;
    };
    const started = createCityStage({
      viewport,
      backdrop: sky.group,
      sunIntensity: settings.sun.intensity / 100,
      surfaceAt: caster => opened?.picker.surfaceAt(caster) ?? null,
      onCameraChange: () => {
        cameraChanged = true;
        requestRender();
      },
      isCancelled: () => disposed
    });
    if (!(started instanceof Promise)) return furnish(started);
    opening = started.then(furnish).finally(() => {
      opening = null;
    });
    return opening;
  };

  /** Fits the fog, the sky and the zoom readout to the camera. */
  const updateAtmosphere = ({ scene, camera, controls }: CityStage) => {
    // Position the fog onset independently of its strength. Scale the transition
    // with the city so the controls remain useful across camera distances.
    const { fog } = settings;
    const focusDistance = camera.position.distanceTo(controls.target);
    zoomReadout.value = editorText("cityEditor.messages.zoom3d", {
      value0: (mapHalfExtent / visibleHalfExtent(camera, focusDistance)).toFixed(2)
    });
    atmosphere.near = (focusDistance * fog.startPercent) / 100;
    atmosphere.far =
      atmosphere.near + Math.max(atmosphereRange, focusDistance * 0.75) * (100 / Math.max(1, fog.strength));
    scene.fog = fog.strength > 0 ? atmosphere : null;
    sky.update(camera, settings.sun);
    sky.setScenery(settings.scenery);
    atmosphere.color.copy(sky.horizon);
  };

  const tick = () => {
    raf = 0;
    if (disposed || viewport.hidden || !opened) return;
    const { stage, layers } = opened;
    const { renderer, scene, camera } = stage;
    const start = performance.now();
    const endFrame = layers.woodland.measureFrame(camera, cameraChanged, start);
    cameraChanged = false;
    const detail = layers.updateCamera(camera, renderer.domElement.clientHeight);
    if (detail.changed) shadows.setPending(true);
    if (detail.pending) requestRender();
    shadows.tick();
    updateAtmosphere(stage);
    renderer.render(scene, camera);
    const cpuMs = performance.now() - start;
    if (endFrame(cpuMs)) requestRender();
    if (renderer.info) {
      lastRender = {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        lines: renderer.info.render.lines,
        points: renderer.info.render.points,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        width: renderer.domElement.width,
        height: renderer.domElement.height,
        cpuMs,
        sampledAt: performance.now()
      };
    }
  };

  const sync = () => {
    if (viewport.hidden || disposed) return;
    const ready = ensure();
    if (ready !== true) {
      if (typeof ready !== "boolean") void ready.then(ok => ok && !viewport.hidden && !disposed && sync());
      return;
    }
    if (!opened) return;
    const { layers, selection } = opened;
    const city = options.getDocument();
    lightingPanel.refreshSeason();
    mapHalfExtent = Math.max(1, city.frame.extentMeters / 2);
    atmosphereRange = Math.max(600, city.frame.cityRadiusMeters * 2);
    const hadForest = Boolean(layers.woodland.forest);
    const refreshed = layers.refresh(city, {
      quality: options.getModelQuality?.() ?? "standard",
      simplification: options.getSimplification?.() ?? { urban: "auto", outskirts: "auto" },
      forestQuality: options.getForestQuality?.() ?? "auto",
      fmgLinked: options.isFmgLinked?.() ?? false,
      terrainSpacing: options.getTerrainSpacing?.() ?? "auto",
      riverDrop: options.getRiverDropMeters?.() ?? RIVER_DROP_MIN,
      season: treeSeason(siteDescriptor(), settings.season.month, {
        latitude: settings.season.latitude,
        month: settings.season.standaloneMonth
      })
    });
    if (refreshed.outcome !== "rebuilt") {
      if (!framedRadius) frameCity(city);
      if (refreshed.outcome === "redraw") requestRender();
      return;
    }
    if (refreshed.terrainChanged && layers.land.terrain) sky.fit(city, layers.land.terrain.heightAt);
    if (refreshed.forestRebuilt) shadows.setPending(hadForest || Boolean(layers.woodland.forest));
    if (refreshed.buildingsRebuilt) {
      selection.clear();
      readout.hidden = true;
      if (!framedRadius || Math.abs(city.frame.cityRadiusMeters - framedRadius) / framedRadius > 0.25) frameCity(city);
      const { fabric, structureList } = layers.buildings;
      if (!fabric?.buildings.some(lot => lot.massing) && !structureList.length) selection.showEmpty();
    }
    // Refresh flags and bounds only when geometry changes, never during slider input or camera movement.
    shadowBounds = layers.castShadows();
    lightSun();
    syncGhost();
    requestRender();
  };

  const syncGhost = () => {
    if (!opened) return;
    const raw = !viewport.hidden && options.placement?.active() ? options.placement.ghost() : null;
    const datum = opened.layers.land.terrain?.datumMeters ?? 0;
    opened.ghost ??= createPlacementGhost(opened.stage.scene);
    opened.ghost.update(raw && { ...raw, level: raw.level - datum });
    requestRender();
  };

  /** Shows the view or the map in its place. */
  const setChrome = (open: boolean) => {
    viewport.hidden = !open;
    lightingPanel.root.hidden = !open;
    zoomReadout.hidden = !open;
    options.map.hidden = open;
    button.textContent = editorText(open ? "cityEditor.messages.view2d" : "cityEditor.messages.view3d");
    button.setAttribute("aria-pressed", open ? "true" : "false");
  };

  const close = () => {
    const view = getPlanView();
    if (view) options.onReturnTo2d?.(view.center, view.halfView);
    setChrome(false);
    readout.hidden = true;
    opened?.selection.clear();
    cancelAnimationFrame(raf);
    raf = 0;
  };

  const open = (): boolean | Promise<boolean> => {
    setChrome(true);
    readout.hidden = true;
    const show = (ok: boolean) => {
      if (disposed || viewport.hidden) return false;
      if (!ok) {
        setChrome(false);
        readout.textContent = editorText("cityEditor.messages.webglUnavailable");
        readout.hidden = false;
        return false;
      }
      resize();
      sync();
      return true;
    };
    const ready = ensure();
    return typeof ready === "boolean" ? show(ready) : ready.then(show);
  };

  const pointerUp = (event: PointerEvent) => {
    if (!pointer || Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 4) return;
    const { placement } = options;
    if (placement?.active()) {
      if (event.button === 2) {
        placement.cancel();
        syncGhost();
        return;
      }
      if (event.button === 0) {
        const hit = opened?.picker.groundPoint(event);
        if (hit) placement.place(hit, event.shiftKey, event.ctrlKey || event.metaKey);
        return;
      }
    }
    if (opened && !viewport.hidden) opened.selection.pick(opened.picker.building(event));
  };

  const bindChrome = () => {
    options.scope.listen(button, "click", () => void (viewport.hidden ? open() : close()));
    options.scope.listen(viewport, "pointerdown", event => {
      const point = event as PointerEvent;
      pointer = { x: point.clientX, y: point.clientY };
    });
    options.scope.listen(viewport, "pointerup", event => pointerUp(event as PointerEvent));
  };
  bindChrome();
  options.scope.listen(viewport, "pointermove", event => {
    if (viewport.hidden || !options.placement?.active()) return;
    const point = event as PointerEvent;
    options.placement.hover(opened?.picker.groundPoint(point) ?? null, point.ctrlKey || point.metaKey);
    syncGhost();
  });
  options.scope.listen(viewport, "contextmenu", event => {
    if (viewport.hidden || !options.placement?.active()) return;
    event.preventDefault();
    options.placement.cancel();
    syncGhost();
  });
  options.scope.listen(
    viewport,
    "wheel",
    event => {
      if (viewport.hidden || !options.placement?.rotating()) return;
      event.preventDefault();
      event.stopPropagation();
      const wheel = event as WheelEvent;
      const step = wheel.altKey ? 1 : 5;
      options.placement.wheel((wheel.deltaY > 0 ? 1 : -1) * step, wheel.ctrlKey || wheel.metaKey, wheel.altKey);
      syncGhost();
    },
    { capture: true, passive: false }
  );
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => resize());
  observer?.observe(options.canvasHost);

  // Only DOM chrome and listeners follow the new mount; renderer, scene and stamps stay as built.
  const adopt = (next: City3dMountOptions) => {
    if (disposed) return;
    observer?.unobserve(options.canvasHost);
    options = next;
    const isOpen = !viewport.hidden;
    lightingPanel.root.remove();
    lightingPanel = createPanel();
    lightingPanel.root.hidden = !isOpen;
    opened?.selection.clear();
    readout.hidden = true;
    button.textContent = editorText(isOpen ? "cityEditor.messages.view2d" : "cityEditor.messages.view3d");
    options.map.hidden = isOpen;
    zoomReadout.title = editorText("cityEditor.messages.zoom3dHint");
    options.canvasHost.append(viewport, button, readout, lightingPanel.root, zoomReadout);
    bindChrome();
    observer?.observe(options.canvasHost);
    resize();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    raf = 0;
    observer?.disconnect();
    shadows.dispose();
    opened?.selection.clear();
    opened?.ghost?.dispose();
    opened?.layers.dispose();
    sky.dispose();
    opened?.stage.dispose();
    lightingPanel.root.remove();
    viewport.remove();
    button.remove();
    readout.remove();
    zoomReadout.remove();
    options.map.hidden = false;
  };

  /** The opened view while it is shown. */
  const shown = () => (viewport.hidden ? null : opened);

  const getFramePerformance = (): Pick<
    City3dPerformanceSnapshot,
    "frame" | "forest" | "forestQuality" | "housing"
  > | null => {
    const view = shown();
    if (!view) return null;
    const { buildings, woodland } = view.layers;
    return {
      frame: lastRender,
      ...(buildings.houses ? { housing: { ...buildings.houses.stats } } : {}),
      ...(woodland.forest ? { forest: { ...woodland.forest.stats }, forestQuality: woodland.quality } : {})
    };
  };

  const getPerformance = (): City3dPerformanceSnapshot | null => {
    const view = shown();
    if (!view) return null;
    const { fabric, quality } = view.layers.buildings;
    return {
      camera: saveCamera(view.stage),
      ...getFramePerformance()!,
      scene: collectSceneMetrics(view.stage.scene),
      buildings: fabric?.buildings.length ?? 0,
      quality
    };
  };

  const restoreView = (saved: NonNullable<City3dPerformanceSnapshot["camera"]>) => {
    const apply = () => {
      if (!opened) return;
      restoreCamera(opened.stage, saved);
      requestRender();
    };
    if (!viewport.hidden) {
      apply();
      return;
    }
    const ready = open();
    if (ready === true) apply();
    else if (ready) void ready.then(ok => ok && apply());
  };
  const getPlanView = () => opened && planView(opened.stage);
  return {
    sync,
    // Defer framing until the new terrain is built, including when 3D is hidden.
    resetCamera() {
      framedRadius = 0;
    },
    dispose,
    getPerformance,
    getFramePerformance,
    restoreView,
    getPlanView,
    getModelVariants() {
      const view = shown();
      return view && sceneVariants(view.stage.scene);
    },
    adopt
  };
}
