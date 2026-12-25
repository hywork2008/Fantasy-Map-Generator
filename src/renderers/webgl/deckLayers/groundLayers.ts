import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import { BitmapLayer, SolidPolygonLayer } from "@deck.gl/layers";
import { renderOceanDepthToOffscreenCanvas } from "@/renderers/ocean-layers";
import {
  buildBackgroundPolygons,
  buildEnclosurePolygons,
  buildLandPolygonsBase,
  colorToRgba,
  type DeckCellPolygon,
  type DeckLandMaskPolygon
} from "../adapters/deckDataAdapters";
import type { DeckLayerContext } from "./layerContext";
import { getCachedDeckData } from "./layerDataCache";
import { createLandPolygonLayer, LAND_MASK_ID } from "./layerFactories";

/** Module-level cache for the ocean-depth offscreen canvas (not in layerDataCache.ts because HTMLCanvasElement is not CachedDeckData). */
const oceanDepthCanvasCache: { signature: string; canvas: HTMLCanvasElement | null } = { signature: "", canvas: null };

export function clearOceanDepthCanvas(): void {
  oceanDepthCanvasCache.signature = "";
  oceanDepthCanvasCache.canvas = null;
}

/** The bottom of the stack: sea colour, sea depth, land mask, enclosed sea and plain land. */
export function buildGroundLayers(context: DeckLayerContext): LayersList {
  const {
    worldContext,
    viewContext,
    activeLayers,
    signatures,
    landCells,
    landTopologySuffix,
    landMaskPolygons,
    hasLandMask,
    styles
  } = context;
  const { oceanFill, landFill, cellLayerOpacities } = styles;
  const oceanColor = colorToRgba(oceanFill, "#466eab");
  return [
    new SolidPolygonLayer<DeckCellPolygon>({
      id: "fmg-webgl-background",
      data: getCachedDeckData("background", signatures.background, () => buildBackgroundPolygons(worldContext)),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPolygon: datum => datum.polygon,
      getFillColor: () => oceanColor,
      pickable: false
    }),
    ...buildOceanDepthLayer(context),
    ...(hasLandMask
      ? [
          new SolidPolygonLayer<DeckLandMaskPolygon>({
            id: LAND_MASK_ID,
            data: landMaskPolygons,
            coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
            getPolygon: datum => datum.polygon,
            getFillColor: datum => datum.fillColor,
            operation: "mask",
            pickable: false
          })
        ]
      : []),
    // Above the sea, below the landmass/coastline drawn just below — matches the SVG stacking.
    ...(activeLayers.toggleEnclosure
      ? [
          new SolidPolygonLayer<DeckCellPolygon>({
            id: "fmg-webgl-enclosure",
            data: getCachedDeckData("enclosure", signatures.byLayer.enclosure, () =>
              buildEnclosurePolygons(worldContext, viewContext.focusScope)
            ),
            coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
            getPolygon: datum => datum.polygon,
            getFillColor: datum => datum.fillColor,
            pickable: false
          })
        ]
      : []),
    createLandPolygonLayer<DeckCellPolygon>(hasLandMask, {
      id: "fmg-webgl-land",
      data: getCachedDeckData("land", `${signatures.land}${landTopologySuffix}`, () =>
        buildLandPolygonsBase(worldContext, viewContext.focusScope, landFill, landCells, cellLayerOpacities.landmass)
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPolygon: datum => datum.polygon,
      getFillColor: datum => datum.fillColor,
      pickable: true
    })
  ];
}

/**
 * Ocean depth gradient rendered as a BitmapLayer from the same offscreen canvas that SVG mode
 * uses (same curveBasisClosed paths, same #ecf2f9 overlay, same cumulative opacity stacking).
 * This gives pixel-identical appearance to the SVG canvas effect.
 * The canvas is cached in oceanDepthCanvasCache (separate from deckLayerDataCache because
 * HTMLCanvasElement is not a CachedDeckData array type) and is only re-generated — and
 * re-uploaded to the GPU as a WebGL texture — when the ocean path data actually changes.
 */
function buildOceanDepthLayer(context: DeckLayerContext): LayersList {
  const { worldContext, signatures } = context;
  const oceanPathSignature = signatures.oceanDepth;
  if (oceanDepthCanvasCache.signature !== oceanPathSignature) {
    oceanDepthCanvasCache.canvas = renderOceanDepthToOffscreenCanvas(worldContext.graphWidth, worldContext.graphHeight);
    oceanDepthCanvasCache.signature = oceanPathSignature;
  }
  const oceanDepthCanvas = oceanDepthCanvasCache.canvas;
  if (!oceanDepthCanvas) return [];
  return [
    new BitmapLayer({
      id: "fmg-webgl-ocean-depth",
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      image: oceanDepthCanvas,
      // bounds = [left, bottom, right, top] in CARTESIAN space (Y increases downward).
      // The OffscreenCanvas is drawn with Y=0 at the top (standard Canvas convention), so
      // swapping the Y values (bottom=graphHeight, top=0) un-flips the image.
      bounds: [0, worldContext.graphHeight, worldContext.graphWidth, 0],
      pickable: false
    })
  ];
}
