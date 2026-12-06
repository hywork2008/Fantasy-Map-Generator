/**
 * The one list of FMG map layers (docs/plan/layer-registry.md).
 *
 * Order is the paint order: entries under the same parent are listed bottom to top, as
 * `createViewLayers()` creates them. SVG ids and toggle ids are stored in saved maps and used by
 * extensions, so they never change. The list holds no React and no UI calls so the renderer
 * layer can own it; the Layers panel and the toggle handlers are built from it. `erase` refers to
 * the renderers only inside its function body, so the import cycle through them is harmless.
 */

import type { ViewContext } from "@/context/viewContext";
import { CombatDeathsRenderer } from "./combatDeathsRenderer";
import { DangerRenderer } from "./danger-renderer";
import { BiomesRenderer } from "./draw-biomes";
import { BordersRenderer } from "./draw-borders";
import { BurgIconsRenderer } from "./draw-burg-icons";
import { BurgLabelsRenderer } from "./draw-burg-labels";
import { CellsRenderer } from "./draw-cells";
import { CoastalHabitatsRenderer } from "./draw-coastal-habitats";
import { CoordinatesRenderer } from "./draw-coordinates";
import { CulturesRenderer } from "./draw-cultures";
import { EmblemsRenderer } from "./draw-emblems";
import { FeaturesRenderer } from "./draw-features";
import { GridRenderer } from "./draw-grid";
import { discardHeightmapContourCaches, HeightmapRenderer } from "./draw-heightmap";
import { IceRenderer } from "./draw-ice";
import { LavaFlowsRenderer } from "./draw-lava-flows";
import { MarkersRenderer } from "./draw-markers";
import { MilitaryRenderer } from "./draw-military";
import { PopulationRenderer } from "./draw-population";
import { PrecipitationRenderer } from "./draw-precipitation";
import { ProvincesRenderer } from "./draw-provinces";
import { ReliefIconsRenderer } from "./draw-relief-icons";
import { ReligionsRenderer } from "./draw-religions";
import { RiversRenderer } from "./draw-rivers";
import { RoutesRenderer } from "./draw-routes";
import { StateLabelsRenderer } from "./draw-state-labels";
import { StatesRenderer } from "./draw-states";
import { TemperatureLayerRenderer } from "./draw-temperature";
import { TextureRenderer } from "./draw-texture";
import { ZonesRenderer } from "./draw-zones";
import { FrontierFortsRenderer } from "./drawFrontierForts";
import { EnclosureRenderer } from "./enclosureRenderer";
import { clearOceanLayerCache } from "./ocean-layers";
import { UndergroundRenderer } from "./underground-renderer";
import { clearEmblemIconCache } from "./webgl/emblemIconCache";

export interface MapLayerToggleDef {
  /** Layer toggle id, the key of `PresentationData.activeLayers`. */
  readonly id: string;
  /** Button label. The first occurrence of the shortcut letter is underlined in the panel. */
  readonly label: string;
  readonly shortcut: string | null;
  readonly tooltip: string;
  /** Plain-text key for the alphabetical panel order; defaults to the id without `toggle`. */
  readonly sortKey?: string;
  readonly isSolid?: boolean;
  /** Element opened by Ctrl + click in the style editor. Without it, Ctrl + click only toggles. */
  readonly styleElement?: string;
  /** What a click does; "custom" buttons keep their own handler in controllers/layers.ts. */
  readonly action: MapLayerToggleAction | "custom";
  /** Drawn by deck.gl in webglHybrid mode. */
  readonly webgl?: boolean;
  /**
   * Position in the SVG paint pass (`paintSvgMapLayers()`), lowest first, when the layer is on.
   * Kept apart from the list order (the stacking order) so the current paint order is unchanged.
   * Omitted: the pass does not draw the layer (it is drawn on toggle, or by deck.gl only).
   */
  readonly drawOrder?: number;
}

/**
 * The common button behaviour (docs/plan/layer-registry.md §4.4). Ctrl + click on a lit layer
 * opens the style editor only; on an unlit one it turns the layer on, then opens the editor.
 */
