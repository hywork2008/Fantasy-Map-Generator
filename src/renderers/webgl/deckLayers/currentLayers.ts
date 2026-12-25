import { COORDINATE_SYSTEM, type LayersList } from "@deck.gl/core";
import { PathLayer, SolidPolygonLayer } from "@deck.gl/layers";
import { appPreferencesStore } from "@/state/appPreferencesStore";
import {
  buildOceanCurrentIntensityPolygons,
  buildOceanCurrentPaths,
  buildSeaCurrentCellPolygons,
  type DeckCellPolygon,
  type DeckPath,
  type DeckSeaCurrentPolygon,
  getSeaCurrentColor
} from "../adapters/deckDataAdapters";
import type { DeckLayerContext } from "./layerContext";
import { getCachedDeckData } from "./layerDataCache";

/** The animated currents along sea routes. */
export function buildSeaCurrentLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, activeLayers, signatures } = context;
  if (!activeLayers.toggleSeaCurrents) return [];
  // Wall-clock read directly here (not cached/signature-derived): this is the only per-frame
  // state in the whole layer, so the animation loop (seaCurrentsAnimation.ts) can re-invoke
  // buildDeckLayers every frame while the toggle is on and get a fresh accessor each time,
  // without ever busting the cached geometry. No loop runs, and this function returns
  // before this point, whenever the toggle is off.
  const seaCurrentTimeSeconds = performance.now() / 1000;
  return [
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
  ];
}

export function buildOceanCurrentLayers(context: DeckLayerContext): LayersList {
  const { worldContext, viewContext, activeLayers, signatures } = context;
  if (!activeLayers.toggleOceanCurrents) return [];
  // Two visualizations of the same grid.cells.currentAngle/currentSpeed field — see
  // SettingValues.oceanCurrentRenderMode's doc comment. "path" skips zero-speed cells (nothing
  // to draw for a zero-length line), so "intensity" exists specifically to give calm regions
  // full, gapless coverage instead of reading as an indistinguishable gap.
  // Distinct ids per mode (not one shared id) — deck.gl matches layers across frames by id and
  // reuses the previous instance's GPU/attribute state when the id is unchanged. Swapping the
  // layer *class* (SolidPolygonLayer <-> PathLayer) under the same id corrupts that reused state
  // (observed as "Cannot read properties of undefined (reading 'shaderInputs')"). Separate ids
  // make mode switches a clean unmount-then-mount instead of an in-place type change.
  if (appPreferencesStore.getState().oceanCurrentRenderMode === "intensity") {
    return [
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
    ];
  }
  return [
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
  ];
}
