import * as THREE from "three";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineSegments2 } from "three/examples/jsm/lines/webgpu/LineSegments2.js";
import { Line2NodeMaterial } from "three/webgpu";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { layerIsOn } from "@/runtime/layerVisibility";
import { buildRoutePaths, type DeckPath } from "../webgl/adapters/deckDataAdapters";
import { getPathDashStyles, getPathPaintStyles } from "../webgl/webglStyleExtractors";
import type { TerrainSurface } from "./terrainSurface";
import type { ThreeDView } from "./threeDView";

type FloatingRouteBatch =
  | THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial | THREE.LineDashedMaterial>
  | LineSegments2;
// @types/three currently omits Line2NodeMaterial.linewidth, though the Three.js implementation
// exposes it (inherited from LineDashedMaterial's default-value shape, see setDefaultValues).
type ScreenLineMaterial = Line2NodeMaterial & { linewidth: number };

interface RouteLineBatch {
  positions: number[];
  colors: number[];
  opacity: number;
  dashSize: number;
  gapSize: number;
  /** Scale for Nightscape's screen-space glow line widths. */
  glowWidthScale: number;
}

/** Vertical lift above the sampled terrain surface so route lines stay visually distinct from relief. */
const ROUTE_SURFACE_CLEARANCE = 0.75;
const ROUTES_PER_FRAME = 12;
/** The 2D/WebGL path width used by roads, the brightest reference route type. */
const NIGHTSCAPE_REFERENCE_ROUTE_WIDTH = 1.1;

/**
 * In Nightscape, make trails and sea routes as wide as roads without changing the SVG or
 * canvas renderers. The larger additive glow halo makes these secondary route types legible
 * alongside roads on the dark terrain.
 */
export function getNightscapeRouteGlowWidthScale(route: Pick<DeckPath, "group" | "width">): number {
  if ((route.group !== "trails" && route.group !== "searoutes") || route.width <= 0) return 1;
  return NIGHTSCAPE_REFERENCE_ROUTE_WIDTH / route.width;
}

function currentRoutes(): DeckPath[] {
  const { roads, trails, searoutes } = getPathDashStyles(viewContext);
  const paint = getPathPaintStyles(viewContext);
  return buildRoutePaths(
    worldContext,
    viewContext.focusScope,
    { roads, trails, searoutes },
    { roads: paint.roads, trails: paint.trails, searoutes: paint.searoutes }
  );
}

/**
 * Renders routes as lines floating above the terrain surface. Routes are grouped by dash pattern
 * and color within each animation-frame chunk, so a dense network becomes visible progressively
 * instead of blocking the terrain's first render.
 */
export class FloatingRoutes {
  private batches: FloatingRouteBatch[] = [];

  constructor(
    private readonly view: ThreeDView,
    private readonly surface: TerrainSurface
  ) {}

  /** Adds the routes a frame's share at a time; each step ends a frame. */
  *build(): Generator<void> {
    const { options, scene } = this.view;
    if (!scene || !layerIsOn("toggleRoutes") || (options.sceneOnly && !options.nightscapeRouteGlowEnabled)) return;

    const routes = currentRoutes();
    for (let next = 0; ; ) {
      const deadline = performance.now() + 8;
      const batches = new Map<string, RouteLineBatch>();
      for (
        let processed = 0;
        next < routes.length && processed < ROUTES_PER_FRAME && performance.now() < deadline;
        processed++
      )
        this.addRoute(routes[next++], batches);
      for (const batch of batches.values()) {
        const lines = options.sceneOnly ? createGlowLines(batch) : [createRouteLine(batch)];
        this.batches.push(...lines);
        scene.add(...lines);
      }
      this.view.render();
      if (next >= routes.length) return;
      yield;
    }
  }

