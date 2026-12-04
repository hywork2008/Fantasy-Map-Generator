import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import {
  MaskExtension,
  type MaskExtensionProps,
  PathStyleExtension,
  type PathStyleExtensionProps
} from "@deck.gl/extensions";
import {
  BitmapLayer,
  IconLayer,
  PathLayer,
  type PathLayerProps,
  PolygonLayer,
  ScatterplotLayer,
  SolidPolygonLayer,
  type SolidPolygonLayerProps,
  TextLayer
} from "@deck.gl/layers";
import type { AppServices } from "../../context/appServices";
import { simulationContext } from "../../context/simulationContext";
import type { ViewContext } from "../../context/viewContext";
import type { WorldContext } from "../../context/worldContext";
import { getCombatDeathsByCell, getPopulationLossSimDay } from "../../generators/populationLossTracker";
import { precipitationDisplaySignature } from "../../generators/precipitationDisplay";
import { getOceanPathsCacheSize, renderOceanDepthToOffscreenCanvas } from "../../renderers/ocean-layers";
import { getPresentationStyle, presentationData } from "../../runtime/presentationData";
import { getWorldLandConnectionCurrent } from "../../services/worldLandConnectionRuntime";
import { useOptionsState } from "../../store/optionsState";
import { usePopulationOverviewState } from "../../store/populationOverviewState";
import type { ExtensionWebglIconDatum, ExtensionWebglPathDatum } from "../../types/extension-api";
import { riverDrawZoom } from "../../utils/riverShape";
import { isCellInScope } from "../core/focusScope";
import { EMBLEM_ICON_RASTER_SIZE } from "../emblem-renderer";
import {
  buildBackgroundPolygons,
  buildBinaryPrecipitationData,
  buildBiomesPolygons,
  buildBorderPaths,
  buildBurgIconSymbols,
  buildCellOutlinePaths,
  buildCoastalHabitatPolygons,
  buildCoastlinePaths,
  buildCombatDeathsPolygons,
  buildCulturePolygons,
  buildDangerPolygons,
  buildDivisionBoundaryPaths,
  buildEmblemIcons,
  buildEnclosurePolygons,
  buildFrontierFortSymbols,
  buildGridPaths,
  buildHeightPolygons,
  buildIcePolygons,
  buildLabelSymbols,
  buildLakeOutlinePaths,
  buildLakePolygons,
  buildLandCellGeometry,
  buildLandMaskPolygons,
  buildLandPolygonsBase,
  buildLavaFlowPolygons,
  buildMarkerSymbols,
  buildMilitaryBoxPolygons,
  buildMilitaryRegimentSymbols,
  buildOceanCurrentIntensityPolygons,
  buildOceanCurrentPaths,
  buildPopulationPolygons,
  buildPrecipitationSymbols,
  buildProvincePolygons,
  buildReligionPolygons,
  buildRiverPolygons,
  buildRoutePaths,
  buildSeaCurrentCellPolygons,
  buildStatePolygons,
  buildTemperaturePolygons,
  buildWindPaths,
  buildZonePolygons,
  colorToRgba,
  type DeckBurgIconStyle,
  type DeckBurgIconSymbol,
  type DeckBurgIconType,
  type DeckCellPolygon,
  type DeckDivisionBoundaryKind,
  type DeckEmblemIcon,
  type DeckEmblemType,
  type DeckFeaturePolygon,
  type DeckFrontierFortSymbol,
  type DeckHeightStyle,
  type DeckIcePolygon,
  type DeckLabelStyle,
  type DeckLabelSymbol,
  type DeckLandCellGeometry,
  type DeckLandMaskPolygon,
  type DeckMarkerStyle,
  type DeckMarkerSymbol,
  type DeckMilitaryBoxPolygon,
  type DeckMilitaryRegimentSymbol,
  type DeckPath,
  type DeckPosition,
  type DeckPrecipitationSymbol,
  type DeckRiverPolygon,
  type DeckSeaCurrentPolygon,
  getSeaCurrentColor
} from "./adapters/deckDataAdapters";
import { BURG_ICON_RASTER_SIZE, getBurgIconRasterCacheVersion } from "./burgIconRasterCache";
import { getEmblemIconCacheVersion } from "./emblemIconCache";
import { getCachedEmojiIconUrl, getEmojiIconCacheVersion, pickEmojiIconResolution } from "./emojiIconCache";
import { getExtensionWebglLayers } from "./extensionWebglLayerRegistry";
import { getExternalIconFailureCacheVersion, markExternalIconFailed } from "./externalIconFailureCache";
import type { FlatLandTopology, LandGeometryProjection } from "./flatLandTopology";
import { inProcessLandTopologyProjectionAdapter } from "./landTopologyProjectionAdapter";
import { buildRegisteredLandRouteLayers } from "./registeredLandRouteLayers";
import {
  getBurgIconStyle,
  getCellLayerOpacities,
  getCoastlinePaint,
  getEmblemStyle,
  getHeightStyle,
  getIcePaint,
  getLabelStyle,
  getLakePaint,
  getMarkerStyle,
  getMilitaryBoxSize,
  getPathDashStyles,
  getPathPaintStyles,
  getPrecipitationPaint,
  getRiverPaint,
  type LayerPaint
} from "./webglStyleExtractors";
import { getWebglTopicRevisionSignature, type WebglRevisionProjection } from "./webglTopicRevisions";

type PolygonBuilder = (
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  landCells?: LandGeometryProjection
) => DeckCellPolygon[];
type PathBuilder = (
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  styles: PathStyles
) => DeckPath[];

interface PathStyles {
  dashStyles: ReturnType<typeof getPathDashStyles>;
  paintStyles: ReturnType<typeof getPathPaintStyles>;
}
type CachedDeckData =
  | DeckBurgIconSymbol[]
  | DeckCellPolygon[]
  | DeckEmblemIcon[]
  | DeckFrontierFortSymbol[]
  | DeckIcePolygon[]
  | DeckLabelSymbol[]
  | DeckLandCellGeometry[]
  | DeckLandMaskPolygon[]
  | DeckMarkerSymbol[]
  | DeckMilitaryBoxPolygon[]
  | DeckMilitaryRegimentSymbol[]
  | DeckPath[]
  | DeckPrecipitationSymbol[]
  | DeckRiverPolygon[]
  | DeckSeaCurrentPolygon[];

interface CachedDeckDataEntry<T extends CachedDeckData> {
  signature: string;
  data: T;
}

const deckLayerDataCache = new Map<string, CachedDeckDataEntry<CachedDeckData>>();
const landTopologyCache: { signature: string; topology: FlatLandTopology | null } = { signature: "", topology: null };
const pendingLandTopologySignatures = new Set<string>();
const emptyLandTopology: FlatLandTopology = {
  cellIds: new Uint32Array(),
  polygonOffsets: new Uint32Array([0]),
  coordinates: new Float32Array(),
  isFringe: new Uint8Array()
};

/** Module-level cache for the ocean-depth offscreen canvas (not in deckLayerDataCache because HTMLCanvasElement is not CachedDeckData). */
const oceanDepthCanvasCache: { signature: string; canvas: HTMLCanvasElement | null } = { signature: "", canvas: null };

const WEBGL_POLYGON_LAYERS: Array<{
  toggle: string;
  id: string;
  build: PolygonBuilder;
  boundary?: DeckDivisionBoundaryKind;
  maskLand?: boolean;
}> = [
  {
    toggle: "toggleHeight",
    id: "height",
    build: (world, view, landCells) => buildHeightPolygons(world, view.focusScope, getHeightStyle(view), landCells)
  },
  {
    toggle: "toggleBiomes",
    id: "biomes",
    build: (world, view, landCells) =>
      buildBiomesPolygons(world, view.focusScope, landCells, getCellLayerOpacities(view).biomes),
    maskLand: true
  },
  {
    toggle: "toggleCoastalHabitats",
    id: "coastalHabitats",
    build: (world, view) =>
      buildCoastalHabitatPolygons(world, view.focusScope, getCellLayerOpacities(view).coastalHabitats)
  },
  {
    toggle: "toggleReligions",
    id: "religions",
    build: (world, view, landCells) =>
      buildReligionPolygons(world, view.focusScope, landCells, getCellLayerOpacities(view).religions),
    boundary: "religion",
    maskLand: true
  },
  {
    toggle: "toggleCultures",
    id: "cultures",
    build: (world, view, landCells) =>
      buildCulturePolygons(world, view.focusScope, landCells, getCellLayerOpacities(view).cultures),
    boundary: "culture",
    maskLand: true
  },
  {
    toggle: "toggleStates",
    id: "states",
    build: (world, view, landCells) =>
      buildStatePolygons(
        world,
        view.focusScope,
        landCells,
        getCellLayerOpacities(view).states,
        view.diplomacySelectedStateId
      ),
    boundary: "state",
    maskLand: true
  },
  {
    toggle: "toggleProvinces",
    id: "provinces",
    build: (world, view, landCells) =>
      buildProvincePolygons(world, view.focusScope, landCells, getCellLayerOpacities(view).provinces),
    boundary: "province",
    maskLand: true
  },
  {
    toggle: "toggleZones",
    id: "zones",
    build: (world, view, landCells) =>
      buildZonePolygons(world, view.focusScope, landCells, getCellLayerOpacities(view).zones),
    maskLand: true
  },
  {
    toggle: "toggleTemperature",
    id: "temperature",
    build: (world, view) => buildTemperaturePolygons(world, view.focusScope, getCellLayerOpacities(view).temperature)
  },
  {
    toggle: "togglePopulation",
    id: "population",
    build: (world, view, landCells) =>
      buildPopulationPolygons(world, view.focusScope, landCells, getCellLayerOpacities(view).population),
    maskLand: true
  },
  {
    toggle: "toggleDanger",
    id: "danger",
    build: (world, view) => buildDangerPolygons(world, view.focusScope, getCellLayerOpacities(view).danger),
    maskLand: false
  },
  {
    // Stacked with other cell polygons (before military icons) so regiments paint on top.
    toggle: "toggleCombatDeaths",
    id: "combatDeaths",
    build: (world, view) => {
      const deathWindow = usePopulationOverviewState.getState().deathWindow;
      return buildCombatDeathsPolygons(world, view.focusScope, getCombatDeathsByCell(deathWindow), 0.7);
    },
    maskLand: false
  }
];

