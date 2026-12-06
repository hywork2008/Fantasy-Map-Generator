/**
 * 3D technology tree placement (docs/plan/technology-tree-and-erroneous-knowledge.md §3.3).
 *
 * x is pinned to time (assignTechnologyRanks); y/z are left to the force simulation, with each
 * domain pulled toward its own angle around the x axis so cross-domain links run inside or around
 * the cylinder instead of across other domains. Starting positions are derived from ids, so the
 * same graph always settles into the same shape.
 */

import { assignTechnologyRanks } from "./ranks";
import type { TechGraph } from "./types";

export interface Tree3dOptions {
  /** Distance along x between consecutive time slots. */
  xStep: number;
  /** Radius of the cylinder domains are pulled toward. */
  radius: number;
  /** Max starting offset (as a fraction of radius) so same-slot, same-domain nodes do not coincide. */
  jitter: number;
}

export const DEFAULT_TREE3D_OPTIONS: Tree3dOptions = { xStep: 22, radius: 140, jitter: 0.3 };

export interface Tree3dNodeSeed {
  id: string;
  /** Pinned x (time). */
  fx: number;
  /** Starting position. */
  x: number;
  y: number;
  z: number;
  /** Point the domain force pulls (y, z) toward. */
  targetY: number;
  targetZ: number;
}

export interface Tree3dEraBand {
  era: number;
  xStart: number;
  xEnd: number;
}

export interface Tree3dLayout {
  nodes: Tree3dNodeSeed[];
  eraBands: Tree3dEraBand[];
  /** Angle (radians) of each domain around the x axis. */
  domainAngles: Map<string, number>;
}

/** Angle per domain: `domainOrder` spaced evenly around the circle; unknown domains go last. */
export function domainAnglesFor(domainOrder: readonly string[], present: Iterable<string>): Map<string, number> {
  const ordered = [...domainOrder];
  for (const domain of present) if (!ordered.includes(domain)) ordered.push(domain);
  return new Map(ordered.map((domain, i) => [domain, (2 * Math.PI * i) / ordered.length]));
}

export function buildTechTree3dLayout(
  graph: TechGraph,
  domainOrder: readonly string[],
  options: Partial<Tree3dOptions> = {}
): Tree3dLayout {
  const opts = { ...DEFAULT_TREE3D_OPTIONS, ...options };
  const ranks = assignTechnologyRanks(graph);
  const maxRank = Math.max(0, ...ranks.values());
  const xOf = (rank: number) => (rank - maxRank / 2) * opts.xStep;
  const domainAngles = domainAnglesFor(
    domainOrder,
    graph.nodes.map(n => n.domain ?? "")
  );

  const nodes = graph.nodes.map(node => {
    const angle = domainAngles.get(node.domain ?? "") ?? 0;
    const targetY = Math.cos(angle) * opts.radius;
    const targetZ = Math.sin(angle) * opts.radius;
    const [jy, jz] = idJitter(node.id);
    const fx = xOf(ranks.get(node.id) ?? 0);
    return {
      id: node.id,
      fx,
      x: fx,
      y: targetY + jy * opts.jitter * opts.radius,
      z: targetZ + jz * opts.jitter * opts.radius,
      targetY,
      targetZ
    };
  });

  const bands = new Map<number, Tree3dEraBand>();
  for (const node of graph.nodes) {
    const x = xOf(ranks.get(node.id) ?? 0);
    const band = bands.get(node.era) ?? { era: node.era, xStart: x, xEnd: x };
    band.xStart = Math.min(band.xStart, x);
    band.xEnd = Math.max(band.xEnd, x);
    bands.set(node.era, band);
  }

  return { nodes, eraBands: [...bands.values()].sort((a, b) => a.era - b.era), domainAngles };
}

/** Deterministic pair in [-1, 1) from an id (FNV-1a). */
function idJitter(id: string): [number, number] {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const a = (h & 0xffff) / 0x8000 - 1;
  const b = (h >>> 16) / 0x8000 - 1;
  return [a, b];
}

interface DomainForceNode {
  y?: number;
  z?: number;
  vy?: number;
  vz?: number;
  targetY?: number;
  targetZ?: number;
}

/**
 * d3-force-3d compatible force pulling each node's (y, z) toward its domain target.
 * Nodes without a target are left alone.
 */
export function createDomainForce(strength = 0.06) {
  let nodes: DomainForceNode[] = [];
  const force = (alpha: number) => {
    for (const node of nodes) {
      if (node.targetY === undefined || node.targetZ === undefined) continue;
      node.vy = (node.vy ?? 0) + (node.targetY - (node.y ?? 0)) * strength * alpha;
      node.vz = (node.vz ?? 0) + (node.targetZ - (node.z ?? 0)) * strength * alpha;
    }
  };
  force.initialize = (next: DomainForceNode[]) => {
    nodes = next;
  };
  return force;
}
