import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import { PathLayer, PolygonLayer, SolidPolygonLayer } from "@deck.gl/layers";
import { riverDrawZoom } from "@/utils/riverShape";
import {
  buildIcePolygons,
  buildLakeOutlinePaths,
  buildLakePolygons,
  buildLavaFlowPolygons,
  buildRiverPolygons,
  type DeckFeaturePolygon,
  type DeckIcePolygon,
  type DeckPath,
  type DeckRiverPolygon
} from "../adapters/deckDataAdapters";
import type { DeckLayerContext } from "./layerContext";
import { getCachedDeckData } from "./layerDataCache";
import { createLandPolygonLayer } from "./layerFactories";

/** Lakes, their shores, and the lava flows that share their paint. */
export function buildLakeLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, appServices, activeLayers, signatures, styles } = context;
  const { lakePaint } = styles;
  if (!activeLayers.toggleLakes) return [];
  const lavaFill = lakePaint.lava?.fill ?? lakePaint.freshwater.fill;
  return [
    new SolidPolygonLayer<DeckFeaturePolygon>({
      id: "fmg-webgl-lakes",
      data: getCachedDeckData("features:lakes", signatures.byLayer.lakes, () =>
        buildLakePolygons(
          worldContext,
          viewContext.focusScope,
          appServices,
          group => lakePaint[group]?.fill ?? lakePaint.freshwater.fill
        )
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPolygon: datum => datum.polygon,
      getFillColor: datum => datum.fillColor,
      pickable: true
    }),
    new PathLayer<DeckPath>({
      id: "fmg-webgl-lakes-outlines",
      data: getCachedDeckData("features:lakes-outlines", signatures.byLayer["lakes-outlines"], () =>
        buildLakeOutlinePaths(
          worldContext,
          viewContext.focusScope,
          appServices,
          group => lakePaint[group]?.stroke ?? lakePaint.freshwater.stroke,
          group => lakePaint[group]?.strokeWidth ?? lakePaint.freshwater.strokeWidth
        )
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPath: datum => datum.path,
      getColor: datum => datum.color,
      getWidth: datum => datum.width,
      widthUnits: "pixels",
      widthMinPixels: 0,
      widthMaxPixels: 6,
      jointRounded: true,
      capRounded: true,
      pickable: false
    }),
    new SolidPolygonLayer<DeckRiverPolygon>({
      id: "fmg-webgl-lava-flows",
      data: getCachedDeckData("polygon:lava-flows", signatures.byLayer["lava-flows"], () =>
        buildLavaFlowPolygons(worldContext, viewContext.focusScope, lavaFill)
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPolygon: datum => datum.polygon,
      getFillColor: datum => datum.fillColor,
      pickable: false
    })
  ];
}

export function buildIceLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, activeLayers, signatures, styles } = context;
  const { icePaint } = styles;
  if (!activeLayers.toggleIce) return [];
  return [
    new PolygonLayer<DeckIcePolygon>({
      id: "fmg-webgl-ice",
      data: getCachedDeckData("polygon:ice", signatures.byLayer.ice, () =>
        buildIcePolygons(worldContext, viewContext.focusScope, icePaint.fill, icePaint.stroke, icePaint.strokeWidth)
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPolygon: datum => datum.polygon,
      getFillColor: datum => datum.fillColor,
      getLineColor: datum => datum.lineColor,
      getLineWidth: datum => datum.lineWidth,
      lineWidthUnits: "pixels",
      lineWidthMinPixels: 0,
      lineWidthMaxPixels: 2,
      stroked: true,
      pickable: true
    })
  ];
}

export function buildRiverLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, activeLayers, signatures, hasLandMask, styles } = context;
  const { riverPaint } = styles;
  if (!activeLayers.toggleRivers) return [];
  return [
    createLandPolygonLayer<DeckRiverPolygon>(hasLandMask, {
      id: "fmg-webgl-rivers",
      data: getCachedDeckData("polygon:rivers", signatures.byLayer.rivers, () =>
        buildRiverPolygons(worldContext, viewContext.focusScope, riverPaint.color, riverDrawZoom(viewContext.scale))
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPolygon: datum => datum.polygon,
      getFillColor: datum => datum.fillColor,
      pickable: true
    })
  ];
}
