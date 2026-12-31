import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorCivicLayout } from "./civic";
import { buildSite } from "./editorSite/buildSite";
import { settleDescriptor } from "./editorSite/descriptorSite";
import { landNeeds } from "./editorSite/landNeeds";
import type { EditorSite } from "./editorSite/siteMaps";
import { standaloneSite } from "./editorSite/standaloneSite";
import { openEditorTown, type VectorEditorGenerationInput } from "./editorSite/town";

export {
  DEFAULT_VECTOR_FRAME_LIMIT,
  manualRoadBearings,
  type VectorEditorGenerationInput
} from "./editorSite/town";

/** The standalone default uses native input geometry, never a mesh or a legacy city conversion. Each step is in
 * `editorSite/`. */
export function vectorInputFromEditor(request: VectorEditorGenerationInput) {
  const town = openEditorTown(request),
    needs = landNeeds(town),
    site: EditorSite = {};
  const { settings, villagePlan, input, civicOptions, frame, native } = town;
  settleDescriptor(town, needs, site);
  const meshRadius = Math.max(
    30,
    frame.cityRadiusMeters - ("cellWidthMeters" in frame ? frame.cellWidthMeters / 3 : 0)
  );
  if (!native || input.lotOccupancy === undefined || !settings.population) {
    const { descriptor } = site;
    let doc = buildSite(town, site, meshRadius);
    // An FMG village's site is its civic centre and a road's width more: where several roads meet at its centre (a
    // trading post's crossroads), the centre has no room to step off them. The site is widened until it does (the
    // user's decision 2026-12-05: a trading post keeps its church and market).
    const civicWanted = vectorCivicLayout(settings.population?.targetPopulation ?? 0, civicOptions).specs.length > 0,
      hasCivic = (d: VectorCityDocument) =>
        Object.keys(d.environment?.features ?? {}).some(id => id.startsWith("feature:civic-"));
    if (descriptor && settings.descriptor && villagePlan && civicWanted)
      for (let attempt = 0; attempt < 3 && !hasCivic(doc); attempt++) {
        descriptor.frame.cityRadiusMeters *= 1.3;
        doc = buildSite(town, site, meshRadius);
      }
    return doc;
  }
  return standaloneSite(town, needs, site, settings.population);
}
