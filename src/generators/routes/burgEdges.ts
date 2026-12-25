import Delaunator from "delaunator";
import { distanceSquared } from "@/utils";
import type { Point } from "../voronoi";

type RouteGraphEdge = { from: number; to: number; triangleIndex: number };

type PortEdge = [number, number];

// Urquhart graph is obtained by removing the longest edge from each triangle in the Delaunay triangulation
// this gives us an aproximation of a desired road network, i.e. connections between burgs
// code from https://observablehq.com/@mbostock/urquhart-graph
export function calculateUrquhartEdges(points: Point[]): PortEdge[] {
  if (points.length < 2) return []; // No connection for less than 2 points
  if (points.length === 2) return [[0, 1]]; // Direct connection for exactly two points

  const { edges, removed } = calculateDelaunayEdges(points);
  return edges.filter(edge => !removed[edge.triangleIndex]).map(({ from, to }) => [from, to]);
}

/**
 * Retains the sparse Urquhart network and restores each port's closest
 * Delaunay neighbour that the Urquhart pass removed. This is deliberately
 * not the absolute nearest neighbour: Urquhart already retains those edges.
 */
export function calculateAugmentedEdges(points: Point[]): PortEdge[] {
  if (points.length < 2) return []; // No connection for less than 2 points
  if (points.length === 2) return [[0, 1]]; // Direct connection for exactly two points

  const { edges, removed } = calculateDelaunayEdges(points);
  const selectedEdges = new Map<string, PortEdge>();
  const closestRemovedEdge = Array.from({ length: points.length }, () => ({
    edge: undefined as RouteGraphEdge | undefined,
    distance: Infinity
  }));

  for (const edge of edges) {
    if (!removed[edge.triangleIndex]) {
      selectedEdges.set(getRouteEdgeKey(edge.from, edge.to), [edge.from, edge.to]);
      continue;
    }

    const distance = distanceSquared(points[edge.from], points[edge.to]);
    for (const portId of [edge.from, edge.to]) {
      if (distance < closestRemovedEdge[portId].distance) {
        closestRemovedEdge[portId] = { edge, distance };
      }
    }
  }

  for (const { edge } of closestRemovedEdge) {
    if (!edge) continue;
    selectedEdges.set(getRouteEdgeKey(edge.from, edge.to), [edge.from, edge.to]);
  }

  return [...selectedEdges.values()];
}

function calculateDelaunayEdges(points: Point[]) {
  const score = (p0: number, p1: number) => distanceSquared(points[p0], points[p1]);

  const { halfedges, triangles } = Delaunator.from(points);
  const n = triangles.length;

  const removed = new Uint8Array(n);

  for (let e = 0; e < n; e += 3) {
    const p0 = triangles[e],
      p1 = triangles[e + 1],
      p2 = triangles[e + 2];

    const p01 = score(p0, p1),
      p12 = score(p1, p2),
      p20 = score(p2, p0);

    removed[
      p20 > p01 && p20 > p12
        ? Math.max(e + 2, halfedges[e + 2])
        : p12 > p01 && p12 > p20
          ? Math.max(e + 1, halfedges[e + 1])
          : Math.max(e, halfedges[e])
    ] = 1;
  }

  const edges: RouteGraphEdge[] = [];
  for (let e = 0; e < n; ++e) {
    if (e > halfedges[e]) {
      const t0 = triangles[e];
      const t1 = triangles[e % 3 === 2 ? e - 2 : e + 1];
      edges.push({ from: t0, to: t1, triangleIndex: e });
    }
  }

  return { edges, removed };
}

function getRouteEdgeKey(from: number, to: number): string {
  return from < to ? `${from}-${to}` : `${to}-${from}`;
}

/**
 * Preserve a coastal sea-lane backbone even when navigable river ports alter
 * the all-port Delaunay graph. River ports still contribute to `portEdges`;
 * this only adds missing edges between ports that have a direct sea haven.
 */
export function addCoastalBackboneEdges(
  points: Point[],
  portEdges: PortEdge[],
  coastalPortIndices: number[]
): PortEdge[] {
  if (coastalPortIndices.length < 2) return portEdges;

  const mergedEdges = new Map<string, PortEdge>();
  for (const edge of portEdges) mergedEdges.set(getRouteEdgeKey(...edge), edge);

  const coastalPoints = coastalPortIndices.map(index => points[index]);
  for (const [fromId, toId] of calculateUrquhartEdges(coastalPoints)) {
    const edge: PortEdge = [coastalPortIndices[fromId], coastalPortIndices[toId]];
    mergedEdges.set(getRouteEdgeKey(...edge), edge);
  }

  return [...mergedEdges.values()];
}
