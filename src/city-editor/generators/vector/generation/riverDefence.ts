/** How a town's river is barred: shallow water can be waded, deep water only sailed
 * (docs/plan/ce-meshless-walled-city-medieval-fixes.md D3, D4). */

import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { VectorCityDocument, VectorGate, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { isNaturalRiverPath } from "./townMoat";

/** Water this deep stops men on foot, so towers with a chain between them bar it; anything less needs a wall or a gate. */
export const DEEP_RIVER_METERS = 2;
/** A river of unknown depth is taken this deep for its width, as the mesh editor's river beds are cut. */
export const DEPTH_PER_WIDTH = 0.1;
/** The widest span of a water gate's arch: twice a river cargo vessel's beam. */
export const WATER_GATE_SPAN_METERS = 8;

const riverWidth = (river: VectorPath) => river.width.leftMeters + river.width.rightMeters;

/** The river's depth where the site knows it, else the depth its width suggests. */
export function riverDepthMeters(doc: Pick<VectorCityDocument, "site">, river: VectorPath): number {
  const riverId = river.id.startsWith("fmg-river:") ? Number(river.id.split(":")[1]) : undefined,
    known =
      riverId === undefined ? undefined : doc.site?.descriptor?.rivers.find(r => r.riverId === riverId)?.depthMeters;
  return typeof known === "number" && Number.isFinite(known) && known > 0 ? known : riverWidth(river) * DEPTH_PER_WIDTH;
}

export const isDeepRiver = (doc: Pick<VectorCityDocument, "site">, river: VectorPath): boolean =>
  riverDepthMeters(doc, river) >= DEEP_RIVER_METERS;

/** The water of the site's natural rivers: a synthesized river is a path alone, an FMG one may be a surveyed surface. */
export function townRivers(doc: VectorCityDocument): VectorPolygon[] {
  const surveyed = (doc.site?.water ?? []).filter(w => w.riverPathId),
    represented = new Set(surveyed.map(w => w.riverPathId));
  return [
    ...surveyed.flatMap(w => w.polygons),
    ...Object.values(doc.paths)
      .filter(p => isNaturalRiverPath(p) && !represented.has(p.id))
      .map(pathSurface)
  ];
}

/** What stands in a water gate's opening: an arch with a grate, or a chain between its towers. */
export interface WaterGateWorks {
  kind: "arch" | "chain";
  /** The grate is drawn up: boats pass to a quay within the walls. */
  raised: boolean;
}
export function waterGateWorks(
  doc: Pick<VectorCityDocument, "site" | "paths" | "connections" | "environment">,
  gate: VectorGate
): WaterGateWorks {
  const river = doc.connections.nodes[gate.nodeId]?.anchors
    .map(a => doc.paths[a.pathId])
    .find(p => p && isNaturalRiverPath(p));
  return { kind: river && isDeepRiver(doc, river) ? "chain" : "arch", raised: !!doc.environment?.harbor };
}
