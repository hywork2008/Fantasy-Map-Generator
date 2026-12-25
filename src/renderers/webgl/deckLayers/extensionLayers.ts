import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import { IconLayer, PathLayer, ScatterplotLayer, SolidPolygonLayer } from "@deck.gl/layers";
import type { ExtensionWebglIconDatum, ExtensionWebglPathDatum } from "@/types/extension-api";
import { getExtensionWebglLayers } from "../extensionWebglLayerRegistry";
import type { DeckLayerContext } from "./layerContext";

/** The layers extensions describe with `registerWebglLayers()`. */
export function buildExtensionLayers(context: DeckLayerContext): LayersList {
  const { activeLayers } = context;
  const layers: LayersList = [];
  for (const layer of getExtensionWebglLayers(activeLayers)) {
    if (layer.type === "polygon") {
      layers.push(
        new SolidPolygonLayer({
          id: `fmg-webgl-extension-${layer.id}`,
          data: layer.data,
          coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
          getPolygon: datum => datum.polygon,
          getFillColor: datum => datum.fillColor,
          pickable: layer.pickable ?? false
        })
      );
      continue;
    }

    if (layer.type === "scatter") {
      layers.push(
        new ScatterplotLayer({
          id: `fmg-webgl-extension-${layer.id}`,
          data: layer.data,
          coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
          getPosition: datum => datum.position,
          getFillColor: datum => datum.fillColor,
          getLineColor: datum => datum.lineColor ?? datum.fillColor,
          getRadius: datum => datum.radius,
          getLineWidth: datum => datum.lineWidth ?? 0,
          radiusUnits: layer.radiusUnits ?? "common",
          lineWidthUnits: "pixels",
          stroked: true,
          pickable: layer.pickable ?? false
        })
      );
      continue;
    }

    if (layer.type === "icon") {
      layers.push(
        new IconLayer<ExtensionWebglIconDatum>({
          id: `fmg-webgl-extension-${layer.id}`,
          data: layer.data as ExtensionWebglIconDatum[],
          coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
          getPosition: (datum: ExtensionWebglIconDatum) => datum.position as [number, number],
          getAngle: (datum: ExtensionWebglIconDatum) => (datum.angle * 180) / Math.PI,
          getSize: (datum: ExtensionWebglIconDatum) => datum.size,
          getIcon: (datum: ExtensionWebglIconDatum) => ({
            id: datum.iconUrl,
            url: datum.iconUrl,
            width: 128,
            height: 128,
            anchorX: 64,
            anchorY: 64
          }),
          sizeUnits: "common",
          billboard: false,
          pickable: layer.pickable ?? false
        })
      );
      continue;
    }

    if (layer.type === "path") {
      layers.push(
        new PathLayer<ExtensionWebglPathDatum>({
          id: `fmg-webgl-extension-${layer.id}`,
          data: layer.data as ExtensionWebglPathDatum[],
          coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
          getPath: (datum: ExtensionWebglPathDatum) => datum.path as [number, number][],
          getColor: (datum: ExtensionWebglPathDatum) => datum.color,
          getWidth: (datum: ExtensionWebglPathDatum) => datum.width,
          widthUnits: "pixels",
          pickable: layer.pickable ?? false
        })
      );
    }
  }
  return layers;
}