  private addRoute(route: DeckPath, batches: Map<string, RouteLineBatch>): void {
    const points = route.path.map(([x, y]) => {
      const height = this.surface.heightAt(x, y) + ROUTE_SURFACE_CLEARANCE;
      return new THREE.Vector3(x - worldContext.graphWidth / 2, height, y - worldContext.graphHeight / 2);
    });
    if (points.length < 2) return;

    const [red, green, blue, alpha = 255] = route.color;
    // route.dashArray is normalized to multiples of path width (see getNormalizedDashArray in
    // deckDataAdapters.ts) for deck.gl's PathStyleExtension; convert back to world-space lengths.
    const [dashRatio = 0, gapRatio = 0] = route.dashArray ?? [];
    const dashSize = dashRatio * route.width;
    const gapSize = gapRatio * route.width;
    const glowWidthScale = getNightscapeRouteGlowWidthScale(route);
    const key = `${dashSize.toFixed(3)}|${gapSize.toFixed(3)}|${glowWidthScale.toFixed(3)}|${red}|${green}|${blue}|${alpha}`;
    let batch = batches.get(key);
    if (!batch) {
      batch = { positions: [], colors: [], opacity: alpha / 255, dashSize, gapSize, glowWidthScale };
      batches.set(key, batch);
    }

    const r = red / 255;
    const g = green / 255;
    const b = blue / 255;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const c = points[i];
      batch.positions.push(a.x, a.y, a.z, c.x, c.y, c.z);
      batch.colors.push(r, g, b, r, g, b);
    }
  }

  dispose(): void {
    for (const route of this.batches) {
      this.view.scene?.remove(route);
      route.geometry.dispose();
      route.material.dispose();
    }
    this.batches = [];
  }
}

function createRouteLine(batch: RouteLineBatch): FloatingRouteBatch {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(batch.positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(batch.colors, 3));

  const isDashed = batch.dashSize > 0 && batch.gapSize > 0;
  const material = isDashed
    ? new THREE.LineDashedMaterial({
        vertexColors: true,
        opacity: batch.opacity,
        transparent: batch.opacity < 1,
        dashSize: batch.dashSize,
        gapSize: batch.gapSize,
        depthWrite: false
      })
    : new THREE.LineBasicMaterial({
        vertexColors: true,
        opacity: batch.opacity,
        transparent: batch.opacity < 1,
        depthWrite: false
      });

  const line = new THREE.LineSegments(geometry, material);
  if (isDashed) line.computeLineDistances();
  line.renderOrder = 1;
  return line;
}

/**
 * Uses Three's screen-space line renderer instead of LineBasicMaterial so the soft halo remains
 * visible on devices that clamp native WebGL line widths to one pixel. Two batched passes keep
 * the route's original colour and dash rhythm while producing a city-light-like glow.
 */
function createGlowLines(batch: RouteLineBatch): FloatingRouteBatch[] {
  const isDashed = batch.dashSize > 0 && batch.gapSize > 0;
  const createPass = (linewidth: number, opacity: number, renderOrder: number): LineSegments2 => {
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions(batch.positions);
    geometry.setColors(batch.colors);
    const material = new Line2NodeMaterial({
      vertexColors: true,
      transparent: true,
      opacity,
      dashed: isDashed,
      dashSize: batch.dashSize,
      gapSize: batch.gapSize,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    }) as ScreenLineMaterial;
    material.linewidth = linewidth;
    // Unlike the classic LineMaterial, Line2NodeMaterial/LineSegments2 (webgpu variant) derive
    // screen resolution automatically each frame from the renderer viewport in
    // LineSegments2.onBeforeRender() — there is no settable `resolution` property to mirror.

    const line = new LineSegments2(geometry, material);
    if (isDashed) line.computeLineDistances();
    line.renderOrder = renderOrder;
    return line;
  };
  return [
    createPass(5.5 * batch.glowWidthScale, batch.opacity * 0.22, 1),
    createPass(1.4 * batch.glowWidthScale, Math.min(1, batch.opacity * 1.8), 2)
  ];
}
