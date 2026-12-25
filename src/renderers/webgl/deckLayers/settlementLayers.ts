import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import { IconLayer, TextLayer } from "@deck.gl/layers";
import { EMBLEM_ICON_RASTER_SIZE } from "@/renderers/emblem-renderer";
import {
  buildBurgIconSymbols,
  buildEmblemIcons,
  buildLabelSymbols,
  colorToRgba,
  type DeckBurgIconSymbol,
  type DeckEmblemIcon,
  type DeckLabelSymbol
} from "../adapters/deckDataAdapters";
import { BURG_ICON_RASTER_SIZE } from "../burgIconRasterCache";
import { BURG_ICON_URLS, EMBLEM_ICON_URL } from "./iconImages";
import type { DeckLayerContext } from "./layerContext";
import { getCachedDeckData } from "./layerDataCache";

export function buildEmblemLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, appServices, activeLayers, signatures, styles } = context;
  const { emblemStyle } = styles;
  if (!activeLayers.toggleEmblems) return [];
  return [
    new IconLayer<DeckEmblemIcon>({
      id: "fmg-webgl-emblems",
      data: getCachedDeckData("icons:emblems", signatures.byLayer.emblems, () =>
        buildEmblemIcons(worldContext, viewContext.focusScope, emblemStyle.sizes, emblemStyle.opacity, appServices)
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.position,
      getIcon: datum =>
        datum.iconUrl
          ? {
              id: datum.id,
              url: datum.iconUrl,
              width: EMBLEM_ICON_RASTER_SIZE,
              height: EMBLEM_ICON_RASTER_SIZE,
              anchorX: EMBLEM_ICON_RASTER_SIZE / 2,
              anchorY: EMBLEM_ICON_RASTER_SIZE / 2,
              mask: false
            }
          : { id: "shield", url: EMBLEM_ICON_URL, width: 128, height: 128, anchorX: 64, anchorY: 64, mask: true },
      getColor: datum => datum.color,
      getSize: datum => datum.size,
      sizeUnits: "common",
      sizeBasis: "width",
      billboard: false,
      pickable: true
    })
  ];
}

export function buildBurgIconLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, options, activeLayers, signatures, styles } = context;
  const { burgIconStyle } = styles;
  if (!activeLayers.toggleBurgIcons || options.includeBurgIcons === false) return [];
  return [
    new IconLayer<DeckBurgIconSymbol>({
      id: "fmg-webgl-burg-icons",
      data: getCachedDeckData("icons:burgs", signatures.byLayer.burgIcons, () =>
        buildBurgIconSymbols(worldContext, viewContext.focusScope, burgIconStyle)
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.position,
      getIcon: datum =>
        datum.iconUrl
          ? {
              id: datum.iconUrl,
              url: datum.iconUrl,
              width: BURG_ICON_RASTER_SIZE,
              height: BURG_ICON_RASTER_SIZE,
              anchorX: BURG_ICON_RASTER_SIZE / 2,
              anchorY: BURG_ICON_RASTER_SIZE / 2,
              mask: datum.mask
            }
          : {
              id: datum.type,
              url: BURG_ICON_URLS[datum.type],
              width: 128,
              height: 128,
              anchorX: 64,
              anchorY: 64,
              mask: true
            },
      getColor: datum => datum.color,
      getSize: datum => datum.size,
      sizeUnits: "common",
      sizeBasis: "width",
      billboard: false,
      pickable: true
    })
  ];
}

export function buildLabelLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, options, activeLayers, signatures, styles } = context;
  const { labelStyle } = styles;
  if (!activeLayers.toggleLabels || options.includeLabels === false) return [];
  return [
    new TextLayer<DeckLabelSymbol>({
      id: "fmg-webgl-labels",
      data: getCachedDeckData("text:labels", signatures.byLayer.labels, () =>
        // State labels remain SVG overlays: their curved textPath is also Label Editor's
        // editable geometry. deck.gl only owns the straight burg labels here.
        buildLabelSymbols(worldContext, viewContext.focusScope, labelStyle, { includeStateLabels: false })
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.position,
      getText: datum => datum.text,
      getSize: datum => datum.size,
      getColor: datum => datum.color,
      getAngle: datum => datum.angle,
      getTextAnchor: "middle",
      getAlignmentBaseline: "center",
      sizeUnits: "common",
      billboard: false,
      pickable: true,
      // fontFamily/outlineColor are layer-wide in deck.gl. Burg labels already share one
      // fallback-compatible style in the built-in presets.
      fontFamily: labelStyle.burgLabels.town?.fontFamily ?? labelStyle.state.fontFamily,
      fontSettings: { sdf: true },
      outlineWidth: 1,
      outlineColor: colorToRgba(labelStyle.burgLabels.town?.haloColor ?? labelStyle.state.haloColor, "#ffffff"),
      // TextLayer's font atlas defaults to ASCII 32-127 only, which silently drops CJK (and any
      // other non-ASCII) glyphs instead of falling back — "auto" makes it scan the actual label
      // text and include whatever characters are really used, matching the SVG renderer (a plain
      // <text> element has no such restriction).
      characterSet: "auto"
    })
  ];
}