const WEBGL_PATH_LAYERS: Array<{ toggle: string; id: string; build: PathBuilder }> = [
  { toggle: "toggleCells", id: "cells", build: (world, view) => buildCellOutlinePaths(world, view.focusScope) },
  { toggle: "toggleGrid", id: "grid", build: (world, view) => buildGridPaths(world, view.focusScope) },
  {
    toggle: "toggleBorders",
    id: "borders",
    build: (world, view, styles) =>
      buildBorderPaths(
        world,
        view.focusScope,
        {
          state: styles.dashStyles.stateBorders,
          province: styles.dashStyles.provinceBorders
        },
        {
          state: styles.paintStyles.stateBorders,
          province: styles.paintStyles.provinceBorders
        }
      )
  },
  {
    toggle: "toggleRoutes",
    id: "routes",
    build: (world, view, styles) =>
      buildRoutePaths(
        world,
        view.focusScope,
        {
          roads: styles.dashStyles.roads,
          trails: styles.dashStyles.trails,
          searoutes: styles.dashStyles.searoutes,
          railways: styles.dashStyles.railways
        },
        {
          roads: styles.paintStyles.roads,
          trails: styles.paintStyles.trails,
          searoutes: styles.paintStyles.searoutes,
          railways: styles.paintStyles.railways
        }
      )
  }
];

const PATH_STYLE_EXTENSION = new PathStyleExtension({ dash: true, highPrecisionDash: true });
const SOLID_DASH_ARRAY = [0, 0] as const;
const LAND_MASK_ID = "fmg-webgl-land-mask";
const LAND_MASK_EXTENSION = new MaskExtension();

export const WEBGL_LAYER_TOGGLES = new Set([
  ...WEBGL_POLYGON_LAYERS.map(layer => layer.toggle),
  ...WEBGL_PATH_LAYERS.map(layer => layer.toggle),
  "toggleRivers",
  "toggleBurgIcons",
  "toggleIce",
  "toggleEmblems",
  "toggleMarkers",
  "toggleMilitary",
  "toggleFrontierForts",
  "toggleLabels",
  "toggleEnclosure",
  "toggleSeaCurrents",
  "toggleOceanCurrents",
  "toggleWinds"
]);

