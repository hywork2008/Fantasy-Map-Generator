import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/** How far a country road swings to either side of its straight course, and over what length. Hypotheses. */
const SWING_METERS: readonly [number, number] = [9, 20];
const WAVE_METERS: readonly [number, number] = [190, 320];
const STEP_METERS = 24;
/** It keeps straight this near its ends: into the village's middle, and off the map. */
const STRAIGHT_METERS = 30;
const EASE_METERS = 70;
const WATER_METERS = 30;

/**
 * The approaches of a village that grew along them, winding as country roads do where nobody had surveyed a grid. A road
 * that would come near the water keeps its straight course. Mutates the document and the site's record of its roads.
 */
export function windRoads(doc: VectorCityDocument, seed: string): void {
  const rivers = Object.values(doc.paths)
    .filter(p => p.role === "river")
    .map(p => ({ line: samplePath(p).map(s => s.point), half: Math.max(p.width.leftMeters, p.width.rightMeters) }));
  for (const road of Object.values(doc.paths)) {
    if (!road.id.startsWith("input-road:")) continue;
    const line = samplePath(road).map(s => s.point),
      [a, b] = [line[0], line.at(-1)!],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]),
      count = Math.round(length / STEP_METERS);
    if (count < 6) continue;
    const rng = makeRng(`${seed}:winding:${road.id}`),
      u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
      swing = rng.range(...SWING_METERS) * (rng() < 0.5 ? -1 : 1),
      wave = rng.range(...WAVE_METERS),
      phase = rng.range(0, 2 * Math.PI),
      aside = (s: number) => {
        const near = Math.max(0, Math.min(s, length - s) - STRAIGHT_METERS),
          ease = Math.min(1, near / EASE_METERS),
          t = (s / wave) * 2 * Math.PI;
        return swing * ease * (Math.sin(t + phase) + 0.45 * Math.sin(t * 1.9 + phase * 2));
      },
      points = Array.from({ length: count + 1 }, (_, k): Point => {
        const s = (length * k) / count,
          d = k && k < count ? aside(s) : 0;
        return [a[0] + u[0] * s - u[1] * d, a[1] + u[1] * s + u[0] * d];
      });
    if (rivers.some(r => points.slice(1, -1).some(p => nearestOnPolyline(p, r.line).dist < r.half + WATER_METERS)))
      continue;
    road.source = curveSource(points, "polyline", false);
  }
  // The approaches meet nowhere yet: their graph is their own ends.
  doc.connections.nodes = {};
  doc.connections.edges = {};
  rebuildRoadGraph(doc);
  doc.site!.fixedPaths = doc.site!.fixedPaths.map(p => structuredClone(doc.paths[p.id] ?? p));
}
