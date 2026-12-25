import type { LayersList } from "@deck.gl/core";
import type { AppServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { WEBGL_MAP_LAYER_TOGGLE_IDS } from "@/renderers/layers";
import { presentationData } from "@/runtime/presentationData";
import { usePopulationOverviewState } from "@/store/populationOverviewState";
import { buildLandMaskPolygons } from "./adapters/deckDataAdapters";
import { buildCellOverlayLayers } from "./deckLayers/cellOverlayLayers";
import { buildPrecipitationLayers, buildWindLayers } from "./deckLayers/climateLayers";
import { buildOceanCurrentLayers, buildSeaCurrentLayers } from "./deckLayers/currentLayers";
import { buildExtensionLayers } from "./deckLayers/extensionLayers";
import { buildGroundLayers, clearOceanDepthCanvas } from "./deckLayers/groundLayers";
import { clearLandTopologyCache, estimateLandTopologyBytes, resolveLandTopology } from "./deckLayers/landTopologyCache";
import type { BuildDeckLayersOptions, DeckLayerContext } from "./deckLayers/layerContext";
import {
  clearLayerData,
  estimateLayerDataBytes,
  getCachedDeckData,
  getDeckLayerDataCacheSize
} from "./deckLayers/layerDataCache";
import { readDeckLayerStyles } from "./deckLayers/layerStyles";
import { buildCellLineLayers, buildCoastlineLayers, buildRouteLayers } from "./deckLayers/lineLayers";
import { buildMarkerLayers } from "./deckLayers/markerLayers";
import { buildFrontierFortLayers, buildMilitaryLayers } from "./deckLayers/militaryLayers";
import { buildBurgIconLayers, buildEmblemLayers, buildLabelLayers } from "./deckLayers/settlementLayers";
import { buildLayerSignatures } from "./deckLayers/signatures/layerSignatures";
import { buildIceLayers, buildLakeLayers, buildRiverLayers } from "./deckLayers/waterLayers";

export {
  clearPendingLandTopologyProjection,
  markLandTopologyProjectionPending,
  primeLandTopologyCache
} from "./deckLayers/landTopologyCache";
export type { BuildDeckLayersOptions } from "./deckLayers/layerContext";
export { getDeckLayerDataCacheSize } from "./deckLayers/layerDataCache";
export { getLandTopologySignature } from "./deckLayers/signatures/landTopologySignature";

export const WEBGL_LAYER_TOGGLES: ReadonlySet<string> = new Set(WEBGL_MAP_LAYER_TOGGLE_IDS);

export function clearDeckLayerDataCache(): void {
  clearLayerData();
  clearLandTopologyCache();
  clearOceanDepthCanvas();
}

/**
 * Approximate resident bytes of renderer-owned projection caches (layer data + land topology CSR).
 * Used by `npm run perf:webgl-layers` (§13 / P3-2); not a precise heap profiler.
 */
export function estimateDeckLayerProjectionBytes(): {
  readonly cacheEntries: number;
  readonly layerDataBytes: number;
  readonly landTopologyBytes: number;
  readonly totalBytes: number;
} {
  const layerDataBytes = estimateLayerDataBytes();
  const landTopologyBytes = estimateLandTopologyBytes();
  return {
    cacheEntries: getDeckLayerDataCacheSize(),
    layerDataBytes,
    landTopologyBytes,
    totalBytes: layerDataBytes + landTopologyBytes
  };
}

/**
 * The deck.gl layers of the map, from bottom to top. The order is the stacking order on screen and
 * follows the SVG renderer's (initViewLayers.ts).
 */
export function buildDeckLayers(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  appServices: AppServices,
  options: BuildDeckLayersOptions = {}
): LayersList {
  const { activeLayers } = presentationData;
  const styles = readDeckLayerStyles(worldContext, viewContext);
  const combatDeathWindow = usePopulationOverviewState.getState().deathWindow;
  const signatures = buildLayerSignatures({
    worldContext,
    viewContext,
    activeLayers,
    styles,
    combatDeathWindow,
    revisionProjection: options.revisionProjection
  });
  const land = resolveLandTopology(worldContext, viewContext, signatures.landGeometrySignature);
  const landMaskPolygons = getCachedDeckData("land-mask", signatures.landMask, () =>
    buildLandMaskPolygons(worldContext, viewContext.focusScope, appServices)
  );
  const context: DeckLayerContext = {
    worldContext,
    viewContext,
    appServices,
    options,
    activeLayers,
    styles,
    signatures,
    combatDeathWindow,
    ...land,
    landMaskPolygons,
    hasLandMask: landMaskPolygons.length > 0
  };

  return [
    ...buildGroundLayers(context),
    ...buildCellOverlayLayers(context),
    ...buildPrecipitationLayers(context),
    ...buildLakeLayers(context),
    ...buildIceLayers(context),
    ...buildSeaCurrentLayers(context),
    ...buildOceanCurrentLayers(context),
    ...buildWindLayers(context),
    ...buildExtensionLayers(context),
    ...buildRiverLayers(context),
    ...buildCellLineLayers(context),
    ...buildCoastlineLayers(context),
    ...buildRouteLayers(context),
    // After rivers/borders/coastline/routes and before labels, as #emblems and #icons are in SVG.
    ...buildEmblemLayers(context),
    ...buildBurgIconLayers(context),
    ...buildMarkerLayers(context),
    ...buildLabelLayers(context),
    // Armies must render on top of all of the above, as the #armies <g> does in SVG.
    ...buildMilitaryLayers(context),
    // Last, as #frontierForts is appended right after #markers/#armies in SVG.
    ...buildFrontierFortLayers(context)
  ];
}
