/**
 * Technology graph as the technology tree view consumes it.
 * Design: docs/plan/technology-tree-and-erroneous-knowledge.md §3.
 */

export interface TechGraphNode {
  id: string;
  era: number;
  /** Display grouping (TechnologyDomain); the 3D view places each domain at its own angle. */
  domain?: string;
  /** "erroneous" / "wrongButUseful" knowledge is drawn differently; omitted = sound. */
  validity?: string;
}

export interface TechGraphEdge {
  /** Prerequisite technology. */
  source: string;
  /** Technology that requires `source`. */
  target: string;
}

export interface TechGraph {
  nodes: TechGraphNode[];
  /** Prerequisite edges only; they drive placement. */
  edges: TechGraphEdge[];
  /**
   * Supersession links, display only (never in placement or ranks): `source` is the replacing
   * knowledge, `target` the erroneous knowledge it makes decline. They point back in time.
   */
  supersessions?: TechGraphEdge[];
}
