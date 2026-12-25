import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { type DeathWindow, getCombatDeathsByCell } from "@/generators/populationLossTracker";
import {
  buildBiomesPolygons,
  buildCoastalHabitatPolygons,
  buildCombatDeathsPolygons,
  buildCulturePolygons,
  buildDangerPolygons,
  buildDivisionBoundaryPaths,
  buildHeightPolygons,
  buildPopulationPolygons,
  buildProvincePolygons,
  buildReligionPolygons,
  buildStatePolygons,
  buildTemperaturePolygons,
  buildZonePolygons,
  type DeckCellPolygon,
  type DeckDivisionBoundaryKind
} from "../adapters/deckDataAdapters";
import type { LandGeometryProjection } from "../flatLandTopology";
import { getCellLayerOpacities, getHeightStyle } from "../webglStyleExtractors";
import type { DeckLayerContext } from "./layerContext";
import { getCachedDeckData } from "./layerDataCache";
import {
  createDashedPathLayer,
  createLandPolygonLayer,
  PATH_STYLE_EXTENSION,
  SOLID_DASH_ARRAY
} from "./layerFactories";

type PolygonBuilder = (
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  landCells: LandGeometryProjection,
  combatDeathWindow: DeathWindow
) => DeckCellPolygon[];

/** In draw order. */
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
    build: (world, view, _landCells, combatDeathWindow) =>
      buildCombatDeathsPolygons(world, view.focusScope, getCombatDeathsByCell(combatDeathWindow), 0.7),
    maskLand: false
  }
];

/** The layers that fill cells with a colour, each followed by the boundaries of its divisions. */
export function buildCellOverlayLayers(context: DeckLayerContext): LayersList {
  const {
    worldContext,
    viewContext,
    activeLayers,
    signatures,
    combatDeathWindow,
    landCells,
    landTopologySuffix,
    hasLandMask,
    styles
  } = context;
  const { pathDashStyles, pathPaintStyles } = styles;
  const layers: LayersList = [];
  for (const layer of WEBGL_POLYGON_LAYERS) {
    if (!activeLayers[layer.toggle]) continue;
    const shouldMask = layer.id === "height" ? !getHeightStyle(viewContext).includeOcean : layer.maskLand;
    const layerSignature = `${signatures.byLayer[layer.id]}${landTopologySuffix}`;
    layers.push(
      createLandPolygonLayer<DeckCellPolygon>(Boolean(shouldMask && hasLandMask), {
        id: `fmg-webgl-${layer.id}`,
        data: getCachedDeckData(`polygon:${layer.id}`, layerSignature, () =>
          layer.build(worldContext, viewContext, landCells, combatDeathWindow)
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
  return layers;
}
