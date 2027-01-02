/** Importing a chronicle file into the Relations history (docs/plan/geojson-importer.md §4.4). */
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import {
  buildChronicleImport,
  type ChronicleMap,
  matchChronicleBurgs,
  suggestChronicleStates
} from "@/generators/chronicleImport";
import i18n from "@/i18n";
import { parseChronicleScenario } from "@/io/chronicleImport";
import { importChronicle } from "@/runtime/worldRuntime";
import { tip } from "@/services/tooltipService";
import { chronicleImportDialogStore } from "@/store/chronicleImportDialogState";
import type { ChronicleScenario } from "@/types/chronicleImport";

function currentMap(): ChronicleMap {
  const { pack, options, graphWidth, graphHeight } = worldContext;
  return { pack, georef: options.earthRegion, width: graphWidth, height: graphHeight };
}

export async function openChronicleFile(file: File): Promise<void> {
  openChronicleText(await file.text());
}

/** Reads a file's text and opens the dialog that matches its states with the map's. */
export function openChronicleText(text: string): void {
  const result = parseChronicleScenario(text);
  if (!result.ok) {
    tip(i18n.t(`dialogs.chronicleImport.errors.${result.error}`, { path: result.path }), false, "error", 8000);
    return;
  }
  chronicleImportDialogStore.getState().open(result.scenario, suggestChronicleStates(result.scenario, currentMap()));
}

/** What importing with these states would put on the map now. */
export function previewChronicleImport(scenario: ChronicleScenario, states: Record<string, number>) {
  const { currentYear, currentMonth, currentDay } = simulationContext;
  return buildChronicleImport({
    scenario,
    states,
    burgs: matchChronicleBurgs(scenario, currentMap()),
    today: { year: currentYear, month: currentMonth, day: currentDay },
    language: i18n.language
  });
}

export function applyChronicleImport(scenario: ChronicleScenario, states: Record<string, number>): void {
  const { wars, scheduled, report } = previewChronicleImport(scenario, states);
  if (!importChronicle({ wars, scheduled })) return;
  chronicleImportDialogStore.getState().close();
  document.dispatchEvent(new CustomEvent("fmg:refresh-editors"));
  tip(
    i18n.t("dialogs.chronicleImport.applied", { count: report.imported, scheduled: report.scheduled }),
    false,
    "success",
    5000
  );
}
