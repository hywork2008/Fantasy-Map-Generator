import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import { IconLayer, SolidPolygonLayer, TextLayer } from "@deck.gl/layers";
import {
  buildFrontierFortSymbols,
  buildMilitaryBoxPolygons,
  buildMilitaryRegimentSymbols,
  type DeckFrontierFortSymbol,
  type DeckMilitaryBoxPolygon,
  type DeckMilitaryRegimentSymbol
} from "../adapters/deckDataAdapters";
import { getCachedEmojiIconUrl, pickEmojiIconResolution } from "../emojiIconCache";
import { getMilitaryBoxSize } from "../webglStyleExtractors";
import { EMPTY_ICON_URL } from "./iconImages";
import type { DeckLayerContext } from "./layerContext";
import { getCachedDeckData } from "./layerDataCache";
import { getMarkerPinUrl } from "./markerPins";

/** Regiment boxes, then their totals, unit icons and action icons. */
export function buildMilitaryLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, activeLayers, signatures } = context;
  if (!activeLayers.toggleMilitary) return [];
  const militarySize = getMilitaryBoxSize(viewContext);
  const militarySymbols = getCachedDeckData("military:symbols", signatures.byLayer.military, () =>
    buildMilitaryRegimentSymbols(worldContext, viewContext.focusScope, militarySize)
  );
  // Emoji icons are canvas-rasterized (see emojiIconCache.ts) so a single fixed-size raster
  // blurs once zoomed in past its own resolution. Pick a raster tier that covers the icon's
  // actual on-screen footprint at the current zoom, capped like deck.gl's own useDevicePixels.
  const devicePixelCap = Math.min(window.devicePixelRatio || 1, 2);
  const emojiIconResolution = pickEmojiIconResolution(militarySize * 2 * viewContext.scale * devicePixelCap);
  return [
    new SolidPolygonLayer<DeckMilitaryBoxPolygon>({
      id: "fmg-webgl-military",
      data: getCachedDeckData("military:boxes", signatures.byLayer.military, () =>
        buildMilitaryBoxPolygons(worldContext, viewContext.focusScope, militarySize)
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPolygon: datum => datum.polygon,
      getFillColor: datum => datum.fillColor,
      pickable: true
    }),
    new TextLayer<DeckMilitaryRegimentSymbol>({
      id: "fmg-webgl-military-totals",
      data: militarySymbols,
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.totalPosition,
      getText: datum => datum.total,
      getSize: datum => datum.size * 2,
      getColor: () => [255, 255, 255, 255],
      getTextAnchor: "middle",
      getAlignmentBaseline: "center",
      getAngle: datum => datum.angle,
      sizeUnits: "common",
      billboard: false,
      pickable: false
    }),
    // Unit icon (emoji): rendered as a full-color IconLayer via Canvas 2D rasterization.
    // TextLayer uses a monochrome font atlas that flattens emoji to black silhouettes.
    // Filter out data whose emoji URL is not yet ready to avoid "Icon url is missing" errors;
    // fmg:webgl-emoji-icon-ready will trigger a rebuild once the raster is available.
    new IconLayer<DeckMilitaryRegimentSymbol>({
      id: "fmg-webgl-military-icons",
      data: militarySymbols.filter(
        regiment => !regiment.isExternalIcon && !!getCachedEmojiIconUrl(regiment.unitIcon, emojiIconResolution)
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.unitIconPosition,
      getIcon: datum => {
        const url = getCachedEmojiIconUrl(datum.unitIcon, emojiIconResolution) || EMPTY_ICON_URL;
        return {
          // Resolution is folded into the id (not just the url) because deck.gl's IconLayer
          // atlas keys texture slots by id — reusing the same id across resolution tiers would
          // let a stale, lower-res texture survive instead of being swapped for the new one.
          id: `emoji-unit-${datum.unitIcon}-${emojiIconResolution}`,
          url,
          width: emojiIconResolution,
          height: emojiIconResolution,
          anchorX: emojiIconResolution / 2,
          anchorY: emojiIconResolution / 2,
          mask: false
        };
      },
      getSize: datum => datum.size * 2,
      getAngle: datum => datum.angle,
      sizeUnits: "common",
      billboard: false,
      pickable: false
    }),
    new IconLayer<DeckMilitaryRegimentSymbol>({
      id: "fmg-webgl-military-images",
      data: militarySymbols.filter(regiment => regiment.isExternalIcon),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.unitImagePosition,
      getIcon: datum => ({
        id: datum.unitIcon,
        url: datum.unitIcon || EMPTY_ICON_URL,
        width: Math.max(datum.height, 1),
        height: Math.max(datum.height, 1),
        anchorX: Math.max(datum.height, 1) / 2,
        anchorY: Math.max(datum.height, 1) / 2,
        mask: false
      }),
      getSize: datum => datum.height,
      getAngle: datum => datum.angle,
      sizeUnits: "common",
      sizeBasis: "width",
      billboard: false,
      pickable: false
    }),
    // Action status icon (emoji): same canvas-rasterized IconLayer approach.
    // Filter out records not yet ready (see fmg:webgl-emoji-icon-ready for rebuild trigger).
    new IconLayer<DeckMilitaryRegimentSymbol>({
      id: "fmg-webgl-military-actions",
      data: militarySymbols.filter(regiment => !!getCachedEmojiIconUrl(regiment.actionIcon, emojiIconResolution)),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.actionIconPosition,
      getIcon: datum => {
        const url = getCachedEmojiIconUrl(datum.actionIcon, emojiIconResolution) || EMPTY_ICON_URL;
        return {
          id: `emoji-action-${datum.actionIcon}-${emojiIconResolution}`,
          url,
          width: emojiIconResolution,
          height: emojiIconResolution,
          anchorX: emojiIconResolution / 2,
          anchorY: emojiIconResolution / 2,
          mask: false
        };
      },
      getSize: datum => datum.size * 2,
      getAngle: datum => datum.angle,
      sizeUnits: "common",
      billboard: false,
      pickable: false
    })
  ];
}

export function buildFrontierFortLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, activeLayers, signatures } = context;
  if (!activeLayers.toggleFrontierForts) return [];
  const fortData = getCachedDeckData("icons:frontierForts", signatures.byLayer.frontierForts, () =>
    buildFrontierFortSymbols(worldContext, viewContext.focusScope)
  );
  const devicePixelCap = Math.min(window.devicePixelRatio || 1, 2);
  const maxIconSize = fortData.reduce((max, fort) => Math.max(max, fort.iconSize), 12);
  const emojiIconResolution = pickEmojiIconResolution(maxIconSize * viewContext.scale * devicePixelCap);
  return [
    new IconLayer<DeckFrontierFortSymbol>({
      id: "fmg-webgl-frontier-forts",
      data: fortData,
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
    new IconLayer<DeckFrontierFortSymbol>({
      id: "fmg-webgl-frontier-fort-icons",
      data: fortData.filter(fort => !!getCachedEmojiIconUrl(fort.icon, emojiIconResolution)),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPosition: datum => datum.textPosition,
      getIcon: datum => {
        const url = getCachedEmojiIconUrl(datum.icon, emojiIconResolution) || EMPTY_ICON_URL;
        return {
          id: `emoji-frontier-fort-${datum.icon}-${emojiIconResolution}`,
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
    })
  ];
}
