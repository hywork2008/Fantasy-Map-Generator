/**
 * World data as deck.gl data: pure conversions, one file for each kind of layer in `deckData/`.
 * This is their public entry; it holds no code of its own.
 */
export {
  buildBackgroundPolygons,
  buildHeightPolygons,
  buildLandPolygonsBase,
  buildOceanDepthPolygons,
  type DeckHeightStyle
} from "./deckData/baseTerrain";
export {
  buildBorderPaths,
  buildCellOutlinePaths,
  buildDivisionBoundaryPaths,
  buildGridPaths,
  type DeckDivisionBoundaryKind
} from "./deckData/boundaries";
export {
  buildBurgIconSymbols,
  buildLowPolyBurgSymbols,
  type DeckBurgIconStyle,
  type DeckBurgIconSymbol,
  type DeckBurgIconType,
  type LowPolyBurgShape,
  type LowPolyBurgSymbol
} from "./deckData/burgIcons";
export { buildLandCellGeometry, type DeckCellPolygon } from "./deckData/cellPolygons";
export {
  buildBinaryPrecipitationData,
  buildPrecipitationSymbols,
  buildTemperaturePolygons,
  type DeckBinaryPrecipitationData,
  type DeckPrecipitationSymbol
} from "./deckData/climate";
export {
  buildCoastlinePaths,
  buildLakeOutlinePaths,
  buildLakePolygons,
  buildLandMaskPolygons,
  type DeckFeaturePolygon,
  type DeckLandMaskPolygon
} from "./deckData/coastAndLakes";
export { colorToRgba } from "./deckData/color";
export { buildEmblemIcons, type DeckEmblemIcon, type DeckEmblemType } from "./deckData/emblems";
export { buildFrontierFortSymbols, type DeckFrontierFortSymbol } from "./deckData/frontierForts";
export {
  buildCombatDeathsPolygons,
  buildDangerPolygons,
  buildEnclosurePolygons,
  buildPopulationPolygons
} from "./deckData/heatmaps";
export { buildIcePolygons, type DeckIcePolygon } from "./deckData/ice";
export { buildLabelSymbols, type DeckLabelStyle, type DeckLabelSymbol, type DeckLabelType } from "./deckData/labels";
export {
  buildBiomesPolygons,
  buildCoastalHabitatPolygons,
  buildCulturePolygons,
  buildProvincePolygons,
  buildReligionPolygons,
  buildStatePolygons,
  buildZonePolygons
} from "./deckData/landOverlays";
export { buildMarkerSymbols, type DeckMarkerStyle, type DeckMarkerSymbol } from "./deckData/markers";
export {
  buildMilitaryBoxPolygons,
  buildMilitaryRegimentSymbols,
  type DeckMilitaryBoxPart,
  type DeckMilitaryBoxPolygon,
  type DeckMilitaryRegimentSymbol
} from "./deckData/military";
export type { DeckPath, DeckPathDashArray } from "./deckData/paths";
export { buildLavaFlowPolygons, buildRiverPaths, buildRiverPolygons, type DeckRiverPolygon } from "./deckData/rivers";
export { buildRoutePaths } from "./deckData/routes";
export { buildSeaCurrentCellPolygons, type DeckSeaCurrentPolygon, getSeaCurrentColor } from "./deckData/seaCurrents";
export {
  buildOceanCurrentIntensityPolygons,
  buildOceanCurrentPaths,
  buildWindPaths
} from "./deckData/windsAndCurrents";
export type { DeckLandCellGeometry, DeckPosition } from "./deckGeometryTypes";
