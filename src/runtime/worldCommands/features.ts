import type { WorldContext } from "@/context/worldContext";
import type { LegacyMutationOutcome } from "./commit";

export interface FeaturePatchRequest {
  readonly featureId: number;
  readonly name?: string;
  readonly group?: string;
}

export interface PatchFeatureCommand {
  readonly type: "feature.patch";
  readonly payload: FeaturePatchRequest;
}

export interface MoveFeatureVertexRequest {
  readonly featureId: number;
  readonly vertexId: number;
  readonly x: number;
  readonly y: number;
}

export interface MoveFeatureVertexCommand {
  readonly type: "feature.vertexMove";
  readonly payload: MoveFeatureVertexRequest;
}

export function patchFeature(world: WorldContext, request: FeaturePatchRequest): LegacyMutationOutcome<void> {
  if (!Number.isInteger(request.featureId)) {
    throw new Error(`feature command received invalid feature ${request.featureId}`);
  }
  const feature = world.pack.features[request.featureId];
  if (!feature) throw new Error(`feature command could not find feature ${request.featureId}`);

  let changed = false;
  if (request.name !== undefined && feature.name !== request.name) {
    feature.name = request.name;
    changed = true;
  }
  if (request.group !== undefined && feature.group !== request.group) {
    feature.group = request.group;
    changed = true;
  }
  return { result: undefined, topics: changed ? ["map.topology"] : [] };
}

export function moveFeatureVertex(world: WorldContext, request: MoveFeatureVertexRequest): LegacyMutationOutcome<void> {
  const { featureId, vertexId, x, y } = request;
  if (!Number.isInteger(vertexId) || !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("feature.vertexMove requires a vertex id and finite coordinates");
  }
  const feature = world.pack.features[featureId];
  if (!feature?.vertices?.includes(vertexId)) {
    throw new Error(`feature.vertexMove could not find vertex ${vertexId} on feature ${featureId}`);
  }
  if (!world.pack.vertices.p[vertexId]) {
    throw new Error(`feature.vertexMove could not find vertex ${vertexId}`);
  }
  const current = world.pack.vertices.p[vertexId];
  if (current[0] === x && current[1] === y) return { result: undefined, topics: [] };

  world.pack.vertices.p[vertexId] = [x, y];
  feature.area = Math.abs(polygonArea(feature.vertices.map(id => world.pack.vertices.p[id])));
  return { result: undefined, topics: ["map.topology"] };
}

function polygonArea(points: readonly (readonly [number, number])[]): number {
  let area = 0;
  for (let index = 0; index < points.length; index++) {
    const [x1, y1] = points[index];
    const [x2, y2] = points[(index + 1) % points.length];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}
