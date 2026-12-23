import { bridgeUsesPath } from "@/city-editor/generators/vector/geometry/network";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/** The skeleton's own share of the road graph and the surroundings it laid: an edit of them shows as a change. */
export function generationFingerprint(doc: VectorCityDocument, ids: Set<string>): string {
  const nodes = Object.values(doc.connections.nodes)
    .filter(n => n.anchors.some(a => ids.has(a.pathId)))
    .map(n => n.id);
  return JSON.stringify({
    nodes: Object.values(doc.connections.nodes).filter(n => nodes.includes(n.id)),
    edges: Object.values(doc.connections.edges).filter(
      e => ids.has(e.pathId) || nodes.includes(e.fromNodeId) || nodes.includes(e.toNodeId)
    ),
    gates: Object.values(doc.connections.gates).filter(g => ids.has(g.wallPathId) || nodes.includes(g.nodeId)),
    circuits: Object.values(doc.connections.circuits).filter(c => ids.has(c.pathId)),
    bridges: Object.values(doc.connections.bridges).filter(b => bridgeUsesPath(b, p => ids.has(p))),
    wallRoads: Object.values(doc.connections.wallRoads).filter(r => ids.has(r.pathId)),
    ...(doc.environment?.landscape ? { landscape: doc.environment.landscape } : {}),
    ...(doc.environment?.harbor ? { harbor: doc.environment.harbor } : {}),
    ...(doc.environment?.defenses ? { defenses: doc.environment.defenses } : {})
  });
}
