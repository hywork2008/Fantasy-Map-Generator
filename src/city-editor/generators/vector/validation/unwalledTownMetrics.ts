import { nearestOnPolyline, pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { cellHouseCount, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { villageArms } from "@/city-editor/generators/vector/generation/villagePlan";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * How far an unwalled town is from the round, gridded and scattered ones turned down before
 * (docs/plan/ce-meshless-unwalled-irregular-town.md §7). They only sort out plain failures: the town is judged by eye.
 */
export interface UnwalledTownMetrics {
  /** K1: for each main road, its length over the straight distance, along the 200 m from the centre. */
  roadBends: number[];
  /** K2: how aligned each house is with the 60 nearest (1: all parallel or square, 0: every way). */
  localOrder: number;
  /** K3: share of the main roads' sides, 30–250 m from the centre, with a house or a facility on them. */
  roadsideShare: number;
  /** K4: land of the street blocks, in hectares. */
  blockHectares: number;
  /** K5: share of that land in blocks with neither house nor facility, parks aside. */
  emptyBlockShare: number;
  houses: number;
}

const BEND_REACH_METERS = 200;
const ORDER_NEIGHBOURS = 60;
const ORDER_SAMPLES = 150;
const ROADSIDE_METERS: readonly [number, number] = [30, 250];
const ROADSIDE_DEPTH_METERS = 20;
/** A square's front stands farther from the road's middle: the square itself counts as the roadside's use. */
const EMPTY_COVER = 0.05;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function measureUnwalledTown(doc: VectorCityDocument): UnwalledTownMetrics {
  const houses: { c: Point; angle: number }[] = [],
    sites = Object.values(doc.placements).map(p => ({
      c: polygonCentroid(p.site.outer),
      ring: [...p.site.outer, p.site.outer[0]]
    })),
    features = Object.values(doc.environment?.features ?? {}).map(f => [...f.boundary.outer, f.boundary.outer[0]]);
  const parks = new Set(doc.urban?.parks?.map(p => p.id));
  let area = 0,
    empty = 0;
  for (const cell of Object.values(doc.fabric?.cells ?? {})) {
    const ring = unpackPoints(cell.ring, cell.origin),
      a = Math.abs(polygonArea(ring)),
      offsets = cell.houses.offsets,
      count = cellHouseCount(cell);
    let built = 0;
    for (let i = 0; i < count; i++) {
      const end = i + 1 < offsets.length ? offsets[i + 1] : cell.houses.coords.length / 2,
        house = unpackPoints(cell.houses.coords, cell.origin, offsets[i], end);
      let long = 0,
        angle = 0;
      house.forEach((p, k) => {
        const q = house[(k + 1) % house.length],
          l = distance(p, q);
        if (l > long) {
          long = l;
          angle = Math.atan2(q[1] - p[1], q[0] - p[0]);
        }
      });
      built += Math.abs(polygonArea(house));
      houses.push({ c: polygonCentroid(house), angle });
    }
    area += a;
    const c = polygonCentroid(ring);
    if (parks.has(cell.id)) continue;
    if (built < a * EMPTY_COVER && !sites.some(s => distance(s.c, c) < Math.sqrt(a) / 2 || pointInPolygon(s.c, ring)))
      empty += a;
  }
  const step = Math.max(1, Math.ceil(houses.length / ORDER_SAMPLES)),
    orders = houses
      .filter((_, i) => i % step === 0)
      .map(h => {
        const near = houses
          .map(o => ({ o, d: distance(o.c, h.c) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, ORDER_NEIGHBOURS);
        return (
          Math.hypot(
            near.reduce((n, x) => n + Math.cos(4 * x.o.angle), 0),
            near.reduce((n, x) => n + Math.sin(4 * x.o.angle), 0)
          ) / near.length
        );
      });
  const arms = villageArms(doc).map(a => a.points as Point[]),
    water = allVectorWater(doc).flatMap(w => [w.outer, ...w.holes]),
    roadBends = arms.map(line => {
      let run = 0,
        k = 0;
      while (k + 1 < line.length && run < BEND_REACH_METERS) run += distance(line[k], line[++k]);
      return run / Math.max(1e-9, distance(line[0], line[k]));
    });
  let sides = 0,
    used = 0;
  for (const line of arms) {
    let run = 0;
    for (let i = 1; i < line.length && run < ROADSIDE_METERS[1]; i++) {
      const a = line[i - 1],
        b = line[i],
        l = distance(a, b);
      if (l < 1e-6) continue;
      const u: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      for (let s = 0; s < l; s += 5) {
        if (run + s < ROADSIDE_METERS[0] || run + s > ROADSIDE_METERS[1]) continue;
        const p: Point = [a[0] + u[0] * s, a[1] + u[1] * s];
        if (water.some(r => nearestOnPolyline(p, [...r, r[0]]).dist < ROADSIDE_DEPTH_METERS)) continue;
        for (const side of [1, -1]) {
          const front: Point = [p[0] - u[1] * side * 8, p[1] + u[0] * side * 8],
            beside = (c: Point) => {
              const x = c[0] - p[0],
                y = c[1] - p[1],
                out = (-x * u[1] + y * u[0]) * side;
              return out > 0 && out < ROADSIDE_DEPTH_METERS && Math.abs(x * u[0] + y * u[1]) < 7;
            };
          sides++;
          if (
            houses.some(h => beside(h.c)) ||
            [...sites.map(x => x.ring), ...features].some(
              r => nearestOnPolyline(front, r).dist < 6 || Math.abs(windingOf(front, r)) > 0
            )
          )
            used++;
        }
      }
      run += l;
    }
  }
  return {
    roadBends,
    localOrder: orders.length ? orders.reduce((n, x) => n + x, 0) / orders.length : 0,
    roadsideShare: sides ? used / sides : 0,
    blockHectares: area / 1e4,
    emptyBlockShare: area ? empty / area : 0,
    houses: houses.length
  };
}

/** Non-zero inside a closed line. */
function windingOf(p: Point, ring: readonly Point[]): number {
  let n = 0;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1],
      b = ring[i],
      left = (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
    if (a[1] <= p[1] && b[1] > p[1] && left > 0) n++;
    else if (a[1] > p[1] && b[1] <= p[1] && left < 0) n--;
  }
  return n;
}