const EMBLEM_ICON_URL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><path fill="white" d="M64 6l46 16v35c0 31-19 53-46 65-27-12-46-34-46-65V22z"/></svg>'
)}`;
const BURG_ICON_URLS: Record<DeckBurgIconType, string> = {
  burg: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><circle fill="white" cx="64" cy="64" r="54"/></svg>'
  )}`,
  anchor: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><path fill="white" d="M58 14h12v16h24v12H70v49c12-3 22-11 29-23l10 6c-10 21-26 33-45 39-19-6-35-18-45-39l10-6c7 12 17 20 29 23V42H34V30h24z"/></svg>'
  )}`
};
// A 1×1 transparent PNG used as a placeholder while real icon images are being loaded/rasterized.
// Must NOT be an SVG data URL: createImageBitmap() rejects SVGs without explicit natural dimensions
// (width/height attributes), which crashes the WebGL renderer and triggers SVG mode fallback.
const EMPTY_ICON_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVQI12NgAAIABQAABjE+ibYAAAAASUVORK5CYII=";

export function clearDeckLayerDataCache(): void {
  deckLayerDataCache.clear();
  landTopologyCache.signature = "";
  landTopologyCache.topology = null;
  pendingLandTopologySignatures.clear();
}

/** Lets an asynchronous projection adapter prevent the synchronous fallback from blocking a frame. */
export function markLandTopologyProjectionPending(signature: string): void {
  pendingLandTopologySignatures.add(signature);
}

/** Publishes a revision-fixed topology returned by an asynchronous projection adapter. */
export function primeLandTopologyCache(signature: string, topology: FlatLandTopology): void {
  landTopologyCache.signature = signature;
  landTopologyCache.topology = topology;
  pendingLandTopologySignatures.delete(signature);
}

/** Restores the synchronous fallback after a worker projection failure. */
export function clearPendingLandTopologyProjection(signature: string): void {
  pendingLandTopologySignatures.delete(signature);
}

export function getDeckLayerDataCacheSize(): number {
  return deckLayerDataCache.size;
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
  let layerDataBytes = 0;
  for (const entry of deckLayerDataCache.values()) {
    layerDataBytes += estimateCachedDeckDataBytes(entry.data);
  }
  const topology = landTopologyCache.topology;
  const landTopologyBytes = topology
    ? topology.cellIds.byteLength + topology.polygonOffsets.byteLength + topology.coordinates.byteLength
    : 0;
  return {
    cacheEntries: deckLayerDataCache.size,
    layerDataBytes,
    landTopologyBytes,
    totalBytes: layerDataBytes + landTopologyBytes
  };
}

function estimateCachedDeckDataBytes(data: CachedDeckData): number {
  // Per-datum object overhead is environment-dependent; count payload-ish fields only.
  let bytes = 0;
  // Binary attribute bags (e.g. precipitation) are non-enumerable on the array.
  const binaryAttributes = (data as { attributes?: Record<string, { value?: ArrayBufferView }> }).attributes;
  if (binaryAttributes) {
    for (const attr of Object.values(binaryAttributes)) {
      if (attr?.value && ArrayBuffer.isView(attr.value)) bytes += attr.value.byteLength;
    }
  }
  for (const item of data) {
    bytes += 64; // rough object shell
    if (!item || typeof item !== "object") continue;
    const record = item as unknown as Record<string, unknown>;
    for (const value of Object.values(record)) {
      if (ArrayBuffer.isView(value)) {
        bytes += (value as ArrayBufferView).byteLength;
      } else if (Array.isArray(value)) {
        // polygon / path positions: number[][] or number[]
        bytes += value.length * 16;
        for (const nested of value) {
          if (Array.isArray(nested)) bytes += nested.length * 8;
        }
      } else if (typeof value === "string") {
        bytes += value.length * 2;
      } else if (typeof value === "number" || typeof value === "boolean") {
        bytes += 8;
      }
    }
  }
  return bytes;
}

export interface BuildDeckLayersOptions {
  readonly includeLabels?: boolean;
  readonly includeBurgIcons?: boolean;
  readonly includeRoutes?: boolean;
  /** O(1) cache invalidation for data written through WorldRuntime. */
  readonly revisionProjection?: WebglRevisionProjection;
}

export function buildDeckLayers(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  appServices: AppServices,
  options: BuildDeckLayersOptions = {}
): LayersList {
  const { activeLayers } = presentationData;
  const oceanFill = String(getPresentationStyle(presentationData, "#oceanBase", "fill") ?? "#466eab");
  const landFill = String(getPresentationStyle(presentationData, "#landmass", "fill") ?? "#eef6fb");
  const oceanColor = colorToRgba(oceanFill, "#466eab");
  const lakePaint = getLakePaint(viewContext);
  const coastlinePaint = getCoastlinePaint(viewContext);
  const icePaint = getIcePaint(viewContext);
  const emblemStyle = getEmblemStyle(viewContext);
  const burgIconStyle = getBurgIconStyle(worldContext, viewContext);
  const markerStyle = getMarkerStyle(viewContext);
  const labelStyle = getLabelStyle(worldContext, viewContext);
  const pathDashStyles = getPathDashStyles(viewContext);
  const pathPaintStyles = getPathPaintStyles(viewContext);
  const precipitationPaint = getPrecipitationPaint(viewContext);
  const precipitationPointsOption = useOptionsState.getState().points;
  const riverPaint = getRiverPaint(viewContext);
  const cellLayerOpacities = getCellLayerOpacities(viewContext);
  const signatures = buildLayerSignatures(
    worldContext,
    viewContext,
    oceanFill,
    landFill,
    activeLayers,
    {
      lakePaint,
      coastlinePaint,
      icePaint,
      emblemStyle,
      burgIconStyle,
      markerStyle,
      labelStyle,
      pathDashStyles,
      pathPaintStyles,
      precipitationPaint,
      precipitationPointsOption,
      riverPaint,
      cellLayerOpacities
    },
    options.revisionProjection
  );
  // Shared land topology is renderer-derived CSR data: all land overlays share a single flat
  // coordinate buffer, then materialize only their own semantic/color projection. Precipitation
  // intentionally uses grid-cell circles instead of this mesh, matching the SVG renderer.
  // Checked before the call below: while pending, getCachedLandTopology() returns the last
  // resolved topology (stale-while-revalidate) rather than blocking the frame or going blank —
  // that data is intentionally NOT the same as this signature's eventual resolved result, so it
  // must never be cached under the same signature every land-derived layer will use once the
  // projection actually resolves. Revision-based signatures don't change between "still pending"
  // and "resolved" for the same commit, so without this tag the stale-topology render would
  // poison getCachedDeckData()'s cache for that signature permanently: every later render, even
  // long after the real topology arrives, would keep hitting the stale cached entry.
  const isLandTopologyPending = pendingLandTopologySignatures.has(signatures.landGeometrySignature);
  const landCells = getCachedLandTopology(signatures.landGeometrySignature, () =>
    inProcessLandTopologyProjectionAdapter.project(buildLandCellGeometry(worldContext, viewContext.focusScope))
  );
  const landTopologySuffix = isLandTopologyPending ? "|topo:pending" : "";
  const landMaskPolygons = getCachedDeckData("land-mask", signatures.landMask, () =>
    buildLandMaskPolygons(worldContext, viewContext.focusScope, appServices)
  );
  const hasLandMask = landMaskPolygons.length > 0;
  const layers: LayersList = [
    new SolidPolygonLayer<DeckCellPolygon>({
      id: "fmg-webgl-background",
      data: getCachedDeckData("background", signatures.background, () => buildBackgroundPolygons(worldContext)),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPolygon: datum => datum.polygon,
      getFillColor: () => oceanColor,
      pickable: false
    }),
    // Ocean depth gradient rendered as a BitmapLayer from the same offscreen canvas that SVG mode
    // uses (same curveBasisClosed paths, same #ecf2f9 overlay, same cumulative opacity stacking).
    // This gives pixel-identical appearance to the SVG canvas effect.
    // The canvas is cached in oceanDepthCanvasCache (separate from deckLayerDataCache because
    // HTMLCanvasElement is not a CachedDeckData array type) and is only re-generated — and
    // re-uploaded to the GPU as a WebGL texture — when the ocean path data actually changes.
    ...(() => {
      const oceanPathSignature = signatures.oceanDepth;
      if (oceanDepthCanvasCache.signature !== oceanPathSignature) {
        oceanDepthCanvasCache.canvas = renderOceanDepthToOffscreenCanvas(
          worldContext.graphWidth,
          worldContext.graphHeight
        );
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
    })(),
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
    ...(hasLandMask
      ? [
          createLandMaskedPolygonLayer({
            id: "fmg-webgl-land",
            data: getCachedDeckData("land", `${signatures.land}${landTopologySuffix}`, () =>
              buildLandPolygonsBase(
                worldContext,
                viewContext.focusScope,
                landFill,
                landCells,
                cellLayerOpacities.landmass
              )
            ),
            coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
            getPolygon: datum => datum.polygon,
            getFillColor: datum => datum.fillColor,
            pickable: true
          })
        ]
      : [
          new SolidPolygonLayer<DeckCellPolygon>({
            id: "fmg-webgl-land",
            data: getCachedDeckData("land", `${signatures.land}${landTopologySuffix}`, () =>
              buildLandPolygonsBase(
                worldContext,
                viewContext.focusScope,
                landFill,
                landCells,
                cellLayerOpacities.landmass
              )
            ),
            coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
            getPolygon: datum => datum.polygon,
            getFillColor: datum => datum.fillColor,
            pickable: true
          })
        ])
  ];

  for (const layer of WEBGL_POLYGON_LAYERS) {
    if (!activeLayers[layer.toggle]) continue;
    const shouldMask = layer.id === "height" ? !getHeightStyle(viewContext).includeOcean : layer.maskLand;
    const layerSignature = `${signatures.byLayer[layer.id]}${landTopologySuffix}`;
    layers.push(
      shouldMask && hasLandMask
        ? createLandMaskedPolygonLayer({
            id: `fmg-webgl-${layer.id}`,
            data: getCachedDeckData(`polygon:${layer.id}`, layerSignature, () =>
              layer.build(worldContext, viewContext, landCells)
            ),
            coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
            getPolygon: datum => datum.polygon,
            getFillColor: datum => datum.fillColor,
            pickable: true
          })
        : new SolidPolygonLayer<DeckCellPolygon>({
            id: `fmg-webgl-${layer.id}`,
            data: getCachedDeckData(`polygon:${layer.id}`, layerSignature, () =>
              layer.build(worldContext, viewContext, landCells)
            ),
            coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
            getPolygon: datum => datum.polygon,
            getFillColor: datum => datum.fillColor,
            pickable: true
          })
    );
    if (layer.boundary) {
      const boundary = layer.boundary;
      layers.push(
        createDashedPathLayer({
          id: `fmg-webgl-${layer.id}-boundaries`,
          data: getCachedDeckData(`boundary:${layer.boundary}`, signatures.byLayer[`${layer.id}-boundaries`], () =>
            buildDivisionBoundaryPaths(
              worldContext,
              viewContext.focusScope,
              boundary,
              boundary === "state"
                ? pathDashStyles.stateBorders
                : boundary === "province"
                  ? pathDashStyles.provinceBorders
                  : undefined,
              boundary === "state"
                ? pathPaintStyles.stateBorders
                : boundary === "province"
                  ? pathPaintStyles.provinceBorders
                  : undefined
            )
          ),
          coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
          getPath: datum => datum.path,
          getColor: datum => datum.color,
          getWidth: datum => datum.width,
          widthUnits: "pixels",
          widthMinPixels: 0.35,
          widthMaxPixels: 2.5,
          jointRounded: true,
          capRounded: true,
          extensions: [PATH_STYLE_EXTENSION],
          getDashArray: datum => datum.dashArray ?? SOLID_DASH_ARRAY,
          pickable: false
        })
      );
    }
  }

  if (activeLayers.togglePrecipitation) {
    layers.push(
      new ScatterplotLayer<DeckPrecipitationSymbol>({
        id: "fmg-webgl-precipitation",
        data: getCachedDeckData("scatter:precipitation", signatures.byLayer.precipitation, () =>
          buildBinaryPrecipitationData(
            buildPrecipitationSymbols(
              worldContext,
              viewContext.focusScope,
              precipitationPaint.color,
              precipitationPointsOption
            )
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
    );
  }

  if (activeLayers.toggleLakes) {
    const lavaFill = lakePaint.lava?.fill ?? lakePaint.freshwater.fill;
    layers.push(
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
    );
  }

  if (activeLayers.toggleIce) {
    layers.push(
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
    );
  }

  if (activeLayers.toggleSeaCurrents) {
    // Wall-clock read directly here (not cached/signature-derived): this is the only per-frame
    // state in the whole layer, so the animation loop (seaCurrentsAnimation.ts) can re-invoke
    // buildDeckLayers every frame while the toggle is on and get a fresh accessor each time,
    // without ever busting the geometry cache above. No loop runs, and this block is entirely
    // skipped, whenever the toggle is off.
    const seaCurrentTimeSeconds = performance.now() / 1000;
    layers.push(
      new SolidPolygonLayer<DeckSeaCurrentPolygon>({
        id: "fmg-webgl-sea-currents",
        data: getCachedDeckData("polygon:seaCurrents", signatures.byLayer.seaCurrents, () =>
          buildSeaCurrentCellPolygons(worldContext, viewContext.focusScope)
        ),
        coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
        getPolygon: datum => datum.polygon,
        getFillColor: datum => getSeaCurrentColor(datum.phase, seaCurrentTimeSeconds),
        // getFillColor's output depends on seaCurrentTimeSeconds, not on `data` (which is cached
        // and intentionally unchanged frame to frame) — deck.gl only recomputes an accessor's GPU
        // attribute when `data` changes unless told otherwise, so without this the color attribute
        // would silently freeze on first paint even though a fresh closure is passed every frame.
        updateTriggers: { getFillColor: seaCurrentTimeSeconds },
        pickable: false
      })
    );
  }

  if (activeLayers.toggleOceanCurrents) {
    // Two visualizations of the same grid.cells.currentAngle/currentSpeed field — see
    // OptionsState.oceanCurrentRenderMode's doc comment. "path" skips zero-speed cells (nothing
    // to draw for a zero-length line), so "intensity" exists specifically to give calm regions
    // full, gapless coverage instead of reading as an indistinguishable gap.
    // Distinct ids per mode (not one shared id) — deck.gl matches layers across frames by id and
    // reuses the previous instance's GPU/attribute state when the id is unchanged. Swapping the
    // layer *class* (SolidPolygonLayer <-> PathLayer) under the same id corrupts that reused state
    // (observed as "Cannot read properties of undefined (reading 'shaderInputs')"). Separate ids
    // make mode switches a clean unmount-then-mount instead of an in-place type change.
    if (useOptionsState.getState().oceanCurrentRenderMode === "intensity") {
      layers.push(
        new SolidPolygonLayer<DeckCellPolygon>({
          id: "fmg-webgl-ocean-currents-intensity",
          data: getCachedDeckData("polygon:oceanCurrentsIntensity", signatures.byLayer.oceanCurrents, () =>
            buildOceanCurrentIntensityPolygons(worldContext, viewContext.focusScope)
          ),
          coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
          getPolygon: datum => datum.polygon,
          getFillColor: datum => datum.fillColor,
          pickable: false
        })
      );
    } else {
      layers.push(
        new PathLayer<DeckPath>({
          id: "fmg-webgl-ocean-currents-path",
          data: getCachedDeckData("path:oceanCurrents", signatures.byLayer.oceanCurrents, () =>
            buildOceanCurrentPaths(worldContext, viewContext.focusScope)
          ),
          coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
          getPath: datum => datum.path,
          getColor: datum => datum.color,
          getWidth: datum => datum.width,
          widthUnits: "pixels",
          widthMinPixels: 0.5,
          widthMaxPixels: 3,
          capRounded: true,
          pickable: false
        })
      );
    }
  }

  if (activeLayers.toggleWinds) {
    layers.push(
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
    );
  }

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

  if (activeLayers.toggleRivers) {
    layers.push(
      hasLandMask
        ? createLandMaskedPolygonLayer<DeckRiverPolygon>({
            id: "fmg-webgl-rivers",
            data: getCachedDeckData("polygon:rivers", signatures.byLayer.rivers, () =>
              buildRiverPolygons(
                worldContext,
                viewContext.focusScope,
                riverPaint.color,
                riverDrawZoom(viewContext.scale)
              )
            ),
            coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
            getPolygon: datum => datum.polygon,
            getFillColor: datum => datum.fillColor,
            pickable: true
          })
        : new SolidPolygonLayer<DeckRiverPolygon>({
            id: "fmg-webgl-rivers",
            data: getCachedDeckData("polygon:rivers", signatures.byLayer.rivers, () =>
              buildRiverPolygons(
                worldContext,
                viewContext.focusScope,
                riverPaint.color,
                riverDrawZoom(viewContext.scale)
              )
            ),
            coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
            getPolygon: datum => datum.polygon,
            getFillColor: datum => datum.fillColor,
            pickable: true
          })
    );
  }

  const addPathLayer = (layer: (typeof WEBGL_PATH_LAYERS)[number]): void => {
    if (!activeLayers[layer.toggle]) return;
    layers.push(
      createDashedPathLayer({
        id: `fmg-webgl-${layer.id}`,
        data: getCachedDeckData(`path:${layer.id}`, signatures.byLayer[layer.id], () =>
          layer.build(worldContext, viewContext, {
            dashStyles: pathDashStyles,
            paintStyles: pathPaintStyles
          })
        ),
        coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
        getPath: datum => datum.path,
        getColor: datum => datum.color,
        getWidth: datum => datum.width,
        widthUnits: "pixels",
        widthMinPixels: 0.5,
        widthMaxPixels: layer.id === "rivers" ? 10 : 4,
        jointRounded: true,
        capRounded: true,
        extensions: [PATH_STYLE_EXTENSION],
        getDashArray: datum => datum.dashArray ?? SOLID_DASH_ARRAY,
        // Keep picking behavior unchanged: a route or border remains selectable inside a visual gap.
        dashGapPickable: true,
        pickable: true
      })
    );
  };

  for (const layer of WEBGL_PATH_LAYERS) {
    // Render routes separately after the coastline. This gives route picking and visual stacking
    // the same precedence as SVG mode without moving cells, grids, or borders above the coastline.
    if (layer.id === "routes") continue;
    addPathLayer(layer);
  }

  layers.push(
    new PathLayer<DeckPath>({
      id: "fmg-webgl-coastline",
      data: getCachedDeckData("features:coastline", signatures.byLayer.coastline, () =>
        buildCoastlinePaths(
          worldContext,
          viewContext.focusScope,
          appServices,
          group => coastlinePaint[group]?.stroke ?? coastlinePaint.sea_island.stroke,
          group => coastlinePaint[group]?.strokeWidth ?? coastlinePaint.sea_island.strokeWidth
        )
      ),
      coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
      getPath: datum => datum.path,
      getColor: datum => datum.color,
      getWidth: datum => datum.width,
      widthUnits: "pixels",
      widthMinPixels: 0.25,
      widthMaxPixels: 4,
      jointRounded: true,
      capRounded: true,
      pickable: true
    })
  );

  const routesLayer = WEBGL_PATH_LAYERS.find(layer => layer.id === "routes");
  // viewMesh renders routes as terrain-following Three.js lines rather than baking them into
  // the flat terrain bitmap, where they would remain painted onto the surface.
  if (routesLayer && options.includeRoutes !== false) addPathLayer(routesLayer);
  if (activeLayers.toggleRoutes && options.includeRoutes !== false) {
    const physical = getWorldLandConnectionCurrent(worldContext, useOptionsState.getState().distanceUnit);
    if (physical) {
      const connectionIds = worldContext.pack.routes
        .filter(
          r =>
            r.registeredConnectionId !== undefined &&
            (!viewContext.focusScope || (r.cells ?? []).some(c => isCellInScope(viewContext.focusScope, c)))
        )
        .map(r => r.registeredConnectionId!);
      const built = buildRegisteredLandRouteLayers(
        physical.snapshot,
        physical.current,
        { ...physical.scene, connectionIds },
        {
          roadColor: [...pathPaintStyles.roads] as [number, number, number, number],
          bridgeColor: [...pathPaintStyles.roads] as [number, number, number, number]
        }
      );
      if ("layers" in built) layers.push(...built.layers);
    }
  }

  // Pushed after rivers/borders/coastline/routes (and before labels) to match the SVG renderer's
  // stacking order, where #emblems and #icons are appended after #routes and before #labels
  // in initViewLayers.ts.
  if (activeLayers.toggleEmblems) {
    layers.push(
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
    );
  }

  if (activeLayers.toggleBurgIcons && options.includeBurgIcons !== false) {
    layers.push(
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
    );
  }

  if (activeLayers.toggleMarkers) {
    const markerData = getCachedDeckData("icons:markers", signatures.byLayer.markers, () =>
      buildMarkerSymbols(worldContext, viewContext.focusScope, markerStyle)
    );
    const devicePixelCap = Math.min(window.devicePixelRatio || 1, 2);
    const maxIconSize = markerData.reduce((max, marker) => Math.max(max, marker.iconSize), 12);
    const emojiIconResolution = pickEmojiIconResolution(maxIconSize * markerStyle.scale * devicePixelCap);
    layers.push(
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
    );
  }

  if (activeLayers.toggleLabels && options.includeLabels !== false) {
    layers.push(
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
    );
  }

  // Pushed after rivers/borders/routes/coastline/labels (and before nothing else) to match the SVG
  // renderer's stacking order, where the #armies <g> is appended after #rivers/#borders/#routes/
  // #coastline/#icons/#labels in initViewLayers.ts — armies must render on top of all of them.
  if (activeLayers.toggleMilitary) {
    const militarySize = getMilitaryBoxSize(viewContext);
    const militarySymbols = getCachedDeckData("military:symbols", signatures.byLayer.military, () =>
      buildMilitaryRegimentSymbols(worldContext, viewContext.focusScope, militarySize)
    );
    // Emoji icons are canvas-rasterized (see emojiIconCache.ts) so a single fixed-size raster
    // blurs once zoomed in past its own resolution. Pick a raster tier that covers the icon's
    // actual on-screen footprint at the current zoom, capped like deck.gl's own useDevicePixels.
    const devicePixelCap = Math.min(window.devicePixelRatio || 1, 2);
    const emojiIconResolution = pickEmojiIconResolution(militarySize * 2 * viewContext.scale * devicePixelCap);
    layers.push(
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
    );
  }

  // Pushed after armies (last in the stack today), matching the SVG renderer's stacking order,
  // where #frontierForts is appended right after #markers/#armies in initViewLayers.ts.
  if (activeLayers.toggleFrontierForts) {
    const fortData = getCachedDeckData("icons:frontierForts", signatures.byLayer.frontierForts, () =>
      buildFrontierFortSymbols(worldContext, viewContext.focusScope)
    );
    const devicePixelCap = Math.min(window.devicePixelRatio || 1, 2);
    const maxIconSize = fortData.reduce((max, fort) => Math.max(max, fort.iconSize), 12);
    const emojiIconResolution = pickEmojiIconResolution(maxIconSize * viewContext.scale * devicePixelCap);
    layers.push(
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
    );
  }

  return layers;
}

function getCachedDeckData<T extends CachedDeckData>(key: string, signature: string, build: () => T): T {
  const cached = deckLayerDataCache.get(key);
  if (cached?.signature === signature) return cached.data as T;
  const data = build();
  deckLayerDataCache.set(key, { signature, data });
  return data;
}

function getCachedLandTopology(signature: string, build: () => FlatLandTopology): FlatLandTopology {
  if (landTopologyCache.signature !== signature || !landTopologyCache.topology) {
    // A fresh projection for this signature is still in flight (e.g. every frame of a vertex
    // drag). Keep showing the last resolved topology instead of an empty placeholder so
    // land-derived layers don't flash to bare ocean/lake color on every intermediate frame —
    // only the very first render before anything has ever resolved has nothing to fall back to.
    if (pendingLandTopologySignatures.has(signature)) return landTopologyCache.topology ?? emptyLandTopology;
    landTopologyCache.signature = signature;
    landTopologyCache.topology = build();
  }
  return landTopologyCache.topology;
}

/**
 * PathLayer's constructor type does not infer extension props, so accept the combined props here
 * and retain the extension's typed getDashArray accessor at the call site.
 */
function createDashedPathLayer(
  props: PathLayerProps<DeckPath> & PathStyleExtensionProps<DeckPath>
): PathLayer<DeckPath, PathStyleExtensionProps<DeckPath>> {
  return new PathLayer<DeckPath, PathStyleExtensionProps<DeckPath>>(props);
}

/** Applies the curved island mask to a land-derived polygon layer. */
function createLandMaskedPolygonLayer<T extends DeckCellPolygon | DeckRiverPolygon>(
  props: SolidPolygonLayerProps<T>
): SolidPolygonLayer<T, MaskExtensionProps> {
  const maskedProps: SolidPolygonLayerProps<T> & MaskExtensionProps = {
    ...props,
    extensions: [LAND_MASK_EXTENSION],
    maskId: LAND_MASK_ID,
    // A land cell may cross the coastline. Clip its fragments rather than only testing its anchor.
    maskByInstance: false
  };
  return new SolidPolygonLayer<T, MaskExtensionProps>(maskedProps);
}

/** Wraps a computation so it runs at most once per `buildLayerSignatures()` call, on first use. */
function memo<T>(compute: () => T): () => T {
  let cached: T | undefined;
  let computed = false;
  return () => {
    if (!computed) {
      cached = compute();
      computed = true;
    }
    return cached as T;
  };
}

interface SignatureStyles {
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
  precipitationPointsOption: number;
  riverPaint: ReturnType<typeof getRiverPaint>;
  cellLayerOpacities: ReturnType<typeof getCellLayerOpacities>;
}

/**
 * Only computes a `byLayer` signature (each an O(cells) hash) for currently active layers, and
 * reuses the paint/style objects `buildDeckLayers()` already computed instead of recalling the
 * webglStyleExtractors.ts getters a second time — toggling one layer used to re-hash all ~24 keys.
 */
function buildLayerSignatures(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  oceanFill: string,
  landFill: string,
  activeLayers: Record<string, boolean>,
  styles: SignatureStyles,
  revisionProjection: WebglRevisionProjection | undefined
): {
  background: string;
  land: string;
  landGeometrySignature: string;
  landMask: string;
  oceanDepth: string;
  byLayer: Record<string, string>;
} {
  const { pack, grid, biomesData, mapId, graphWidth, graphHeight } = worldContext;
  const scope = getFocusScopeSignature(viewContext);

  const stableKey = `${mapId}|${scope}|selected:${viewContext.diplomacySelectedStateId ?? "none"}`;
  const revisionSignature = (
    topics: Parameters<typeof getWebglTopicRevisionSignature>[2],
    legacyFallback: () => string,
    volatileKey = ""
  ) => getWebglTopicRevisionSignature(revisionProjection, `${stableKey}|${volatileKey}`, topics, legacyFallback);
  const geometry = memo(() =>
    revisionSignature(
      ["map.topology"],
      () => `${pointListSignature(pack.vertices?.p)}|${nestedNumberListSignature(pack.cells?.v)}`
    )
  );
  const landGeometry = memo(() => getLandTopologySignature(worldContext, viewContext, revisionProjection));
  const gridGeometry = memo(() =>
    revisionSignature(
      ["map.topology"],
      () => `${pointListSignature(grid.vertices?.p)}|${nestedNumberListSignature(grid.cells?.v)}`
    )
  );
  const gridHeights = memo(() => revisionSignature(["map.physical"], () => numberListSignature(grid.cells?.h)));
  const states = memo(() =>
    revisionSignature(
      ["map.politics"],
      () =>
        `${numberListSignature(pack.cells?.state)}|${colorListSignature(pack.states)}|${diplomacyStateSignature(
          pack.states,
          viewContext.diplomacySelectedStateId
        )}`
    )
  );
  const provinces = memo(() =>
    revisionSignature(
      ["map.politics"],
      () => `${numberListSignature(pack.cells?.province)}|${colorListSignature(pack.provinces)}`
    )
  );
  const cultures = memo(() =>
    revisionSignature(
      ["map.politics"],
      () => `${numberListSignature(pack.cells?.culture)}|${colorListSignature(pack.cultures)}`
    )
  );
  const religions = memo(() =>
    revisionSignature(
      ["map.politics"],
      () => `${numberListSignature(pack.cells?.religion)}|${colorListSignature(pack.religions)}`
    )
  );

  const byLayer: Record<string, string> = {};
  const setIfActive = (
    key: string,
    toggle: string,
    topics: Parameters<typeof getWebglTopicRevisionSignature>[2] | null,
    compute: () => string,
    volatileKey = ""
  ) => {
    if (!activeLayers[toggle]) return;
    byLayer[key] = topics ? revisionSignature(topics, compute, `${key}|${volatileKey}`) : compute();
  };

  setIfActive(
    "height",
    "toggleHeight",
    ["map.topology", "map.physical", "presentation.styles"],
    () => `${gridGeometry()}|${gridHeights()}|${landGeometry()}|${heightStyleSignature(getHeightStyle(viewContext))}`
  );
  setIfActive(
    "biomes",
    "toggleBiomes",
    ["map.topology", "map.physical", "presentation.styles"],
    () =>
      `${landGeometry()}|${numberListSignature(pack.cells?.biomeCode)}|${stringListSignature(biomesData.color)}|${stringListSignature(biomesData.keys)}|op:${styles.cellLayerOpacities.biomes}`
  );
  setIfActive(
    "coastalHabitats",
    "toggleCoastalHabitats",
    ["map.topology", "map.physical", "presentation.styles"],
    () =>
      `${geometry()}|${numberListSignature(pack.cells?.coastalHabitat)}|${numberListSignature(pack.cells?.nearshoreHabitat)}|op:${styles.cellLayerOpacities.coastalHabitats}`
  );
  setIfActive(
    "religions",
    "toggleReligions",
    ["map.topology", "map.politics", "presentation.styles"],
    () => `${landGeometry()}|${religions()}|op:${styles.cellLayerOpacities.religions}`
  );
  setIfActive(
    "religions-boundaries",
    "toggleReligions",
    ["map.topology", "map.politics"],
    () => `${landGeometry()}|${religions()}`
  );
  setIfActive(
    "cultures",
    "toggleCultures",
    ["map.topology", "map.politics", "presentation.styles"],
    () => `${landGeometry()}|${cultures()}|op:${styles.cellLayerOpacities.cultures}`
  );
  setIfActive(
    "cultures-boundaries",
    "toggleCultures",
    ["map.topology", "map.politics"],
    () => `${landGeometry()}|${cultures()}`
  );
  setIfActive(
    "states",
    "toggleStates",
    ["map.topology", "map.politics", "presentation.styles"],
    () => `${landGeometry()}|${states()}|op:${styles.cellLayerOpacities.states}`
  );
  setIfActive(
    "states-boundaries",
    "toggleStates",
    ["map.topology", "map.politics", "presentation.styles"],
    () =>
      `${landGeometry()}|${states()}|${pathDashStyleSignature(styles.pathDashStyles, ["stateBorders"])}|${pathPaintStyleSignature(styles.pathPaintStyles, ["stateBorders"])}`
  );
  setIfActive(
    "provinces",
    "toggleProvinces",
    ["map.topology", "map.politics", "presentation.styles"],
    () => `${landGeometry()}|${provinces()}|op:${styles.cellLayerOpacities.provinces}`
  );
  setIfActive(
    "provinces-boundaries",
    "toggleProvinces",
    ["map.topology", "map.politics", "presentation.styles"],
    () =>
      `${landGeometry()}|${provinces()}|${pathDashStyleSignature(styles.pathDashStyles, ["provinceBorders"])}|${pathPaintStyleSignature(styles.pathPaintStyles, ["provinceBorders"])}`
  );
  setIfActive(
    "zones",
    "toggleZones",
    ["map.topology", "map.annotations", "presentation.styles"],
    () => `${landGeometry()}|${zonesSignature(pack.zones)}|op:${styles.cellLayerOpacities.zones}`
  );
  setIfActive(
    "temperature",
    "toggleTemperature",
    // simulation.cells: grid.cells.seasonalTemp is recomputed monthly by seasonal-climate.tick
    // (src/generators/seasonalClimate.ts) and marks that topic — see
    // docs/plan/seasonal-temperature-variation.md.
    ["map.topology", "map.physical", "simulation.cells", "presentation.styles"],
    () =>
      `${geometry()}|${numberListSignature(pack.cells?.g)}|${numberListSignature(grid.cells?.seasonalTemp ?? grid.cells?.temp)}|op:${styles.cellLayerOpacities.temperature}`
  );
  setIfActive(
    "population",
    "togglePopulation",
    ["map.topology", "simulation.cells", "presentation.styles"],
    () =>
      `${landGeometry()}|${numberListSignature(pack.cells?.pop)}|${numberListSignature(pack.cells?.capacity)}|scale:${useOptionsState.getState().populationColorScale}|op:${styles.cellLayerOpacities.population}`
  );
  if (activeLayers.togglePrecipitation) {
    const rainSignature = precipitationDisplaySignature(worldContext);
    setIfActive(
      "precipitation",
      "togglePrecipitation",
      ["map.topology", "map.physical", "simulation.cells", "presentation.styles"],
      () =>
        `${gridGeometry()}|centers:${pointListSignature(grid.points)}|${gridHeights()}|${numberListSignature(grid.cells?.prec)}|${colorSignature(styles.precipitationPaint.color)}|points:${styles.precipitationPointsOption}|rain:${rainSignature}`,
      `points:${styles.precipitationPointsOption}|rain:${rainSignature}`
    );
  }
  setIfActive(
    "danger",
    "toggleDanger",
    ["map.topology", "simulation.cells", "presentation.styles"],
    () => `${landGeometry()}|${numberListSignature(pack.cells?.danger)}|op:${styles.cellLayerOpacities.danger}`
  );
  setIfActive("combatDeaths", "toggleCombatDeaths", null, () => {
    const deathWindow = usePopulationOverviewState.getState().deathWindow;
    const byCell = getCombatDeathsByCell(deathWindow);
    let parts = `${landGeometry()}|win:${deathWindow}|day:${getPopulationLossSimDay()}|n:${byCell.size}`;
    for (const [cellId, people] of byCell) {
      parts += `|${cellId}:${Math.round(people)}`;
    }
    return parts;
  });
  setIfActive(
    "enclosure",
    "toggleEnclosure",
    ["map.topology", "map.physical"],
    () => `${geometry()}|${numberListSignature(pack.cells?.enclosure)}`
  );
  setIfActive(
    "lakes",
    "toggleLakes",
    ["map.topology", "map.physical", "presentation.styles"],
    () => `${geometry()}|${featuresSignature(pack.features, "lake")}|${paintSignature(styles.lakePaint)}`
  );
  setIfActive(
    "lakes-outlines",
    "toggleLakes",
    ["map.topology", "map.physical", "presentation.styles"],
    () => `${geometry()}|${featuresSignature(pack.features, "lake")}|${paintSignature(styles.lakePaint)}`
  );
  setIfActive(
    "lava-flows",
    "toggleLakes",
    ["map.topology", "map.physical", "presentation.styles"],
    () =>
      `${geometry()}|${riversSignature(pack.lavaFlows)}|${colorSignature(styles.lakePaint.lava?.fill ?? styles.lakePaint.freshwater.fill)}`
  );
  setIfActive(
    "ice",
    "toggleIce",
    ["map.physical", "presentation.styles"],
    () => `${scope}|${iceSignature(pack.ice)}|${paintSignature({ ice: styles.icePaint })}`
  );
  setIfActive(
    "emblems",
    "toggleEmblems",
    ["map.politics", "map.settlements", "presentation.styles"],
    () =>
      `${scope}|${emblemsSignature(pack.states, pack.provinces, pack.burgs)}|${emblemStyleSignature(styles.emblemStyle)}|icons:${getEmblemIconCacheVersion()}`,
    `icons:${getEmblemIconCacheVersion()}`
  );
  // Zoom-dependent style (visibleGroups / dampened sizes) must live in volatileKey: when a
  // revisionProjection is present, getWebglTopicRevisionSignature ignores the legacy compute()
  // string and only hashes topic revisions + volatileKey. Without style there, the empty
  // burg/label projection built at scale=1 (all groups below minZoom) is cached forever and
  // zooming never reveals icons or labels — the hybrid-mode "Icons/Labels on but empty" bug.
  const burgIconStyleKey = burgIconStyleSignature(styles.burgIconStyle);
  const labelStyleKey = labelStyleSignature(styles.labelStyle);
  const markerStyleKey = markerStyleSignature(styles.markerStyle);
  setIfActive(
    "burgIcons",
    "toggleBurgIcons",
    ["map.settlements", "presentation.styles"],
    () => `${scope}|${burgIconsSignature(pack.burgs)}|${burgIconStyleKey}|icons:${getBurgIconRasterCacheVersion()}`,
    `icons:${getBurgIconRasterCacheVersion()}|${burgIconStyleKey}`
  );
  setIfActive(
    "markers",
    "toggleMarkers",
    ["map.annotations", "presentation.styles"],
    () =>
      `${scope}|${markersSignature(pack.markers)}|${markerStyleKey}|failed:${getExternalIconFailureCacheVersion()}|emoji:${getEmojiIconCacheVersion()}`,
    `failed:${getExternalIconFailureCacheVersion()}|emoji:${getEmojiIconCacheVersion()}|${markerStyleKey}`
  );
  setIfActive(
    "military",
    "toggleMilitary",
    ["simulation.military", "presentation.styles"],
    () =>
      `${scope}|${militarySignature(pack.states)}|size:${getMilitaryBoxSize(viewContext)}|emoji:${getEmojiIconCacheVersion()}`,
    `size:${getMilitaryBoxSize(viewContext)}|emoji:${getEmojiIconCacheVersion()}`
  );
  setIfActive(
    "frontierForts",
    "toggleFrontierForts",
    ["map.politics", "map.settlements", "presentation.styles"],
    () => `${scope}|${frontierFortsSignature(pack.frontierForts, pack.states)}|emoji:${getEmojiIconCacheVersion()}`,
    `emoji:${getEmojiIconCacheVersion()}`
  );
  setIfActive(
    "labels",
    "toggleLabels",
    ["map.topology", "map.politics", "map.settlements", "presentation.styles"],
    // states() (cell membership + color) is included because state label rotation is approximated
    // from each state's cell geometry (computeStateOrientationAngles in deckDataAdapters.ts) — a
    // border edit that doesn't move `state.pole`/`center` would otherwise leave a stale angle.
    () => `${scope}|${labelsSignature(pack.states, pack.burgs)}|${states()}|${labelStyleKey}`,
    labelStyleKey
  );
  setIfActive("cells", "toggleCells", ["map.topology"], () => geometry());
  setIfActive(
    "grid",
    "toggleGrid",
    ["map.topology"],
    () => `${geometry()}|${nestedNumberListSignature(pack.cells?.c)}`
  );
  setIfActive(
    "rivers",
    "toggleRivers",
    ["map.networks", "presentation.styles"],
    () =>
      `${mapId}|${scope}|${riversSignature(pack.rivers)}|${colorSignature(styles.riverPaint.color)}|zoom:${riverDrawZoom(viewContext.scale)}`,
    `zoom:${riverDrawZoom(viewContext.scale)}`
  );
  setIfActive(
    "borders",
    "toggleBorders",
    ["map.topology", "map.politics", "presentation.styles"],
    () =>
      `${landGeometry()}|${states()}|${provinces()}|${nestedNumberListSignature(pack.cells?.c)}|${pathDashStyleSignature(styles.pathDashStyles, ["stateBorders", "provinceBorders"])}|${pathPaintStyleSignature(styles.pathPaintStyles, ["stateBorders", "provinceBorders"])}`
  );
  setIfActive(
    "routes",
    "toggleRoutes",
    ["map.networks", "presentation.styles"],
    () =>
      `${mapId}|${scope}|${routesSignature(pack.routes)}|${pathDashStyleSignature(styles.pathDashStyles, ["roads", "trails", "searoutes", "railways"])}|${pathPaintStyleSignature(styles.pathPaintStyles, ["roads", "trails", "searoutes", "railways"])}`
  );
  // Geometry/phase only, matching buildSeaCurrentCellPolygons — color is time-driven and
  // recomputed every animation frame in the layer push below, never part of this signature.
  setIfActive(
    "seaCurrents",
    "toggleSeaCurrents",
    ["map.topology", "map.networks"],
    () => `${mapId}|${scope}|${geometry()}|${routesSignature(pack.routes)}`
  );
  setIfActive(
    "oceanCurrents",
    "toggleOceanCurrents",
    ["map.topology", "map.physical"],
    () =>
      `${mapId}|${scope}|${gridGeometry()}|${numberListSignature(grid.cells?.currentAngle)}|${numberListSignature(grid.cells?.currentSpeed)}|${numberListSignature(grid.cells?.waterTemp)}`
  );

  // Runtime-derived from options.winds + terrain; the simulation month selects the field.
  setIfActive(
    "winds",
    "toggleWinds",
    ["map.topology", "map.physical", "simulation.cells"],
    () => `${mapId}|${scope}|${gridGeometry()}|${numberListSignature(grid.cells?.h)}`,
    `${JSON.stringify(worldContext.options?.winds)}|${worldContext.options?.axialTilt}|m${simulationContext.currentMonth}`
  );

  // The coastline layer always renders (not toggle-gated), so its signature is always needed.
  byLayer.coastline = revisionSignature(
    ["map.topology", "map.physical", "presentation.styles"],
    () => `${geometry()}|${featuresSignature(pack.features, "island")}|${paintSignature(styles.coastlinePaint)}`,
    "coastline"
  );

  return {
    background: revisionSignature(
      ["map.identity", "presentation.styles"],
      () => `${mapId}|${graphWidth}x${graphHeight}|${oceanFill}`,
      `background:${oceanFill}`
    ),
    land: revisionSignature(
      ["map.topology", "map.physical", "presentation.styles"],
      () => `${landGeometry()}|${landFill}|${styles.cellLayerOpacities.landmass}`,
      `land:${landFill}:${styles.cellLayerOpacities.landmass}`
    ),
    landGeometrySignature: landGeometry(),
    // geometry() is included so coastline/lake vertex edits (which move pack.vertices.p without
    // changing feature.vertices membership, so featuresSignature alone is unaffected) invalidate
    // the cached land mask polygon, matching the `land`/`byLayer.coastline` signatures above.
    landMask: revisionSignature(
      ["map.topology", "map.physical"],
      () =>
        `${geometry()}|${scope}|${featuresSignature(pack.features, "island")}|lakes:${featuresSignature(pack.features, "lake")}`,
      "land-mask"
    ),
    oceanDepth: revisionSignature(
      ["map.identity", "map.topology", "map.physical"],
      () => `ocean-depth|${mapId}|paths:${getOceanPathsCacheSize()}|${graphWidth}x${graphHeight}`,
      `ocean-depth|paths:${getOceanPathsCacheSize()}|${graphWidth}x${graphHeight}`
    ),
    byLayer
  };
}

/** Cache key shared by synchronous and asynchronously prepared land topology projections. */
export function getLandTopologySignature(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  revisionProjection: WebglRevisionProjection | undefined
): string {
  const { pack, mapId } = worldContext;
  const stableKey = `${mapId}|${getFocusScopeSignature(viewContext)}|selected:${viewContext.diplomacySelectedStateId ?? "none"}`;
  return getWebglTopicRevisionSignature(
    revisionProjection,
    stableKey,
    ["map.topology", "map.physical"],
    () =>
      `${pointListSignature(pack.vertices?.p)}|${nestedNumberListSignature(pack.cells?.v)}|h:${numberListSignature(
        pack.cells?.h
      )}`
  );
}

function getMarkerPinUrl(pin: string, fill: string, stroke: string): string {
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30" width="30" height="30"><g transform="scale(1, -1) translate(0, -30)">${getMarkerPinSvg(pin, fill, stroke)}</g></svg>`
  )}`;
}

function getMarkerPinSvg(pin: string, fill: string, stroke: string): string {
  switch (pin) {
    case "pin":
      return `<path d="m 15,3 c -5.5,0 -9.7,4.09 -9.7,9.3 0,6.8 9.7,17 9.7,17 0,0 9.7,-10.2 9.7,-17 C 24.7,7.09 20.5,3 15,3 Z" fill="${fill}" stroke="${stroke}"/>`;
    case "square":
      return `<path d="m 20,25 -5,4 -5,-4 z" fill="${stroke}"/><path d="M 5,5 H 25 V 25 H 5 Z" fill="${fill}" stroke="${stroke}"/>`;
    case "squarish":
      return `<path d="m 5,5 h 20 v 20 h -6 l -4,4 -4,-4 H 5 Z" fill="${fill}" stroke="${stroke}" />`;
    case "diamond":
      return `<path d="M 2,15 15,1 28,15 15,29 Z" fill="${fill}" stroke="${stroke}" />`;
    case "hex":
      return `<path d="M 15,29 4.61,21 V 9 L 15,3 25.4,9 v 12 z" fill="${fill}" stroke="${stroke}" />`;
    case "hexy":
      return `<path d="M 15,29 6,21 5,8 15,4 25,8 24,21 Z" fill="${fill}" stroke="${stroke}" />`;
    case "shieldy":
      return `<path d="M 15,29 6,21 5,7 c 0,0 5,-3 10,-3 5,0 10,3 10,3 l -1,14 z" fill="${fill}" stroke="${stroke}" />`;
    case "shield":
      return `<path d="M 4.6,5.2 H 25 v 6.7 A 20.3,20.4 0 0 1 15,29 20.3,20.4 0 0 1 4.6,11.9 Z" fill="${fill}" stroke="${stroke}" />`;
    case "pentagon":
      return `<path d="M 4,16 9,4 h 12 l 5,12 -11,13 z" fill="${fill}" stroke="${stroke}" />`;
    case "heptagon":
      return `<path d="M 15,29 6,22 4,12 10,4 h 10 l 6,8 -2,10 z" fill="${fill}" stroke="${stroke}" />`;
    case "circle":
      return `<circle cx="15" cy="15" r="11" fill="${fill}" stroke="${stroke}" />`;
    case "no":
      return "";
    default:
      return `<path d="M6,19 l9,10 L24,19" fill="${stroke}" stroke="none" /><circle cx="15" cy="15" r="10" fill="${fill}" stroke="${stroke}"/>`;
  }
}

function getFocusScopeSignature(viewContext: Readonly<ViewContext>): string {
  const scope = viewContext.focusScope;
  if (!scope) return "all";
  return `${scope.kind}:${scope.id}:${scope.stateId}:${setSignature(scope.cellIds)}:${setSignature(scope.gridCellIds)}`;
}

function setSignature(values: ReadonlySet<number>): string {
  let hash = 2166136261;
  for (const value of values) hash = hashNumber(hash, value);
  return `${values.size}:${hash >>> 0}`;
}

function numberListSignature(values: ArrayLike<number> | undefined): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (let index = 0; index < values.length; index++) hash = hashNumber(hash, values[index] ?? 0);
  return `${values.length}:${hash >>> 0}`;
}

function nestedNumberListSignature(values: ArrayLike<ArrayLike<number>> | undefined): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (let index = 0; index < values.length; index++) {
    const row = values[index];
    hash = hashNumber(hash, row?.length ?? 0);
    if (!row) continue;
    for (let innerIndex = 0; innerIndex < row.length; innerIndex++) hash = hashNumber(hash, row[innerIndex] ?? 0);
  }
  return `${values.length}:${hash >>> 0}`;
}

function pointListSignature(values: ArrayLike<DeckPosition> | undefined): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (let index = 0; index < values.length; index++) {
    const point = values[index];
    hash = hashNumber(hash, point?.[0] ?? 0);
    hash = hashNumber(hash, point?.[1] ?? 0);
  }
  return `${values.length}:${hash >>> 0}`;
}

function stringListSignature(values: ArrayLike<string> | undefined): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (let index = 0; index < values.length; index++) hash = hashString(hash, values[index] ?? "");
  return `${values.length}:${hash >>> 0}`;
}

function colorListSignature(values: ReadonlyArray<{ color?: string }> | undefined): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (const value of values) hash = hashString(hash, value?.color ?? "");
  return `${values.length}:${hash >>> 0}`;
}

/**
 * State colours normally depend only on their own colour. While the Diplomacy Editor is open,
 * they instead depend on each state's relation to the selected state, so those values must also
 * participate in the cache signature.
 */
function diplomacyStateSignature(
  states: ReadonlyArray<{ diplomacy?: readonly unknown[] }> | undefined,
  selectedStateId: number | null
): string {
  if (selectedStateId === null) return "diplomacy:none";
  const relations = (states ?? []).map(state => {
    const relation = state.diplomacy?.[selectedStateId];
    return typeof relation === "string" ? relation : "";
  });
  return `diplomacy:${selectedStateId}:${relations.join(",")}`;
}

function zonesSignature(
  values: ReadonlyArray<{ cells?: number[]; color?: string; hidden?: boolean }> | undefined
): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (const zone of values) {
    hash = hashString(hash, zone?.color ?? "");
    hash = hashNumber(hash, zone?.hidden ? 1 : 0);
    hash = hashNumber(hash, zone?.cells?.length ?? 0);
    for (const cellId of zone?.cells ?? []) hash = hashNumber(hash, cellId);
  }
  return `${values.length}:${hash >>> 0}`;
}

function featuresSignature(
  values:
    | ReadonlyArray<{ i?: number; type?: string; group?: string; firstCell?: number; vertices?: number[] }>
    | undefined,
  type: "lake" | "island"
): string {
  if (!values) return "0:0";
  let count = 0;
  let hash = 2166136261;
  for (const feature of values) {
    if (!feature || feature.type !== type) continue;
    count++;
    hash = hashNumber(hash, feature.i ?? 0);
    hash = hashString(hash, feature.group ?? "");
    hash = hashNumber(hash, feature.firstCell ?? 0);
    hash = hashNumber(hash, feature.vertices?.length ?? 0);
    for (const vertexId of feature.vertices ?? []) hash = hashNumber(hash, vertexId);
  }
  return `${count}:${hash >>> 0}`;
}

function iceSignature(
  values:
    | ReadonlyArray<{
        i?: number;
        type?: string;
        cellId?: number;
        points?: [number, number][];
        offset?: [number, number];
      }>
    | undefined
): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (const ice of values) {
    hash = hashNumber(hash, ice?.i ?? 0);
    hash = hashString(hash, ice?.type ?? "");
    hash = hashNumber(hash, ice?.cellId ?? -1);
    hash = hashNumber(hash, ice?.offset?.[0] ?? 0);
    hash = hashNumber(hash, ice?.offset?.[1] ?? 0);
    hash = hashNumber(hash, ice?.points?.length ?? 0);
    for (const point of ice?.points ?? []) {
      hash = hashNumber(hash, point[0]);
      hash = hashNumber(hash, point[1]);
    }
  }
  return `${values.length}:${hash >>> 0}`;
}

function heightStyleSignature(style: DeckHeightStyle): string {
  return `${style.scheme ?? ""}:${style.opacity}:${style.includeOcean ? 1 : 0}`;
}

function emblemStyleSignature(style: { opacity: number; sizes: Record<DeckEmblemType, number> }): string {
  return `${style.opacity}:${style.sizes.state}:${style.sizes.province}:${style.sizes.burg}`;
}

function emblemsSignature(
  states: ReadonlyArray<{
    i?: number;
    removed?: boolean;
    center?: number;
    pole?: [number, number];
    color?: string;
    coa?: { size?: number; x?: number; y?: number } | null;
  }>,
  provinces: ReadonlyArray<{
    i?: number;
    removed?: boolean;
    center?: number;
    pole?: [number, number];
    color?: string;
    coa?: { size?: number; x?: number; y?: number } | null;
  }>,
  burgs: ReadonlyArray<{
    i?: number;
    removed?: boolean;
    cell?: number;
    state?: number;
    x?: number;
    y?: number;
    group?: string;
    coa?: { size?: number; x?: number; y?: number } | null;
  }>
): string {
  let count = 0;
  let hash = 2166136261;
  for (const item of states) {
    if (!item.i || item.removed || !item.coa || item.coa.size === 0) continue;
    count++;
    hash = hashEmblemItem(hash, "state", item);
  }
  for (const item of provinces) {
    if (!item.i || item.removed || !item.coa || item.coa.size === 0) continue;
    count++;
    hash = hashEmblemItem(hash, "province", item);
  }
  for (const item of burgs) {
    if (!item.i || item.removed || !item.coa || item.coa.size === 0) continue;
    count++;
    hash = hashEmblemItem(hash, "burg", item);
  }
  return `${count}:${hash >>> 0}`;
}

function burgIconsSignature(
  burgs: ReadonlyArray<{
    i?: number;
    removed?: boolean;
    cell?: number;
    x?: number;
    y?: number;
    group?: string;
    port?: number;
  }>
): string {
  let count = 0;
  let hash = 2166136261;
  for (const burg of burgs) {
    if (!burg.i || burg.removed) continue;
    count++;
    hash = hashNumber(hash, burg.i);
    hash = hashNumber(hash, burg.cell ?? 0);
    hash = hashNumber(hash, burg.x ?? 0);
    hash = hashNumber(hash, burg.y ?? 0);
    hash = hashString(hash, burg.group ?? "");
    hash = hashNumber(hash, burg.port ?? 0);
  }
  return `${count}:${hash >>> 0}`;
}

function markersSignature(
  markers:
    | ReadonlyArray<{
        i?: number;
        type?: string;
        icon?: string;
        dx?: number;
        dy?: number;
        px?: number;
        cell?: number;
        x?: number;
        y?: number;
        size?: number;
        pin?: string;
        fill?: string;
        stroke?: string;
        pinned?: boolean;
        hidden?: boolean;
      }>
    | undefined
): string {
  if (!markers) return "0:0";
  let count = 0;
  let hash = 2166136261;
  for (const marker of markers) {
    if (!marker.i || marker.hidden) continue;
    count++;
    hash = hashNumber(hash, marker.i);
    hash = hashString(hash, marker.type ?? "");
    hash = hashString(hash, marker.icon ?? "");
    hash = hashNumber(hash, marker.dx ?? 50);
    hash = hashNumber(hash, marker.dy ?? 50);
    hash = hashNumber(hash, marker.px ?? 12);
    hash = hashNumber(hash, marker.cell ?? 0);
    hash = hashNumber(hash, marker.x ?? 0);
    hash = hashNumber(hash, marker.y ?? 0);
    hash = hashNumber(hash, marker.size ?? 30);
    hash = hashString(hash, marker.pin ?? "bubble");
    hash = hashString(hash, marker.fill ?? "#ffffff");
    hash = hashString(hash, marker.stroke ?? "#000000");
    hash = hashNumber(hash, marker.pinned ? 1 : 0);
  }
  return `${count}:${hash >>> 0}`;
}

function militarySignature(
  states:
    | ReadonlyArray<{
        i?: number;
        removed?: boolean;
        color?: string;
        military?: ReadonlyArray<{
          i?: number;
          name?: string;
          a?: number;
          cell?: number;
          x?: number;
          y?: number;
          n?: number;
          icon?: string;
          angle?: number;
          actionStatus?: string;
          isCapitalGuard?: boolean;
          u?: Record<string, number>;
        }>;
      }>
    | undefined
): string {
  if (!states) return "0:0";
  let count = 0;
  let hash = 2166136261;
  for (const state of states) {
    if (!state.i || state.removed) continue;
    hash = hashNumber(hash, state.i);
    hash = hashString(hash, state.color ?? "");
    for (const regiment of state.military ?? []) {
      if (!regiment.i && regiment.i !== 0) continue;
      count++;
      hash = hashNumber(hash, regiment.i);
      hash = hashString(hash, regiment.name ?? "");
      hash = hashNumber(hash, regiment.a ?? 0);
      hash = hashNumber(hash, regiment.cell ?? 0);
      hash = hashNumber(hash, regiment.x ?? 0);
      hash = hashNumber(hash, regiment.y ?? 0);
      hash = hashNumber(hash, regiment.n ?? 0);
      hash = hashString(hash, regiment.icon ?? "");
      hash = hashNumber(hash, regiment.angle ?? 0);
      hash = hashString(hash, regiment.actionStatus ?? "");
      hash = hashNumber(hash, regiment.isCapitalGuard ? 1 : 0);
      for (const [unit, amount] of Object.entries(regiment.u ?? {}).sort()) {
        hash = hashString(hash, unit);
        hash = hashNumber(hash, amount);
      }
    }
  }
  return `${count}:${hash >>> 0}`;
}

function frontierFortsSignature(
  forts:
    | ReadonlyArray<{
        i?: number;
        state?: number;
        cell?: number;
        x?: number;
        y?: number;
        siteType?: string;
        neighborState?: number;
        threatWeight?: number;
        icon?: string;
        pin?: string;
        hidden?: boolean;
      }>
    | undefined,
  states: ReadonlyArray<{ i?: number; color?: string }> | undefined
): string {
  if (!forts) return "0:0";
  let count = 0;
  let hash = 2166136261;
  for (const fort of forts) {
    if ((!fort.i && fort.i !== 0) || fort.hidden) continue;
    count++;
    hash = hashNumber(hash, fort.i);
    hash = hashNumber(hash, fort.state ?? 0);
    hash = hashString(hash, states?.find(s => s.i === fort.state)?.color ?? "");
    hash = hashNumber(hash, fort.cell ?? 0);
    hash = hashNumber(hash, fort.x ?? 0);
    hash = hashNumber(hash, fort.y ?? 0);
    hash = hashString(hash, fort.siteType ?? "");
    hash = hashNumber(hash, fort.neighborState ?? 0);
    hash = hashNumber(hash, fort.threatWeight ?? 0);
    hash = hashString(hash, fort.icon ?? "");
    hash = hashString(hash, fort.pin ?? "");
  }
  return `${count}:${hash >>> 0}`;
}

function labelsSignature(
  states:
    | ReadonlyArray<{
        i?: number;
        removed?: boolean;
        lock?: boolean;
        center?: number;
        name?: string;
        fullName?: string;
        pole?: [number, number];
      }>
    | undefined,
  burgs:
    | ReadonlyArray<{
        i?: number;
        removed?: boolean;
        cell?: number;
        x?: number;
        y?: number;
        name?: string;
        group?: string;
      }>
    | undefined
): string {
  let count = 0;
  let hash = 2166136261;
  for (const state of states ?? []) {
    if (!state.i || state.removed || state.lock) continue;
    count++;
    hash = hashString(hash, "state");
    hash = hashNumber(hash, state.i);
    hash = hashNumber(hash, state.center ?? 0);
    hash = hashString(hash, state.name ?? "");
    hash = hashString(hash, state.fullName ?? "");
    hash = hashNumber(hash, state.pole?.[0] ?? 0);
    hash = hashNumber(hash, state.pole?.[1] ?? 0);
  }
  for (const burg of burgs ?? []) {
    if (!burg.i || burg.removed) continue;
    count++;
    hash = hashString(hash, "burg");
    hash = hashNumber(hash, burg.i);
    hash = hashNumber(hash, burg.cell ?? 0);
    hash = hashNumber(hash, burg.x ?? 0);
    hash = hashNumber(hash, burg.y ?? 0);
    hash = hashString(hash, burg.name ?? "");
    hash = hashString(hash, burg.group ?? "");
  }
  return `${count}:${hash >>> 0}`;
}

function markerStyleSignature(style: DeckMarkerStyle): string {
  return `${style.pinnedOnly ? 1 : 0}:${style.rescale ? 1 : 0}:${style.scale}`;
}

function labelStyleSignature(style: {
  state: DeckLabelStyle;
  burgLabels: Record<string, DeckLabelStyle>;
  visibleBurgGroups: ReadonlySet<string>;
}): string {
  let hash = 2166136261;
  hash = hashLabelStyle(hash, "states", style.state);
  for (const group of [...style.visibleBurgGroups].sort()) hash = hashString(hash, group);
  for (const group of Object.keys(style.burgLabels).sort()) {
    hash = hashLabelStyle(hash, group, style.burgLabels[group]);
  }
  return hash.toString();
}

function hashLabelStyle(hash: number, key: string, style: DeckLabelStyle): number {
  let next = hashString(hash, key);
  next = hashString(next, style.fill);
  next = hashNumber(next, style.opacity);
  next = hashNumber(next, style.size);
  next = hashNumber(next, style.dx);
  next = hashNumber(next, style.dy);
  next = hashString(next, style.fontFamily);
  next = hashString(next, style.haloColor);
  return next;
}

function burgIconStyleSignature(style: {
  burgIcons: Record<string, DeckBurgIconStyle>;
  anchors: Record<string, DeckBurgIconStyle>;
  visibleGroups: ReadonlySet<string>;
}): string {
  let hash = 2166136261;
  for (const group of [...style.visibleGroups].sort()) hash = hashString(hash, group);
  hash = hashBurgIconStyleMap(hash, style.burgIcons);
  hash = hashBurgIconStyleMap(hash, style.anchors);
  return hash.toString();
}

function hashBurgIconStyleMap(hash: number, styles: Record<string, DeckBurgIconStyle>): number {
  let next = hash;
  for (const key of Object.keys(styles).sort()) {
    const style = styles[key];
    next = hashString(next, key);
    next = hashString(next, style.fill);
    next = hashNumber(next, style.opacity);
    next = hashNumber(next, style.size);
    next = hashString(next, style.icon);
  }
  return next;
}

function hashEmblemItem(
  hash: number,
  type: string,
  item: {
    i?: number;
    center?: number;
    cell?: number;
    state?: number;
    x?: number;
    y?: number;
    pole?: [number, number];
    color?: string;
    group?: string;
    coa?: { size?: number; x?: number; y?: number } | null;
  }
): number {
  let next = hashString(hash, type);
  next = hashNumber(next, item.i ?? 0);
  next = hashNumber(next, item.center ?? item.cell ?? 0);
  next = hashNumber(next, item.state ?? 0);
  next = hashNumber(next, item.x ?? 0);
  next = hashNumber(next, item.y ?? 0);
  next = hashNumber(next, item.pole?.[0] ?? 0);
  next = hashNumber(next, item.pole?.[1] ?? 0);
  next = hashString(next, item.color ?? "");
  next = hashString(next, item.group ?? "");
  next = hashNumber(next, item.coa?.size ?? 1);
  next = hashNumber(next, item.coa?.x ?? 0);
  next = hashNumber(next, item.coa?.y ?? 0);
  return next;
}

function paintSignature(values: Record<string, LayerPaint>): string {
  let hash = 2166136261;
  for (const key of Object.keys(values).sort()) {
    const paint = values[key];
    hash = hashString(hash, key);
    for (const value of paint.fill) hash = hashNumber(hash, value);
    for (const value of paint.stroke) hash = hashNumber(hash, value);
    hash = hashNumber(hash, paint.strokeWidth);
  }
  return hash.toString();
}

function colorSignature(color: ArrayLike<number>): string {
  return Array.from(color).join(",");
}

function pathDashStyleSignature(
  styles: ReturnType<typeof getPathDashStyles>,
  keys: ReadonlyArray<keyof ReturnType<typeof getPathDashStyles>>
): string {
  return keys.map(key => `${key}:${styles[key][0]},${styles[key][1]}`).join("|");
}

function pathPaintStyleSignature(
  styles: ReturnType<typeof getPathPaintStyles>,
  keys: ReadonlyArray<keyof ReturnType<typeof getPathPaintStyles>>
): string {
  return keys.map(key => `${key}:${colorSignature(styles[key])}`).join("|");
}

function riversSignature(
  values:
    | ReadonlyArray<{
        i?: number;
        cells?: number[];
        points?: [number, number][];
        sourceWidth?: number;
        widthFactor?: number;
      }>
    | undefined
): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (const river of values) {
    hash = hashNumber(hash, river?.i ?? 0);
    hash = hashNumber(hash, river?.sourceWidth ?? 0);
    hash = hashNumber(hash, river?.widthFactor ?? 0);
    hash = hashNumber(hash, river?.cells?.length ?? 0);
    for (const cellId of river?.cells ?? []) hash = hashNumber(hash, cellId);
    hash = hashNumber(hash, river?.points?.length ?? 0);
    for (const point of river?.points ?? []) {
      hash = hashNumber(hash, point[0]);
      hash = hashNumber(hash, point[1]);
    }
  }
  return `${values.length}:${hash >>> 0}`;
}

function routesSignature(
  values:
    | ReadonlyArray<{ i?: number; group?: string; cells?: number[]; points?: [number, number, number?][] }>
    | undefined
): string {
  if (!values) return "0:0";
  let hash = 2166136261;
  for (const route of values) {
    hash = hashNumber(hash, route?.i ?? 0);
    hash = hashString(hash, route?.group ?? "");
    hash = hashNumber(hash, route?.cells?.length ?? 0);
    for (const cellId of route?.cells ?? []) hash = hashNumber(hash, cellId);
    hash = hashNumber(hash, route?.points?.length ?? 0);
    for (const point of route?.points ?? []) {
      hash = hashNumber(hash, point[0]);
      hash = hashNumber(hash, point[1]);
    }
  }
  return `${values.length}:${hash >>> 0}`;
}

function hashString(hash: number, value: string): number {
  let next = hash;
  for (let index = 0; index < value.length; index++) next = hashNumber(next, value.charCodeAt(index));
  return next;
}

function hashNumber(hash: number, value: number): number {
  let next = hash;
  next ^= Math.round(value * 1000);
  return Math.imul(next, 16777619);
}
