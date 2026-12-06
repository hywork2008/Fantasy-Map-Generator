import { applyImportedFixedCrossings } from "@/city-editor/generators/importedFixedCrossings";
import { resolvePortFrontages } from "@/city-editor/generators/site/portFrontages";
import type { CityDocument } from "@/city-editor/types/document";
import type { GenerationSettings } from "@/city-editor/types/generation";

/** Preserve the source port frontages for berth-specific vessel selection. */
export function applyImportedWaterAccess(document: CityDocument, settings: GenerationSettings): void {
  applyImportedFixedCrossings(document, settings.descriptor);
  const access = settings.descriptor ? resolvePortFrontages(settings.descriptor).burg.waterAccess : undefined;
  if (access) document.waterAccess = structuredClone(access);
  else delete document.waterAccess;
}