export interface MapLayerToggleAction {
  /** On turning on: always draw, draw only when the layer is empty, or only show it. */
  readonly redraw: "always" | "ifEmpty" | "never";
  /** With "ifEmpty": the layer counts as empty when no descendant matches this selector. */
  readonly emptySelector?: string;
  /** On turning off: drop the content, hide the layer and keep it, or both. */
  readonly offMode: "clear" | "hide" | "hideAndClear";
}

export interface MapLayerChildDef {
  readonly id: string;
  /** Created with `display: none`. */
  readonly hidden?: boolean;
  /** Created with this class. */
  readonly className?: string;
  /** Also a `ViewContext` key (children are not, unless set). */
  readonly inView?: true;
}

export interface MapLayerDef {
  /**
   * svg: a `<g>` under `#viewbox` (or under `#map` when `parent` is "svg").
   * badge: drawn into other layers. webglOnly: no SVG counterpart.
   */
  readonly kind: "svg" | "badge" | "webglOnly";
  /** Id of the SVG `<g>`, and its `ViewContext` key unless `inView` is false. */
  readonly svgId?: string;
  /** "svg" places the group directly under `#map`; default is `#viewbox`. */
  readonly parent?: "svg";
  /** Present in index.html; not created at startup. */
  readonly static?: boolean;
  /** Not a `ViewContext` key. */
  readonly inView?: false;
  /** Created with `display: none`. */
  readonly hidden?: boolean;
  /** Extra attributes set when the group is created. */
  readonly attrs?: Readonly<Record<string, string>>;
  /**
   * Moved back to its place in this list when a saved map SVG is bound: "before" puts it right
   * before the next listed layer, "after" right after the previous one. Other layers keep the
   * saved order, which may be a user's custom paint order.
   */
  readonly pin?: "before" | "after";
  /** Child `<g>` elements, in paint order. */
  readonly children?: readonly (string | MapLayerChildDef)[];
  readonly toggle?: MapLayerToggleDef;
  /**
   * Drops the layer's drawn content (the renderers' `clear()`) and the renderers' module caches,
   * whatever the toggle state, before a world is replaced (docs/plan/world-teardown.md T3).
   * Layers without one rely on the shared selector in `eraseMapLayers()`.
   */
  readonly erase?: (view: ViewContext) => void;
}

