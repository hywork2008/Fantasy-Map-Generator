import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import { IconLayer } from "@deck.gl/layers";
import { buildMarkerSymbols, type DeckMarkerSymbol } from "../adapters/deckDataAdapters";
import { getCachedEmojiIconUrl, pickEmojiIconResolution } from "../emojiIconCache";
import { markExternalIconFailed } from "../externalIconFailureCache";
import { EMPTY_ICON_URL } from "./iconImages";
import type { DeckLayerContext } from "./layerContext";
import { getCachedDeckData } from "./layerDataCache";
import { getMarkerPinUrl } from "./markerPins";

/** Marker pins, then their emoji or image. */
export function buildMarkerLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, activeLayers, signatures, styles } = context;
  const { markerStyle } = styles;
  if (!activeLayers.toggleMarkers) return [];
  const markerData = getCachedDeckData("icons:markers", signatures.byLayer.markers, () =>
    buildMarkerSymbols(worldContext, viewContext.focusScope, markerStyle)
  );
  const devicePixelCap = Math.min(window.devicePixelRatio || 1, 2);
  const maxIconSize = markerData.reduce((max, marker) => Math.max(max, marker.iconSize), 12);
  const emojiIconResolution = pickEmojiIconResolution(maxIconSize * markerStyle.scale * devicePixelCap);
  return [
    new IconLayer<DeckMarkerSymbol>({
      id: "fmg-webgl-markers",
      data: markerData,
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.position,
      getIcon: datum => ({
        id: `pin:${datum.pin}:${datum.fillColor}:${datum.strokeColor}`,
        url: getMarkerPinUrl(datum.pin, datum.fillColor, datum.strokeColor),
        width: 30,
        height: 30,
        anchorX: 15,
        anchorY: 30,
        mask: false
      }),
      getSize: datum => datum.size,
      sizeUnits: "common",
      sizeBasis: "width",
      billboard: false,
      pickable: true
    }),
    new IconLayer<DeckMarkerSymbol>({
      id: "fmg-webgl-marker-icons",
      data: markerData.filter(
        marker => !marker.isExternalIcon && marker.icon && !!getCachedEmojiIconUrl(marker.icon, emojiIconResolution)
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.textPosition,
      getIcon: datum => {
        const url = getCachedEmojiIconUrl(datum.icon, emojiIconResolution) || EMPTY_ICON_URL;
        return {
          id: `emoji-marker-${datum.icon}-${emojiIconResolution}`,
          url,
          width: emojiIconResolution,
          height: emojiIconResolution,
          anchorX: emojiIconResolution / 2,
          anchorY: emojiIconResolution / 2,
          mask: false
        };
      },
      getSize: datum => datum.iconSize,
      sizeUnits: "pixels",
      billboard: false,
      pickable: false
    }),
    new IconLayer<DeckMarkerSymbol>({
      id: "fmg-webgl-marker-images",
      data: markerData.filter(marker => marker.isExternalIcon),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.imagePosition,
      getIcon: datum => ({
        id: datum.icon,
        url: datum.icon || EMPTY_ICON_URL,
        width: Math.max(datum.iconSize, 1),
        height: Math.max(datum.iconSize, 1),
        anchorX: Math.max(datum.iconSize, 1) / 2,
        anchorY: Math.max(datum.iconSize, 1) / 2,
        mask: false
      }),
      getSize: datum => datum.iconSize,
      sizeUnits: "pixels",
      sizeBasis: "width",
      billboard: false,
      pickable: false,
      onIconError: context => markExternalIconFailed(context.url)
    })
  ];
}
