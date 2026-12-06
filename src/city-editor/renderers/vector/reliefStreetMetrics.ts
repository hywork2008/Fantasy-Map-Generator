import type { Point } from "@/city-editor/types/primitives";
import type { RoadRibbon } from "@/utils/roadSurface";

/**
 * Numeric checks of the streets on natural relief (docs/plan/ce-meshless-natural-relief.md §10): where a street's
 * surface steps where it should not, how much stone face its edges show, how far it leans across, how steep its carts
 * climb, and how far a house's floor lies from the street before its door.
 */
export interface ReliefStreetMetrics {
  /**
   * Steps: where the rise between neighbouring points of one surface kind, along or across a road, jumps by more than
   * STEP_METERS from the rise before it. A steep street climbs evenly and is no step.
   */
  surfaceSteps: { count: number; maxMeters: number; at: Point[] };
  /** Stone faces by kind: area (m²) and tallest (m). */
  faces: Record<string, { areaSquareMeters: number; maxHeightMeters: number }>;
  /** Road length (m) by how far the surface leans across: <2%, 2–5%, 5–8%, 8–12%, >12%. */
  crossFall: number[];
  /**
   * Cart-road length (m) climbing more than 10%: on highways outside the town, a fault (§5.2.6); on the town's streets,
   * reported only, as the short steep streets of a town's core are kept (§5.2.1).
   */
  steepCart: { highwayMeters: number; townMeters: number };
  /** Houses whose floor departs more than 0.3 m from the street before their door + the entrance step. */
  entrances: { count: number; off: number; maxMeters: number };
}

const STEP_METERS = 0.3;
const ALONG = 0.5;
const CROSS_BINS = [0.02, 0.05, 0.08, 0.12];

export function reliefStreetMetrics(input: {
  ribbons: readonly RoadRibbon[];
  /** The drawn road surface, null off every road, and the kind of surface there (a footway is a kind of its own). */
  surfaceAt(point: Point): { z: number; kind: string } | null;
  faces: { kind: string; triangles: readonly number[] }[];
  entrances?: { floor: number; level: number | null }[];
}): ReliefStreetMetrics {
  const steps: Point[] = [];
  let maxStep = 0;
  /** Walk a line of points 0.5 m apart, comparing each rise with the one before. */
  const walk = (line: Point[]) => {
    let previous: { z: number; kind: string } | null = null,
      rise: number | null = null;
    for (const p of line) {
      const hit = input.surfaceAt(p);
      if (!hit || !previous || hit.kind !== previous.kind) {
        rise = null;
        previous = hit;
        continue;
      }
      const next = hit.z - previous.z;
      if (rise !== null && Math.abs(next - rise) > STEP_METERS) {
        steps.push(p);
        maxStep = Math.max(maxStep, Math.abs(next - rise));
      }
      rise = next;
      previous = hit;
    }
  };
  const crossFall = CROSS_BINS.map(() => 0).concat(0);
  const steepCart = { highwayMeters: 0, townMeters: 0 };
  for (const ribbon of input.ribbons) {
    const half = ribbon.widthMeters / 2,
      line = ribbon.centerline;
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i],
        b = line[i + 1],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        length = Math.hypot(dx, dy);
      if (length < 1e-6) continue;
      const ux = dx / length,
        uy = dy / length,
        n = Math.max(1, Math.ceil(length / ALONG));
      walk(Array.from({ length: n + 1 }, (_, s): Point => [a[0] + (dx * s) / n, a[1] + (dy * s) / n]));
      // Across the road every 4 m: steps inside its width, and how far it leans.
      for (let s = 0.5; s < length; s += 4) {
        const c: Point = [a[0] + ux * s, a[1] + uy * s],
          across = (o: number): Point => [c[0] - uy * o, c[1] + ux * o];
        const line: Point[] = [];
        for (let o = -half + 0.25; o <= half - 0.25 + 1e-6; o += ALONG) line.push(across(o));
        walk(line);
        const left = input.surfaceAt(across(half - 0.25)),
          right = input.surfaceAt(across(-half + 0.25));
        if (left && right && left.kind === right.kind) {
          const fall = Math.abs(left.z - right.z) / Math.max(0.5, 2 * half - 0.5),
            bin = CROSS_BINS.findIndex(limit => fall < limit);
          crossFall[bin < 0 ? CROSS_BINS.length : bin] += Math.min(4, length - s + 0.5);
        }
      }
      if ((ribbon.gradeClass ?? "cart") === "cart") {
        const za = input.surfaceAt([a[0], a[1]]),
          zb = input.surfaceAt([b[0], b[1]]);
        if (za && zb && za.kind === zb.kind && Math.abs(za.z - zb.z) / length > 0.1 + 1e-6) {
          if (za.kind === "highway") steepCart.highwayMeters += length;
          else steepCart.townMeters += length;
        }
      }
    }
  }
  const faces: ReliefStreetMetrics["faces"] = {};
  for (const { kind, triangles } of input.faces) {
    faces[kind] ??= { areaSquareMeters: 0, maxHeightMeters: 0 };
    const entry = faces[kind];
    for (let i = 0; i + 8 < triangles.length; i += 9) {
      const ax = triangles[i + 3] - triangles[i],
        ay = triangles[i + 4] - triangles[i + 1],
        az = triangles[i + 5] - triangles[i + 2],
        bx = triangles[i + 6] - triangles[i],
        by = triangles[i + 7] - triangles[i + 1],
        bz = triangles[i + 8] - triangles[i + 2];
      entry.areaSquareMeters += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
      const ys = [triangles[i + 1], triangles[i + 4], triangles[i + 7]];
      entry.maxHeightMeters = Math.max(entry.maxHeightMeters, Math.max(...ys) - Math.min(...ys));
    }
  }
  let off = 0,
    maxOff = 0;
  for (const { floor, level } of input.entrances ?? []) {
    if (level === null) continue;
    const departure = Math.abs(floor - level - 0.15);
    maxOff = Math.max(maxOff, departure);
    if (departure > 0.3) off++;
  }
  return {
    surfaceSteps: { count: steps.length, maxMeters: maxStep, at: steps },
    faces,
    crossFall,
    steepCart,
    entrances: { count: input.entrances?.length ?? 0, off, maxMeters: maxOff }
  };
}
