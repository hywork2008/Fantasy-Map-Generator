import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import { PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import { simulationContext } from "@/context/simulationContext";
import {
  buildBinaryPrecipitationData,
  buildPrecipitationSymbols,
  buildWindPaths,
  type DeckPath,
  type DeckPrecipitationSymbol
} from "../adapters/deckDataAdapters";
import type { DeckLayerContext } from "./layerContext";
import { getCachedDeckData } from "./layerDataCache";

export function buildPrecipitationLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, activeLayers, signatures, styles } = context;
  const { precipitationPaint } = styles;
  if (!activeLayers.togglePrecipitation) return [];
  return [
    new ScatterplotLayer<DeckPrecipitationSymbol>({
      id: "fmg-webgl-precipitation",
      data: getCachedDeckData("scatter:precipitation", signatures.byLayer.precipitation, () =>
        buildBinaryPrecipitationData(
          buildPrecipitationSymbols(worldContext, viewContext.focusScope, precipitationPaint.color)
        )
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.position,
      getRadius: datum => datum.radius,
      getFillColor: datum => datum.fillColor,
      radiusUnits: "common",
      stroked: false,
      pickable: true
    })
  ];
}

export function buildWindLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, activeLayers, signatures } = context;
  if (!activeLayers.toggleWinds) return [];
  return [
    new PathLayer<DeckPath>({
      id: "fmg-webgl-winds",
      data: getCachedDeckData("path:winds", signatures.byLayer.winds, () =>
        buildWindPaths(worldContext, viewContext.focusScope, simulationContext.currentMonth)
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPath: datum => datum.path,
      getColor: datum => datum.color,
      getWidth: datum => datum.width,
      widthUnits: "pixels",
      widthMinPixels: 0.5,
      widthMaxPixels: 3,
      capRounded: true,
      jointRounded: true,
      pickable: false
    })
  ];
}
