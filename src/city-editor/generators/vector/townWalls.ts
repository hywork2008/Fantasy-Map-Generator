import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";

/** Wall paths a feature owns, such as a castle's curtain: its own works, not the town's wall. */
export function featureWallIds(doc: VectorCityDocument): Set<string> {
  return new Set(Object.values(doc.environment?.features ?? {}).flatMap(f => f.pathIds));
}

/** The town's walls: every wall but a feature's own (castle overhaul C2). A castle in an unwalled town does not make
 * the town walled. */
export function townWallPaths(doc: VectorCityDocument): VectorPath[] {
  const owned = featureWallIds(doc);
  return Object.values(doc.paths).filter(p => p.role === "wall" && !owned.has(p.id));
}

/** The circuits of the town's walls (`townWallPaths`). */
export function townCircuits(doc: VectorCityDocument) {
  const owned = featureWallIds(doc);
  return Object.values(doc.connections.circuits).filter(c => !owned.has(c.pathId));
}
