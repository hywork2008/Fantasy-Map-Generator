import { isSimplePolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { packLines, packPoints, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import type { Point } from "@/city-editor/types/document";
import type { VectorFabricCell } from "@/city-editor/types/vector/fabric";
import type { CellPlan } from "./types";

export const roundedOrigin = (points: Point[]): Point => {
  const c = polygonCentroid(points);
  return [Math.round(c[0]) || 0, Math.round(c[1]) || 0];
};
/** Whether the record can keep a street block's outline at centimetre precision; one it cannot holds no house, and
 * its lanes are not recorded (`placeVectorPerimeterHouses`). */
export function recordableCellRing(ring: Point[]): boolean {
  return !!packedRing(ring, roundedOrigin(ring));
}

/**
 * Polyline keeping original float endpoints while dropping vertices that collapse onto the previous vertex when
 * quantized to centimetres relative to `origin`. Returns undefined when fewer than 2 distinct quantized vertices remain.
 */
export function recordableLinePoints(points: Point[], origin: Point): Point[] | undefined {
  if (points.length < 2) return undefined;
  const packed = packPoints(points, origin),
    keptPoints: Point[] = [],
    keptPacked: [number, number][] = [];
  for (let i = 0; i < points.length; i++) {
    const qx = packed[2 * i],
      qy = packed[2 * i + 1],
      prev = keptPacked.at(-1);
    if (prev && prev[0] === qx && prev[1] === qy) {
      // Preserve the exact final endpoint coordinates when the last vertex collapses into the penultimate one.
      if (i === points.length - 1 && keptPoints.length >= 2) keptPoints[keptPoints.length - 1] = points[i];
      continue;
    }
    keptPoints.push(points[i]);
    keptPacked.push([qx, qy]);
  }
  return keptPoints.length >= 2 ? keptPoints : undefined;
}
export function recordableFabricLines<T extends { points: Point[] }>(lines: T[], origin: Point): T[] {
  const out: T[] = [];
  for (const line of lines) {
    const points = recordableLinePoints(line.points, origin);
    if (points) out.push({ ...line, points });
  }
  return out;
}
/** Packed ring without repeated points, or undefined when rounding to centimetres breaks it. */
export function packedRing(points: Point[], origin: Point): number[] | undefined {
  const packed = packPoints(points, origin),
    kept: number[] = [];
  for (let i = 0; i < packed.length; i += 2) {
    const n = kept.length;
    if (n >= 2 && kept[n - 2] === packed[i] && kept[n - 1] === packed[i + 1]) continue;
    kept.push(packed[i], packed[i + 1]);
  }
  while (kept.length >= 4 && kept[0] === kept.at(-2) && kept[1] === kept.at(-1)) kept.splice(-2, 2);
  if (kept.length < 6 || !isSimplePolygon(unpackPoints(kept, origin), 1e-12)) return;
  return kept;
}

/** A street block's burgage plots as the record keeps them; a plot that rounding breaks is left out. */
export function packedPlots(
  plots: NonNullable<CellPlan["plots"]>,
  origin: Point,
  drains: CellPlan["drains"]
): NonNullable<VectorFabricCell["plots"]> {
  const venelles = drains?.length ? recordableFabricLines(drains, origin) : [];
  const out: NonNullable<VectorFabricCell["plots"]> = {
    offsets: [],
    coords: [],
    fronts: [],
    ...(venelles.length ? { venelles: packLines(venelles, origin) } : {})
  };
  for (const plot of plots) {
    const ring = packedRing(plot.ring, origin);
    if (!ring) continue;
    out.offsets.push(out.coords.length / 2);
    out.coords.push(...ring);
    out.fronts.push(...packPoints(plot.front, origin));
  }
  return out;
}