export const MAP_LAYERS: readonly MapLayerDef[] = [
  {
    kind: "svg",
    svgId: "ocean",
    // The shapes go with the shared selector; the depth paths kept for WebGL and saving go here.
    erase: () => clearOceanLayerCache(),
    children: [
      { id: "oceanLayers", inView: true },
      { id: "oceanPattern", inView: true }
    ]
  },
  {
    kind: "svg",
    svgId: "enclosure",
    erase: view => EnclosureRenderer.clear?.(view),
    pin: "before",
    hidden: true,
    toggle: {
      id: "toggleEnclosure",
      action: { redraw: "always", offMode: "hideAndClear" },
      drawOrder: 250,
      label: "Enclosure",
      shortcut: null,
      webgl: true,
      tooltip:
        "Enclosure: heatmap of how enclosed/landlocked each water cell is (pack.cells.enclosure), red = open sea, green = enclosed inland sea. Click to toggle."
    }
  },
  {
    kind: "svg",
    svgId: "landmass"
  },
  {
    kind: "svg",
    svgId: "texture",
    erase: view => TextureRenderer.clear?.(view),
    toggle: {
      id: "toggleTexture",
      action: { redraw: "always", offMode: "hideAndClear" },
      drawOrder: 10,
      label: "Texture",
      shortcut: "X",
      styleElement: "texture",
      tooltip: "Texture overlay: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "lakes",
    erase: view => LavaFlowsRenderer.clear?.(view),
    hidden: true,
    children: ["freshwater", "salt", "sinkhole", "frozen", "lava", "dry"],
    toggle: {
      id: "toggleLakes",
      action: { redraw: "never", offMode: "hide" },
      label: "Lakes",
      shortcut: "Q",
      styleElement: "lakes",
      tooltip: "Lakes: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "biomes",
    erase: view => BiomesRenderer.clear?.(view),
    toggle: {
      id: "toggleBiomes",
      action: { redraw: "ifEmpty", emptySelector: "path", offMode: "clear" },
      drawOrder: 30,
      label: "Biomes",
      shortcut: "B",
      styleElement: "biomes",
      webgl: true,
      tooltip: "Biomes: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "coastalHabitats",
    erase: view => CoastalHabitatsRenderer.clear?.(view),
    hidden: true,
    toggle: {
      id: "toggleCoastalHabitats",
      action: { redraw: "always", offMode: "hideAndClear" },
      drawOrder: 40,
      label: "Coastal Habitats",
      shortcut: null,
      sortKey: "Coastal Habitats",
      styleElement: "coastalHabitats",
      webgl: true,
      tooltip:
        "Coastal and nearshore habitats (beach, rock, reef): click to toggle. Paint from Biomes Editor → habitat brush"
    }
  },
  {
    kind: "svg",
    svgId: "terrs",
    erase: view => {
      HeightmapRenderer.clear?.(view);
      discardHeightmapContourCaches();
    },
    pin: "after",
    children: ["oceanHeights", "landHeights"],
    toggle: {
      id: "toggleHeight",
      action: "custom",
      drawOrder: 20,
      label: "Heightmap",
      shortcut: "H",
      styleElement: "terrs",
      webgl: true,
      tooltip: "Heightmap: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "danger",
    erase: view => DangerRenderer.clear?.(view),
    hidden: true,
    toggle: {
      id: "toggleDanger",
      action: { redraw: "always", offMode: "hideAndClear" },
      drawOrder: 220,
      label: "Danger",
      shortcut: null,
      styleElement: "danger",
      webgl: true,
      tooltip: "Danger: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "underground",
    erase: view => UndergroundRenderer.clear?.(view),
    hidden: true,
    toggle: {
      id: "toggleUnderground",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 230,
      label: "Underground",
      shortcut: null,
      styleElement: "underground",
      tooltip:
        "Underground realm: cave systems and Dwarf holds (Fantasy culture sets only; empty otherwise). Click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "population",
    erase: view => PopulationRenderer.clear?.(view),
    children: ["rural", "urban"],
    toggle: {
      id: "togglePopulation",
      action: "custom",
      drawOrder: 190,
      label: "Population",
      shortcut: "N",
      styleElement: "population",
      webgl: true,
      tooltip: "Population map: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "cells",
    erase: view => CellsRenderer.clear?.(view),
    toggle: {
      id: "toggleCells",
      action: { redraw: "ifEmpty", emptySelector: "path", offMode: "clear" },
      drawOrder: 50,
      label: "Cells",
      shortcut: "E",
      styleElement: "cells",
      webgl: true,
      tooltip: "Cells structure: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "gridOverlay",
    erase: view => GridRenderer.clear?.(view),
    toggle: {
      id: "toggleGrid",
      action: "custom",
      drawOrder: 60,
      label: "Grid",
      shortcut: "G",
      styleElement: "gridOverlay",
      webgl: true,
      tooltip: "Grid: click to toggle. Ctrl + click to edit layer style and select type"
    }
  },
  {
    kind: "svg",
    svgId: "coordinates",
    erase: view => CoordinatesRenderer.clear?.(view),
    toggle: {
      id: "toggleCoordinates",
      action: { redraw: "ifEmpty", emptySelector: "*", offMode: "clear" },
      drawOrder: 70,
      label: "Coordinates",
      shortcut: "O",
      styleElement: "coordinates",
      tooltip: "Coordinate grid: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "compass",
    hidden: true,
    toggle: {
      id: "toggleCompass",
      action: { redraw: "always", offMode: "hide" },
      drawOrder: 80,
      label: "Wind Rose",
      shortcut: "W",
      sortKey: "Wind Rose",
      styleElement: "compass",
      tooltip: "Wind (Compass) Rose: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "rivers",
    erase: view => RiversRenderer.clear?.(view),
    toggle: {
      id: "toggleRivers",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 90,
      label: "Rivers",
      shortcut: "V",
      styleElement: "rivers",
      webgl: true,
      tooltip: "Rivers: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "terrain",
    erase: view => ReliefIconsRenderer.clear?.(view),
    toggle: {
      id: "toggleRelief",
      action: { redraw: "ifEmpty", emptySelector: "*", offMode: "hide" },
      drawOrder: 100,
      label: "Relief",
      shortcut: "F",
      styleElement: "terrain",
      tooltip: "Relief and biome icons: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "relig",
    erase: view => ReligionsRenderer.clear?.(view),
    toggle: {
      id: "toggleReligions",
      action: "custom",
      drawOrder: 110,
      label: "Religions",
      shortcut: "R",
      styleElement: "relig",
      webgl: true,
      tooltip: "Religions: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "cults",
    erase: view => CulturesRenderer.clear?.(view),
    toggle: {
      id: "toggleCultures",
      action: "custom",
      drawOrder: 120,
      label: "Cultures",
      shortcut: "C",
      styleElement: "cults",
      webgl: true,
      tooltip: "Cultures: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "regions",
    erase: view => StatesRenderer.clear?.(view),
    children: [
      { id: "statesBody", inView: true },
      { id: "statesHalo", inView: true }
    ],
    toggle: {
      id: "toggleStates",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 130,
      label: "States",
      shortcut: "S",
      styleElement: "regions",
      webgl: true,
      tooltip: "States: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "provs",
    erase: view => ProvincesRenderer.clear?.(view),
    toggle: {
      id: "toggleProvinces",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 140,
      label: "Provinces",
      shortcut: "P",
      styleElement: "provs",
      webgl: true,
      tooltip: "Provinces: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "zones",
    erase: view => ZonesRenderer.clear?.(view),
    toggle: {
      id: "toggleZones",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 150,
      label: "Zones",
      shortcut: "Z",
      styleElement: "zones",
      webgl: true,
      tooltip: "Zones: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "borders",
    erase: view => BordersRenderer.clear?.(view),
    children: [
      { id: "stateBorders", inView: true },
      { id: "provinceBorders", inView: true }
    ],
    toggle: {
      id: "toggleBorders",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 160,
      label: "Borders",
      shortcut: "D",
      styleElement: "borders",
      webgl: true,
      tooltip: "State borders: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "temperature",
    erase: view => TemperatureLayerRenderer.clear?.(view),
    toggle: {
      id: "toggleTemperature",
      action: { redraw: "ifEmpty", emptySelector: "*", offMode: "clear" },
      drawOrder: 180,
      label: "Temperature",
      shortcut: "T",
      styleElement: "temperature",
      webgl: true,
      tooltip: "Temperature map: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "coastline",
    erase: view => FeaturesRenderer.clear?.(view),
    children: ["sea_island", "lake_island"]
  },
  {
    kind: "svg",
    svgId: "routes",
    erase: view => RoutesRenderer.clear?.(view),
    pin: "after",
    children: [
      { id: "roads", inView: true },
      { id: "trails", inView: true },
      { id: "searoutes", inView: true },
      { id: "railways", inView: true }
    ],
    toggle: {
      id: "toggleRoutes",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 170,
      label: "Routes",
      shortcut: "U",
      styleElement: "routes",
      webgl: true,
      tooltip: "Trade routes: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "ice",
    erase: view => IceRenderer.clear?.(view),
    toggle: {
      id: "toggleIce",
      action: { redraw: "ifEmpty", emptySelector: "*", offMode: "hide" },
      drawOrder: 200,
      label: "Ice",
      shortcut: "J",
      styleElement: "ice",
      webgl: true,
      tooltip: "Icebergs and glaciers: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "prec",
    erase: view => PrecipitationRenderer.clear?.(view),
    hidden: true,
    toggle: {
      id: "togglePrecipitation",
      action: "custom",
      drawOrder: 210,
      label: "Precipitation",
      shortcut: "A",
      styleElement: "prec",
      tooltip: "Precipitation map: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "emblems",
    erase: view => {
      EmblemsRenderer.clear?.(view);
      clearEmblemIconCache();
    },
    hidden: true,
    children: [
      { id: "burgEmblems", className: "hidden" },
      { id: "provinceEmblems", className: "hidden" },
      { id: "stateEmblems", className: "hidden" }
    ],
    toggle: {
      id: "toggleEmblems",
      action: "custom",
      label: "Emblems",
      shortcut: "Y",
      styleElement: "emblems",
      webgl: true,
      tooltip: "Emblems: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "icons",
    erase: view => BurgIconsRenderer.clear?.(view),
    children: [
      { id: "burgIcons", inView: true },
      { id: "anchors", inView: true }
    ],
    toggle: {
      id: "toggleBurgIcons",
      action: "custom",
      drawOrder: 270,
      label: "Icons",
      shortcut: "I",
      sortKey: "Icons",
      styleElement: "burgIcons",
      webgl: true,
      tooltip: "Burg icons: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "labels",
    erase: view => {
      StateLabelsRenderer.clear?.(view);
      BurgLabelsRenderer.clear?.(view);
    },
    children: ["states", "addedLabels", { id: "burgLabels", inView: true }],
    toggle: {
      id: "toggleLabels",
      action: "custom",
      drawOrder: 260,
      label: "Labels",
      shortcut: "L",
      styleElement: "labels",
      webgl: true,
      tooltip: "Labels: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "combatDeaths",
    erase: view => CombatDeathsRenderer.clear?.(view),
    pin: "before",
    hidden: true,
    toggle: {
      id: "toggleCombatDeaths",
      action: { redraw: "always", offMode: "hideAndClear" },
      drawOrder: 240,
      label: "Combat Deaths",
      shortcut: null,
      webgl: true,
      tooltip: "Recent combat deaths by battlefield (uses Population Overview death window): click to toggle"
    }
  },
  {
    kind: "svg",
    svgId: "armies",
    erase: view => MilitaryRenderer.clear?.(view),
    toggle: {
      id: "toggleMilitary",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 280,
      label: "Military",
      shortcut: "M",
      styleElement: "armies",
      webgl: true,
      tooltip: "Military forces: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "markers",
    erase: view => MarkersRenderer.clear?.(view),
    toggle: {
      id: "toggleMarkers",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 300,
      label: "Markers",
      shortcut: "K",
      styleElement: "markers",
      webgl: true,
      tooltip: "Markers: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "frontierForts",
    erase: view => FrontierFortsRenderer.clear?.(view),
    toggle: {
      id: "toggleFrontierForts",
      action: { redraw: "always", offMode: "clear" },
      drawOrder: 310,
      label: "Frontier Forts",
      shortcut: null,
      styleElement: "frontierForts",
      webgl: true,
      tooltip: "Frontier forts: click to toggle. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "fogging-cont",
    inView: false,
    attrs: { mask: "url(#fog)" },
    children: [{ id: "fogging", hidden: true, inView: true }]
  },
  {
    kind: "svg",
    svgId: "ruler",
    hidden: true,
    toggle: {
      id: "toggleRulers",
      action: "custom",
      drawOrder: 330,
      label: "Rulers",
      shortcut: "=",
      styleElement: "ruler",
      tooltip:
        "Rulers: click to toggle, drag to move, click a midpoint to remove it, click the label to delete. Ctrl + click to edit layer style"
    }
  },
  {
    kind: "svg",
    svgId: "debug"
  },
  {
    kind: "svg",
    svgId: "scaleBar",
    parent: "svg",
    static: true,
    toggle: {
      id: "toggleScaleBar",
      action: { redraw: "never", offMode: "hide" },
      label: "Scale Bar",
      shortcut: "/",
      isSolid: true,
      styleElement: "scaleBar",
      tooltip: "Scale Bar: click to toggle. Ctrl + click to edit style"
    }
  },
  {
    kind: "svg",
    svgId: "vignette",
    parent: "svg",
    static: true,
    inView: false,
    toggle: {
      id: "toggleVignette",
      action: { redraw: "never", offMode: "hide" },
      label: "Vignette",
      shortcut: "[",
      isSolid: true,
      styleElement: "vignette",
      tooltip: "Vignette (border fading): click to toggle. Ctrl + click to edit style"
    }
  },
  {
    kind: "svg",
    svgId: "legend",
    parent: "svg"
  },
  {
    kind: "svg",
    svgId: "calendar",
    parent: "svg"
  },
  {
    kind: "badge",
    erase: view => {
      view.viewbox.select("#diplomacyBadges").remove();
    },
    toggle: {
      id: "toggleDiplomacy",
      action: "custom",
      drawOrder: 290,
      label: "Diplomacy",
      shortcut: null,
      tooltip:
        "Diplomacy: badge on each shared border, split along it; each half shows how the state on that side regards its neighbour. Click to toggle"
    }
  },
  {
    kind: "webglOnly",
    toggle: {
      id: "toggleSeaCurrents",
      action: "custom",
      label: "Sea Currents",
      shortcut: null,
      styleElement: "seaCurrents",
      webgl: true,
      tooltip:
        "Sea currents: flowing highlight along sea routes showing travel direction (WebGL only). Click to toggle."
    }
  },
  {
    kind: "webglOnly",
    toggle: {
      id: "toggleOceanCurrents",
      action: "custom",
      label: "Ocean Currents",
      shortcut: null,
      sortKey: "Ocean Currents",
      styleElement: "oceanCurrents",
      webgl: true,
      tooltip:
        "Ocean currents: simulated direction, speed and water temperature per sea cell (WebGL only). Click to toggle."
    }
  },
  {
    kind: "webglOnly",
    toggle: {
      id: "toggleWinds",
      action: "custom",
      label: "Winds",
      shortcut: null,
      sortKey: "Winds",
      styleElement: "winds",
      webgl: true,
      tooltip:
        "Winds: monthly mean surface wind for the current simulation month; arrow length is speed, colour is Beaufort force (WebGL only). Click to toggle."
    }
  }
];

/** Layers that have a button in the Layers panel. */
export const MAP_LAYER_TOGGLES: readonly (MapLayerDef & { readonly toggle: MapLayerToggleDef })[] = MAP_LAYERS.filter(
  (layer): layer is MapLayerDef & { readonly toggle: MapLayerToggleDef } => layer.toggle !== undefined
);

const layerByToggleId = new Map(MAP_LAYER_TOGGLES.map(layer => [layer.toggle.id, layer]));

export function getMapLayerByToggleId(toggleId: string): MapLayerDef | undefined {
  return layerByToggleId.get(toggleId);
}

/** The id of a child entry. */
export function mapLayerChildId(child: string | MapLayerChildDef): string {
  return typeof child === "string" ? child : child.id;
}

/** Toggle ids whose layers deck.gl draws in webglHybrid mode. */
export const WEBGL_MAP_LAYER_TOGGLE_IDS: readonly string[] = MAP_LAYER_TOGGLES.filter(layer => layer.toggle.webgl).map(
  layer => layer.toggle.id
);

/** Where the extension draw hooks run in the SVG paint pass, between `drawOrder` values. */
export const EXTENSION_LAYERS_DRAW_ORDER = 320;

/** One step of the SVG paint pass: a host layer's toggle id, or the extension draw hooks. */
export type MapLayerDrawStep = { readonly toggleId: string } | { readonly extensions: true };

/** The SVG paint pass, in `drawOrder`. */
export const MAP_LAYER_DRAW_STEPS: readonly MapLayerDrawStep[] = [
  ...MAP_LAYER_TOGGLES.filter(layer => layer.toggle.drawOrder !== undefined).map(layer => ({
    order: layer.toggle.drawOrder as number,
    step: { toggleId: layer.toggle.id } as MapLayerDrawStep
  })),
  { order: EXTENSION_LAYERS_DRAW_ORDER, step: { extensions: true } as MapLayerDrawStep }
]
  .sort((a, b) => a.order - b.order)
  .map(entry => entry.step);

/**
 * Shapes the world-replacement cleanup has always removed under `#viewbox`. Run after the
 * per-layer `erase`, it covers layers without one (ocean, landmass, compass, ruler, debug),
 * extension layers that are not in MAP_LAYERS, and anything a `clear()` leaves behind.
 */
const VIEWBOX_ERASE_SELECTOR =
  "path, circle, polygon, line, text, use, foreignObject.fmc, #texture > image, #zones > g, #armies > g, #ruler > g";

/** Empties every map layer before a world is replaced (docs/plan/layer-registry.md §8). */
export function eraseMapLayers(view: ViewContext): void {
  for (const layer of MAP_LAYERS) layer.erase?.(view);
  view.viewbox.selectAll(VIEWBOX_ERASE_SELECTOR).remove();
}
