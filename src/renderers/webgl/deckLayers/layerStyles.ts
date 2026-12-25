import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { getPresentationStyle, presentationData } from "@/runtime/presentationData";
import { mapDensityCells } from "@/utils/mapScope";
import type { DeckMarkerStyle } from "../adapters/deckDataAdapters";
import {
  getBurgIconStyle,
  getCellLayerOpacities,
  getCoastlinePaint,
  getEmblemStyle,
  getIcePaint,
  getLabelStyle,
  getLakePaint,
  getMarkerStyle,
  getPathDashStyles,
  getPathPaintStyles,
  getPrecipitationPaint,
  getRiverPaint,
  type LayerPaint
} from "../webglStyleExtractors";

/** Every paint and style that the layers and their signatures need, read once for each build. */
export interface DeckLayerStyles {
  oceanFill: string;
  landFill: string;
  lakePaint: Record<string, LayerPaint>;
  coastlinePaint: Record<string, LayerPaint>;
  icePaint: LayerPaint;
  emblemStyle: ReturnType<typeof getEmblemStyle>;
  burgIconStyle: ReturnType<typeof getBurgIconStyle>;
  markerStyle: DeckMarkerStyle;
  labelStyle: ReturnType<typeof getLabelStyle>;
  pathDashStyles: ReturnType<typeof getPathDashStyles>;
  pathPaintStyles: ReturnType<typeof getPathPaintStyles>;
  precipitationPaint: ReturnType<typeof getPrecipitationPaint>;
  precipitationDensityCells: number;
  riverPaint: ReturnType<typeof getRiverPaint>;
  cellLayerOpacities: ReturnType<typeof getCellLayerOpacities>;
}

export function readDeckLayerStyles(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>
): DeckLayerStyles {
  return {
    oceanFill: String(getPresentationStyle(presentationData, "#oceanBase", "fill") ?? "#466eab"),
    landFill: String(getPresentationStyle(presentationData, "#landmass", "fill") ?? "#eef6fb"),
    lakePaint: getLakePaint(viewContext),
    coastlinePaint: getCoastlinePaint(viewContext),
    icePaint: getIcePaint(viewContext),
    emblemStyle: getEmblemStyle(viewContext),
    burgIconStyle: getBurgIconStyle(worldContext, viewContext),
    markerStyle: getMarkerStyle(viewContext),
    labelStyle: getLabelStyle(worldContext, viewContext),
    pathDashStyles: getPathDashStyles(viewContext),
    pathPaintStyles: getPathPaintStyles(viewContext),
    precipitationPaint: getPrecipitationPaint(viewContext),
    precipitationDensityCells: mapDensityCells(worldContext.grid),
    riverPaint: getRiverPaint(viewContext),
    cellLayerOpacities: getCellLayerOpacities(viewContext)
  };
}
