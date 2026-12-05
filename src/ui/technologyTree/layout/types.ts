/**
 * Technology graph as the technology tree view consumes it.
 * Design: docs/plan/technology-tree-and-erroneous-knowledge.md §3.
 */

export interface TechGraphNode {
  id: string;
  era: number;
}

export interface TechGraphEdge {
  /** Prerequisite technology. */
  source: string;
  /** Technology that requires `source`. */
  target: string;
}

export interface TechGraph {
  nodes: TechGraphNode[];
  /** Prerequisite edges only. Supersession links are added by the view as a separate kind. */
  edges: TechGraphEdge[];
}
