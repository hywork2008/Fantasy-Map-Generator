import type { LayersList } from "@deck.gl/core";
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
      coordinateSystem: "cartesian",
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
      coordinateSystem: "cartesian",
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
