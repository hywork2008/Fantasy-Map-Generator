import { facePoints } from "@/city-editor/generators/mesh";
import type { DocumentsState } from "@/city-editor/state/editorSession";
import type { Id } from "@/city-editor/types/document";
import { vertexPairKey } from "./editorGeometry";

/** Where the mesh edges, routes, faces and vertices are, looked up while drawing and picking. */
export interface SpatialIndex {
  edgeIdsByVertex: Map<Id, Id[]>;
  routeEdgesByGroup: Map<Id, Id[]>;
  routeGroupsByEdge: Map<Id, Id[]>;
  /** Side of the square grid cells, in metres, that `faceBuckets` and `vertexBuckets` are keyed by. */
  faceBucketSize: number;
  faceBuckets: Map<string, Id[]>;
  vertexBuckets: Map<string, Id[]>;
}

export interface SpatialIndexContext {
  /** Refilled in place, so its readers keep the same object. */
  spatialIndex: SpatialIndex;
  documents: DocumentsState;
}
/** An empty index with face buckets `faceBucketSize` metres wide. */
export function createSpatialIndex(faceBucketSize: number): SpatialIndex {
  return {
    routeEdgesByGroup: new Map(),
    routeGroupsByEdge: new Map(),
    edgeIdsByVertex: new Map(),
    faceBuckets: new Map(),
    vertexBuckets: new Map(),
    faceBucketSize
  };
}

export function createSpatialIndexController(ctx: SpatialIndexContext) {
  function rebuildEditorIndexes(): void {
    const edgeByVertices = new Map<string, Id>();
    ctx.spatialIndex.edgeIdsByVertex = new Map();
    for (const edge of Object.values(ctx.documents.documentState.mesh.edges)) {
      edgeByVertices.set(vertexPairKey(edge.a, edge.b), edge.id);
      ctx.spatialIndex.edgeIdsByVertex.set(edge.a, [...(ctx.spatialIndex.edgeIdsByVertex.get(edge.a) ?? []), edge.id]);
      ctx.spatialIndex.edgeIdsByVertex.set(edge.b, [...(ctx.spatialIndex.edgeIdsByVertex.get(edge.b) ?? []), edge.id]);
    }

    ctx.spatialIndex.routeEdgesByGroup = new Map();
    ctx.spatialIndex.routeGroupsByEdge = new Map();
    for (const group of ctx.documents.documentState.featureGroups) {
      const edgeIds =
        group.kind === "river"
          ? group.vertices.slice(1).flatMap((vertexId, index) => {
              const edgeId = edgeByVertices.get(vertexPairKey(group.vertices[index], vertexId));
              return edgeId ? [edgeId] : [];
            })
          : group.segments.map(segment => segment.edgeId);
      ctx.spatialIndex.routeEdgesByGroup.set(group.id, edgeIds);
      for (const edgeId of edgeIds)
        ctx.spatialIndex.routeGroupsByEdge.set(edgeId, [
          ...(ctx.spatialIndex.routeGroupsByEdge.get(edgeId) ?? []),
          group.id
        ]);
    }

    ctx.spatialIndex.faceBucketSize = Math.max(
      ctx.documents.documentState.frame.blockSizeMeters * 2,
      ctx.documents.documentState.frame.extentMeters / 32
    );
    ctx.spatialIndex.faceBuckets = new Map();
    for (const face of Object.values(ctx.documents.documentState.mesh.faces)) {
      if (face.boundary.some(ref => !ctx.documents.documentState.mesh.edges[ref.edgeId])) continue;
      const points = facePoints(ctx.documents.documentState.mesh, face);
      if (!points.length || points.some(p => !p.every(Number.isFinite))) continue;
      const minX = Math.min(...points.map(point => point[0]));
      const maxX = Math.max(...points.map(point => point[0]));
      const minY = Math.min(...points.map(point => point[1]));
      const maxY = Math.max(...points.map(point => point[1]));
      for (
        let x = Math.floor(minX / ctx.spatialIndex.faceBucketSize);
        x <= Math.floor(maxX / ctx.spatialIndex.faceBucketSize);
        x++
      ) {
        for (
          let y = Math.floor(minY / ctx.spatialIndex.faceBucketSize);
          y <= Math.floor(maxY / ctx.spatialIndex.faceBucketSize);
          y++
        ) {
          const key = `${x},${y}`;
          ctx.spatialIndex.faceBuckets.set(key, [...(ctx.spatialIndex.faceBuckets.get(key) ?? []), face.id]);
        }
      }
    }

    // Same grid, keyed by vertex position, so closestVertexId() can scan a
    // handful of nearby buckets instead of every vertex on each hover move.
    ctx.spatialIndex.vertexBuckets = new Map();
    for (const vertex of Object.values(ctx.documents.documentState.mesh.vertices)) {
      const key = `${Math.floor(vertex.point[0] / ctx.spatialIndex.faceBucketSize)},${Math.floor(vertex.point[1] / ctx.spatialIndex.faceBucketSize)}`;
      ctx.spatialIndex.vertexBuckets.set(key, [...(ctx.spatialIndex.vertexBuckets.get(key) ?? []), vertex.id]);
    }
  }
  return { rebuildEditorIndexes };
}
