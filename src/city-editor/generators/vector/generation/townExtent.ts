import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * Half the side of the square its works beside the roads and the river keep to: the generation range, or in an unwalled
 * town in uneven blocks the map shown, as what it laid beyond would be lost when the map is cut out.
 */
export function vectorWorksHalf(doc: Pick<VectorCityDocument, "frame" | "context">): number {
  const { extentMeters, mapExtentMeters } = doc.frame;
  return (doc.context.townPlan && mapExtentMeters ? Math.min(mapExtentMeters, extentMeters) : extentMeters) / 2;
}

/**
 * The map the town's size gives (multiplier 1): what a rule reads where the map's size stands for the town's size.
 * A town generated on a range wider than its map keeps it apart (docs/plan/ce-meshless-widened-frame.md §10.2), so
 * the town is the same whatever its map; any other document's map is its own.
 */
export function vectorTownExtent(doc: Pick<VectorCityDocument, "frame">): number {
  return doc.frame.townExtentMeters ?? doc.frame.extentMeters;
}
