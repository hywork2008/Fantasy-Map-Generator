/**
 * Importing GeoJSON files into the map on screen (docs/plan/geojson-importer.md §6.4, §7): what the dialog reads,
 * and the import itself with the drawing around it.
 */
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { type PlanMap, type PlanOptions, planGeoJsonImport } from "@/generators/geoJsonPlan";
import { createGeoJsonProjection, defaultCoordinateMode } from "@/generators/geoJsonProjection";
import i18n from "@/i18n";
import { clearMainTip, tip } from "@/services/tooltipService";
import { viewLayerService as view } from "@/services/viewLayerService";
import { importGeoJsonIntoWorld } from "@/simulation/geoJsonImport";
import { appPreferencesStore } from "@/state/appPreferencesStore";
import { timeSimulationStore } from "@/state/timeSimulationStore";
import { chronicleImportDialogStore } from "@/store/chronicleImportDialogState";
import { layerIsOn } from "@/store/layerUtils";
import { useMapReadyTaskState } from "@/store/mapReadyTaskState";
import type { GeoJsonApplyOptions, GeoJsonApplyResult } from "@/types/geoJsonApply";
import { GEO_JSON_COORDINATE_MODES, type GeoJsonCoordinateMode, type GeoJsonDocument } from "@/types/geoJsonImport";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { closeAllDialogs, closeDialog, openDialog } from "@/ui/dialogs/dialogService";
import { ERROR } from "@/utils/debug";
import { EditorBus } from "@/utils/editorBus";
import { getElementsBySelector } from "@/utils/nodeUtils";
import { openChronicleText } from "./chronicleImport";
import { drawLayers, toggleBorders, toggleStates } from "./layers";

export const GEO_JSON_IMPORT_DIALOG_ID = "geoJsonImport";

export function openGeoJsonImport(): void {
  openDialog(GEO_JSON_IMPORT_DIALOG_ID);
}

function currentMap(): PlanMap {
  const { pack, options, graphWidth, graphHeight, mapCoordinates } = worldContext;
  return { pack, georef: options.earthRegion, graphWidth, graphHeight, mapCoordinates };
}

/** The ways this map can place degrees, and the one it calls for. */
export function readCoordinateModes(): { available: GeoJsonCoordinateMode[]; preferred: GeoJsonCoordinateMode } {
  const map = currentMap();
  return {
    available: GEO_JSON_COORDINATE_MODES.filter(
      mode => mode === "fit-bounds" || createGeoJsonProjection(mode, map) !== null
    ),
    preferred: defaultCoordinateMode(map)
  };
}

/** What importing the document would do to the map as it is now; null when nothing in it has a place. */
export const previewGeoJsonImport = (document: GeoJsonDocument, options: PlanOptions) =>
  planGeoJsonImport(document, currentMap(), options);

export interface MapTime {
  readonly year: number;
  readonly period?: HistoricalPeriod;
  /** Time has passed since the map was made. */
  readonly advanced: boolean;
}

export const readMapTime = (): MapTime => ({
  year: simulationContext.currentYear,
  period: worldContext.options.historicalPeriod,
  advanced: simulationContext.tickCount > 0
});

const NUMBERED_DRAWINGS = ["stateCOA", "provinceCOA", "burgCOA", "stateLabel", "textPath_stateLabel"]
  .map(prefix => `[id^=${prefix}]`)
  .join(", ");

/** Removes the drawings that bear a state's, province's or town's number, and draws the map again. */
function redrawMap(): void {
  EditorBus.unfog("");
  for (const element of getElementsBySelector(NUMBERED_DRAWINGS)) element.remove();
  view.emblems.selectAll("use").remove();
  if (!layerIsOn("toggleStates")) toggleStates();
  if (!layerIsOn("toggleBorders")) toggleBorders();
  drawLayers();
  document.dispatchEvent(new CustomEvent("fmg:refresh-editors"));
}

/** The import holds the main thread, so what was just shown must be painted before it starts. */
const waitForPaint = () => new Promise<void>(resolve => setTimeout(resolve, 50));

export interface GeoJsonImportRequest {
  readonly document: GeoJsonDocument;
  readonly planOptions: PlanOptions;
  readonly options: GeoJsonApplyOptions;
  /** Text of a file with a chronicle, offered once the states are on the map. */
  readonly chronicle?: string;
}

/** Imports the document and closes the dialogs. False when it did not, with the map as it was. */
export async function applyGeoJsonImport(request: GeoJsonImportRequest): Promise<boolean> {
  if (timeSimulationStore.getState().isRunning || useMapReadyTaskState.getState().isRunning) {
    tip(i18n.t("dialogs.geoJsonImport.busy"), false, "warn", 6000);
    return false;
  }
  // Other dialogs hold states and towns that are about to go.
  closeAllDialogs(GEO_JSON_IMPORT_DIALOG_ID);
  chronicleImportDialogStore.getState().close();
  tip(i18n.t("dialogs.geoJsonImport.applying"), true, "info");
  await waitForPaint();

  const { document: parsed, planOptions, options, chronicle } = request;
  let result: GeoJsonApplyResult;
  try {
    // Made again: the map may have been edited since the preview.
    const plan = previewGeoJsonImport(parsed, planOptions);
    if (!plan?.report.states.placed) throw new Error("No state of the files has land on the map");
    result = await importGeoJsonIntoWorld({
      request: { document: parsed, plan, options },
      dispatch: event => document.dispatchEvent(event),
      ships: appPreferencesStore.getState().settlementRebuildShips
    });
  } catch (error) {
    ERROR && console.error(error);
    clearMainTip();
    redrawMap();
    tip(i18n.t("dialogs.geoJsonImport.failed"), false, "error", 10000);
    return false;
  }

  clearMainTip();
  closeDialog(GEO_JSON_IMPORT_DIALOG_ID);
  redrawMap();
  const count = (ids: readonly number[]) => ids.filter(Boolean).length;
  // One message: a second one would take the place of the first.
  const messages = [
    i18n.t("dialogs.geoJsonImport.applied", {
      states: count(result.states),
      provinces: count(result.provinces),
      towns: count(result.towns)
    }),
    ...result.issues.map(({ code, name }) => i18n.t(`dialogs.geoJsonImport.applyIssues.${code}`, { name }))
  ];
  tip([...new Set(messages)].join(" / "), false, result.issues.length ? "warn" : "success", 12000);
  if (chronicle !== undefined) openChronicleText(chronicle);
  return true;
}
