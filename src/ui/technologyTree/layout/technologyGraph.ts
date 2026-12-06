/**
 * Builds the technology graph from definitions, and the focus subgraph
 * (docs/plan/technology-tree-and-erroneous-knowledge.md §3).
 */

import type { TechnologyDefinition } from "../../../generators/technologyTypes";
import type { TechGraph } from "./types";

export function buildTechnologyGraph(
  definitions: readonly Pick<
    TechnologyDefinition,
    "id" | "era" | "domain" | "prerequisites" | "validity" | "supersededBy"
  >[]
): TechGraph {
  const ids = new Set(definitions.map(d => d.id));
  return {
    nodes: definitions.map(d => ({
      id: d.id,
      era: d.era,
      domain: d.domain,
      ...(d.validity && d.validity !== "sound" ? { validity: d.validity } : {})
    })),
    edges: definitions.flatMap(d => d.prerequisites.filter(p => ids.has(p)).map(p => ({ source: p, target: d.id }))),
    supersessions: definitions.flatMap(d =>
      (d.supersededBy ?? []).filter(s => ids.has(s.id)).map(s => ({ source: s.id, target: d.id }))
    )
  };
}

/**
 * Ancestors and descendants of `focusId` up to `depth` steps each way, as a sub-DAG.
 * Siblings (other children of an ancestor) are left out, and a shared ancestor appears once.
 */
export function extractFocusSubgraph(graph: TechGraph, focusId: string, depth: number): TechGraph {
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const edge of graph.edges) {
    preds.set(edge.target, [...(preds.get(edge.target) ?? []), edge.source]);
    succs.set(edge.source, [...(succs.get(edge.source) ?? []), edge.target]);
  }
  const walk = (next: Map<string, string[]>): Set<string> => {
    const reached = new Set<string>([focusId]);
    let frontier = [focusId];
    for (let step = 0; step < depth && frontier.length; step++) {
      frontier = frontier.flatMap(id => (next.get(id) ?? []).filter(n => !reached.has(n)));
      for (const id of frontier) reached.add(id);
    }
    return reached;
  };
  const ancestors = walk(preds);
  const descendants = walk(succs);
  const members = new Set([...ancestors, ...descendants]);
  return {
    nodes: graph.nodes.filter(n => members.has(n.id)),
    edges: graph.edges.filter(
      e =>
        (ancestors.has(e.source) && ancestors.has(e.target)) || (descendants.has(e.source) && descendants.has(e.target))
    )
  };
}

/** Technologies many others build on; their names stay visible in the overview. */
export function selectLandmarks(graph: TechGraph, minSuccessors: number): Set<string> {
  const successors = new Map<string, number>();
  for (const edge of graph.edges) successors.set(edge.source, (successors.get(edge.source) ?? 0) + 1);
  return new Set([...successors].filter(([, count]) => count >= minSuccessors).map(([id]) => id));
}
