import RBush from "rbush";
import { convexHull, nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import type { FacilityLines } from "@/city-editor/generators/vector/generation/facilityLines";
import { type Box, boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import type { VectorPerimeterPlan } from "@/city-editor/generators/vector/generation/perimeterPlan/types";
import { waterDistance } from "@/city-editor/generators/vector/generation/urbanPacking";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/** A lot whose front lies this close to a street, lane or road faces it. */
const FRONT_METERS = 6;

/** A house lot of the plan, which a facility may take. */
export interface FacilityLot {
  i: number;
  cellId: string;
  polygon: Point[];
  draw: number;
  centroid: Point;
  hull: Point[];
  /** Surely convex; false: unknown. */
  convex: boolean;
  core: boolean;
  box: Box;
}

/** The edge ab of a lot that faces line `k`. */
export interface LotFront {
  a: Point;
  b: Point;
  k: number;
}

export type FacilityLots = ReturnType<typeof createFacilityLots>;

/** The plan's lots with what the facilities have taken of them. */
export function createFacilityLots(
  doc: VectorCityDocument,
  plan: VectorPerimeterPlan,
  { lines, lineIndex }: FacilityLines,
  inside: (p: Point) => boolean,
  barredCell: (cellId: string) => boolean,
  compactV2: boolean
) {
  const sourceHouses = compactV2 ? plan.houses.filter(h => !h.rear) : plan.houses;
  const lots = sourceHouses.map((h, i): FacilityLot => {
    const centroid = polygonCentroid(h.polygon);
    return {
      i,
      cellId: h.cellId,
      polygon: h.polygon,
      draw: h.draw,
      centroid,
      hull: convexHull(h.polygon),
      convex: isConvexRing(h.polygon),
      core: inside(centroid),
      box: boxOf(h.polygon)
    };
  });
  const lotIndex = new RBush<Box & { i: number }>();
  lotIndex.load(lots.map(l => ({ ...l.box, i: l.i })));
  const used = new Set<number>(lots.filter(l => barredCell(l.cellId)).map(l => l.i));
  const cellLotTotal = new Map<string, number>(),
    cellLotUsed = new Map<string, number>();
  if (compactV2) for (const l of lots) cellLotTotal.set(l.cellId, (cellLotTotal.get(l.cellId) ?? 0) + 1);
  const water = new Map<number, number>(),
    fronts = new Map<number, LotFront | undefined>();
  return {
    lots,
    used,
    /** The lots whose box meets `box`. */
    within: (box: Box): FacilityLot[] => lotIndex.search(box).map(item => lots[item.i]),
    /** Whether a street block keeps enough houses when facilities take `addCount` more of its lots (compact-v2). */
    cellAllows(cellId: string, addCount: number, isCore: boolean): boolean {
      if (!compactV2 || !isCore) return true;
      const total = cellLotTotal.get(cellId) ?? 0,
        nextUsed = (cellLotUsed.get(cellId) ?? 0) + addCount,
        minHouses = total <= 3 ? 1 : 2;
      return nextUsed <= Math.floor(total * 0.5) && total - nextUsed >= minHouses;
    },
    take(taken: readonly FacilityLot[], cellId: string): void {
      for (const l of taken) used.add(l.i);
      if (compactV2) cellLotUsed.set(cellId, (cellLotUsed.get(cellId) ?? 0) + taken.length);
    },
    waterOf(i: number): number {
      let d = water.get(i);
      if (d === undefined) {
        d = waterDistance(doc, [{ outer: lots[i].polygon, holes: [] }]);
        water.set(i, d);
      }
      return d;
    },
    /** The lot's front: the edge whose midpoint lies nearest a line. */
    frontOf({ i, polygon }: FacilityLot): LotFront | undefined {
      if (fronts.has(i)) return fronts.get(i);
      let best: (LotFront & { d: number }) | undefined;
      for (let e = 0; e < polygon.length; e++) {
        const a = polygon[e],
          b = polygon[(e + 1) % polygon.length],
          mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        for (const item of lineIndex.search(boxOf([mid], FRONT_METERS))) {
          const hit = nearestOnPolyline(mid, lines[item.k].points);
          if (!best || hit.dist < best.d) best = { a, b, k: item.k, d: hit.dist };
        }
      }
      const front = best && best.d <= FRONT_METERS ? best : undefined;
      fronts.set(i, front);
      return front;
    }
  };
}

/** Whether a lot is surely convex: three or four corners, all turning one way (false: unknown). */
function isConvexRing(ring: Point[]): boolean {
  if (ring.length > 4) return false;
  let way = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      c = ring[(i + 2) % ring.length],
      turn = Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
    if (!turn || (way && turn !== way)) return false;
    way = turn;
  }
  return way !== 0;
}
