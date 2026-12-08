import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * The map the town's size gives (multiplier 1): what a rule reads where the map's size stands for the town's size.
 * A town generated on a range wider than its map keeps it apart (docs/plan/ce-meshless-widened-frame.md §10.2), so
 * the town is the same whatever its map; any other document's map is its own.
 */
export function vectorTownExtent(doc: Pick<VectorCityDocument, "frame">): number {
  return doc.frame.townExtentMeters ?? doc.frame.extentMeters;
}
