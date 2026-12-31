import { rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { fmgRelief } from "@/city-editor/generators/vector/relief";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorSite } from "@/city-editor/types/vector/generation";

export function seal(doc: VectorCityDocument, site: VectorSite): VectorCityDocument {
  doc.site = site;
  const heightfield = site.descriptor?.terrain.heightfield;
  // Level ground needs no relief: the site stands on the flat datum. FMG's heights are the natural relief's low
  // frequency (docs/plan/ce-meshless-natural-relief.md §6.2).
  const relief = heightfield && doc.frame.extentMeters <= 10000 ? fmgRelief(heightfield, doc.recipe.seed) : undefined;
  if (relief) doc.environment = { features: {}, hidden: [], relief };
  if (!containsRegion(site.domain, site.center) || containsRegion(allVectorWater(doc), site.center))
    throw new Error("site-center-water");
  rebuildRoadGraph(doc);
  assertVectorDocument(doc);
  return doc;
}
