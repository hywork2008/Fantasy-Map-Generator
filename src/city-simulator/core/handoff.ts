import type { EditorDocument } from "@/city-editor/types/editorDocument";
import { type CeImportResult, importCeDocument } from "./ceImport";

export const CITY_SIMULATOR_HANDOFF_KEY = "fmg-city-simulator-handoff";

export function saveCitySimulatorHandoff(result: CeImportResult): boolean {
  try {
    localStorage.setItem(CITY_SIMULATOR_HANDOFF_KEY, JSON.stringify(result));
    return true;
  } catch {
    return false;
  }
}

export function loadCitySimulatorHandoff(): CeImportResult | null {
  try {
    const raw = localStorage.getItem(CITY_SIMULATOR_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CeImportResult | null;
    if (!parsed?.layout || !Array.isArray(parsed.shops)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function openCitySimulatorWithDocument(doc: EditorDocument): CeImportResult | null {
  const imported = importCeDocument(doc);
  saveCitySimulatorHandoff(imported);
  const url = new URL("../city-simulator/?import=handoff", window.location.href);
  window.open(url.toString(), "_blank", "noopener");
  return imported;
}
