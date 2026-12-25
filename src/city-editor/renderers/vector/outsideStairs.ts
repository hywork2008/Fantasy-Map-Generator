import { planAxes } from "@/buildings/placementContract";
import { placementEntrances } from "@/buildings/placementModels";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorStreetSurface } from "./reliefStreets";
import { type ReliefPrism, STONE_COLOR } from "./reliefYards";
import type { SurfacePlacer } from "./surfacePlacer";

/** The stone landings and stairs before the raised doorways of landmark models. */
export function outsideStairPrisms(
  roads: VectorStreetSurface,
  pendingStairs: SurfacePlacer["pendingStairs"],
  groundAt: (point: Point) => number
): ReliefPrism[] {
  const prisms: ReliefPrism[] = [];
  // External stone landings and wall-parallel stairs for elevated landmark plinths whose models declare doorways (§5.1).
  // Running parallel to the plinth wall keeps the stairs inside the 2 m precinct margin so adjacent lanes stay clear,
  // and emitting each riser as a prism matches the landing's stonework without `buildingSurfaces`' 0.5 m² floor.
  {
    const LANDING_DEPTH = 1.5,
      STEP_RISER = 0.16,
      STEP_TREAD = 0.28;
    const groundOrRoad = (p: Point) => Math.min(groundAt(p), roads.roadAt(p) ?? Infinity);
    for (const { placement, floor } of pendingStairs) {
      const modelEntrances = placementEntrances(placement.modelId, placement.appearance?.quality);
      if (!modelEntrances.length) continue;
      const { axisX, axisZ } = planAxes((placement.facingDegrees * Math.PI) / 180);
      modelEntrances.forEach((e, idx) => {
        const edge: Point = [
            placement.position[0] + e.local[0] * axisX[0] + e.local[1] * axisZ[0],
            placement.position[1] + e.local[0] * axisX[1] + e.local[1] * axisZ[1]
          ],
          u: Point = [
            e.outward[0] * axisX[0] + e.outward[1] * axisZ[0],
            e.outward[0] * axisX[1] + e.outward[1] * axisZ[1]
          ],
          t: Point = [-u[1], u[0]],
          nearOut: Point = [edge[0] + u[0] * (LANDING_DEPTH * 0.5), edge[1] + u[1] * (LANDING_DEPTH * 0.5)],
          drop = floor - groundOrRoad(nearOut);
        if (drop <= 0.3) return;
        const landingHalf = Math.max(1.4, e.widthMeters / 2 + 0.2),
          top = floor - 0.02,
          // Pick the tangent direction climbing uphill so the stair meets the ground in the shortest run.
          probeA: Point = [nearOut[0] + t[0] * 3, nearOut[1] + t[1] * 3],
          probeB: Point = [nearOut[0] - t[0] * 3, nearOut[1] - t[1] * 3],
          dir = groundOrRoad(probeA) >= groundOrRoad(probeB) ? 1 : -1,
          tx = t[0] * dir,
          ty = t[1] * dir,
          // Landing box protruding LANDING_DEPTH from the plinth edge in front of the doorway.
          landingRing: Point[] = [
            [edge[0] - tx * landingHalf, edge[1] - ty * landingHalf],
            [edge[0] + tx * landingHalf, edge[1] + ty * landingHalf],
            [edge[0] + tx * landingHalf + u[0] * LANDING_DEPTH, edge[1] + ty * landingHalf + u[1] * LANDING_DEPTH],
            [edge[0] - tx * landingHalf + u[0] * LANDING_DEPTH, edge[1] - ty * landingHalf + u[1] * LANDING_DEPTH]
          ],
          landingLow = Math.min(...landingRing.map(groundOrRoad));
        prisms.push({
          id: `${placement.id}:landing:${idx}`,
          ring: landingRing,
          bottom: landingRing.map(() => landingLow - 0.3),
          top: landingRing.map(() => top),
          sideColor: STONE_COLOR,
          capColor: "#d4cbb8"
        });
        // Walk parallel to the wall from the landing's edge, emitting one stone step prism per riser until grounded.
        const startEdge: Point = [edge[0] + tx * landingHalf, edge[1] + ty * landingHalf];
        for (let k = 0; k < 30; k++) {
          const d0 = k * STEP_TREAD,
            d1 = (k + 1) * STEP_TREAD,
            stepTop = top - (k + 1) * STEP_RISER,
            stepRing: Point[] = [
              [startEdge[0] + tx * d0, startEdge[1] + ty * d0],
              [startEdge[0] + tx * d1, startEdge[1] + ty * d1],
              [startEdge[0] + tx * d1 + u[0] * LANDING_DEPTH, startEdge[1] + ty * d1 + u[1] * LANDING_DEPTH],
              [startEdge[0] + tx * d0 + u[0] * LANDING_DEPTH, startEdge[1] + ty * d0 + u[1] * LANDING_DEPTH]
            ],
            stepGrounds = stepRing.map(groundOrRoad),
            stepLow = Math.min(...stepGrounds),
            stepHigh = Math.max(...stepGrounds);
          if (stepTop <= stepLow + 0.02) break;
          prisms.push({
            id: `${placement.id}:step:${idx}:${k}`,
            ring: stepRing,
            bottom: stepRing.map(() => stepLow - 0.3),
            top: stepRing.map(() => stepTop),
            sideColor: STONE_COLOR,
            capColor: "#d4cbb8"
          });
          if (stepTop <= stepHigh + 0.05) break;
        }
      });
    }
  }
  return prisms;
}
