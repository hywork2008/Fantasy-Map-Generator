import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import { PathLayer } from "@deck.gl/layers";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isCellInScope } from "@/renderers/core/focusScope";
import { getWorldLandConnectionCurrent } from "@/services/worldLandConnectionRuntime";
import { mapSetting } from "@/simulation/mapOptions";
import {
  buildBorderPaths,
  buildCellOutlinePaths,
  buildCoastlinePaths,
  buildGridPaths,
  buildRoutePaths,
  type DeckPath
} from "../adapters/deckDataAdapters";
import { buildRegisteredLandRouteLayers } from "../registeredLandRouteLayers";
import type { getPathDashStyles, getPathPaintStyles } from "../webglStyleExtractors";
import type { DeckLayerContext } from "./layerContext";
import { getCachedDeckData } from "./layerDataCache";
import { createDashedPathLayer, PATH_STYLE_EXTENSION, SOLID_DASH_ARRAY } from "./layerFactories";

type PathBuilder = (
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  styles: PathStyles
) => DeckPath[];

interface PathStyles {
  dashStyles: ReturnType<typeof getPathDashStyles>;
  paintStyles: ReturnType<typeof getPathPaintStyles>;
}

interface PathLayerEntry {
  toggle: string;
  id: string;
  build: PathBuilder;
}

/** Below the coastline, in draw order. */
const WEBGL_PATH_LAYERS: PathLayerEntry[] = [
  { toggle: "toggleCells", id: "cells", build: (world, view) => buildCellOutlinePaths(world, view.focusScope) },
  { toggle: "toggleGrid", id: "grid", build: (world, view) => buildGridPaths(world, view.focusScope) },
  {
    toggle: "toggleBorders",
    id: "borders",
    build: (world, view, styles) =>
      buildBorderPaths(
        world,
        view.focusScope,
        {
          state: styles.dashStyles.stateBorders,
          province: styles.dashStyles.provinceBorders
        },
        {
          state: styles.paintStyles.stateBorders,
          province: styles.paintStyles.provinceBorders
        }
      )
  }
];

/**
 * Rendered separately after the coastline. This gives route picking and visual stacking
 * the same precedence as SVG mode without moving cells, grids, or borders above the coastline.
 */
const ROUTES_LAYER: PathLayerEntry = {
  toggle: "toggleRoutes",
  id: "routes",
  build: (world, view, styles) =>
    buildRoutePaths(
      world,
      view.focusScope,
      {
        roads: styles.dashStyles.roads,
        trails: styles.dashStyles.trails,
        searoutes: styles.dashStyles.searoutes,
        railways: styles.dashStyles.railways
      },
      {
        roads: styles.paintStyles.roads,
        trails: styles.paintStyles.trails,
        searoutes: styles.paintStyles.searoutes,
        railways: styles.paintStyles.railways
      }
    )
};

/** Cell outlines, the grid and borders. */
export function buildCellLineLayers(context: DeckLayerContext): LayersList {
  return WEBGL_PATH_LAYERS.flatMap(layer => buildPathLayer(context, layer));
}

/** Always drawn: no toggle hides the coastline. */
export function buildCoastlineLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, appServices, signatures, styles } = context;
  const { coastlinePaint } = styles;
  return [
    new PathLayer<DeckPath>({
      id: "fmg-webgl-coastline",
      data: getCachedDeckData("features:coastline", signatures.byLayer.coastline, () =>
        buildCoastlinePaths(
          worldContext,
          viewContext.focusScope,
          appServices,
          group => coastlinePaint[group]?.stroke ?? coastlinePaint.sea_island.stroke,
          group => coastlinePaint[group]?.strokeWidth ?? coastlinePaint.sea_island.strokeWidth
        )
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPath: datum => datum.path,
      getColor: datum => datum.color,
      getWidth: datum => datum.width,
      widthUnits: "pixels",
      widthMinPixels: 0.25,
      widthMaxPixels: 4,
      jointRounded: true,
      capRounded: true,
      pickable: true
    })
  ];
}

/** Routes, and the registered land connections at their real width. */
export function buildRouteLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, options, activeLayers, styles } = context;
  const { pathPaintStyles } = styles;
  // viewMesh renders routes as terrain-following Three.js lines rather than baking them into
  // the flat terrain bitmap, where they would remain painted onto the surface.
  if (!activeLayers.toggleRoutes || options.includeRoutes === false) return [];
  const layers = buildPathLayer(context, ROUTES_LAYER);
  const physical = getWorldLandConnectionCurrent(worldContext, mapSetting("distanceUnit"));
  if (physical) {
    const connectionIds = worldContext.pack.routes
      .filter(
        r =>
          r.registeredConnectionId !== undefined &&
          (!viewContext.focusScope || (r.cells ?? []).some(c => isCellInScope(viewContext.focusScope, c)))
      )
      .map(r => r.registeredConnectionId!);
    const built = buildRegisteredLandRouteLayers(
      physical.snapshot,
      physical.current,
      { ...physical.scene, connectionIds },
      {
        roadColor: [...pathPaintStyles.roads] as [number, number, number, number],
        bridgeColor: [...pathPaintStyles.roads] as [number, number, number, number]
      }
    );
    if ("layers" in built) layers.push(...built.layers);
  }
  return layers;
}

function buildPathLayer(context: DeckLayerContext, layer: PathLayerEntry): LayersList {
  const { worldContext, viewContext, activeLayers, signatures, styles } = context;
  const { pathDashStyles, pathPaintStyles } = styles;
  if (!activeLayers[layer.toggle]) return [];
  return [
    createDashedPathLayer({
      id: `fmg-webgl-${layer.id}`,
      data: getCachedDeckData(`path:${layer.id}`, signatures.byLayer[layer.id], () =>
        layer.build(worldContext, viewContext, {
          dashStyles: pathDashStyles,
          paintStyles: pathPaintStyles
        })
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPath: datum => datum.path,
      getColor: datum => datum.color,
      getWidth: datum => datum.width,
      widthUnits: "pixels",
      widthMinPixels: 0.5,
      widthMaxPixels: layer.id === "rivers" ? 10 : 4,
      jointRounded: true,
      capRounded: true,
      extensions: [PATH_STYLE_EXTENSION],
      getDashArray: datum => datum.dashArray ?? SOLID_DASH_ARRAY,
      // Keep picking behavior unchanged: a route or border remains selectable inside a visual gap.
      dashGapPickable: true,
      pickable: true
    })
  ];
}
