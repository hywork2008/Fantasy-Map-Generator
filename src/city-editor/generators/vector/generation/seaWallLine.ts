import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionArea, regionBoolean, regionContains } from "@/city-editor/generators/vector/geometry/regions";
import { densify, distanceToSegment, ringDistance } from "@/city-editor/generators/vector/geometry/rings";
import { simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { VECTOR_WALL_WIDTH_METERS } from "./wallShape";

export interface SeaWallLine {
  /** The standing water's outlines; empty inland. */
  seaRings: VectorPolygon[];
  /** The outline drawn in to stay clear of the sea. */
  clearOfSea: (ring: Point[]) => Point[];
  /** The pulled ring opened where it runs along the sea, or undefined where it does not. */
  opened: (ring: Point[]) => Point[] | undefined;
}
/** How a town wall's outline meets the sea. `reach` is the outline's own half size, `seaClearance` how far it keeps off. */
export function seaWallLine(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  center: Point,
  reach: number,
  seaClearance: number
): SeaWallLine {
  // Standing water (sea, lake) the wall must keep off: as the mesh editor's `placeRing`, the outline is pulled in
  // ray by ray to stay clear of it, and straight sides survive where the water does not reach them (P5a).
  const seaRings = doc.site!.water.filter(w => !w.riverPathId).flatMap(w => w.polygons);
  // The sea's edges near the town, for the distance tests every outline makes (a coast ring can run for tens of
  // kilometres): a point inside `seaReach` of the centre is nearer an edge kept than `SEA_NEAR_MARGIN` to any other.
  const seaReach = reach * 2,
    SEA_NEAR_MARGIN = seaClearance + 2,
    nearSea = seaRings
      .flatMap(w => [w.outer, ...w.holes])
      .flatMap(r => r.map((a, i): [Point, Point] => [a, r[(i + 1) % r.length]]))
      .filter(([a, b]) =>
        [0, 1].every(
          k =>
            Math.max(a[k], b[k]) >= center[k] - seaReach - SEA_NEAR_MARGIN &&
            Math.min(a[k], b[k]) <= center[k] + seaReach + SEA_NEAR_MARGIN
        )
      ),
    // The same crossing test as `containsRegion`, visiting only the edges at the point's height.
    inSea = seaRings.map(regionContains),
    /** Whether `p` lies within `gap` (at most `SEA_NEAR_MARGIN`) of the sea's edge. */
    nearSeaEdge = (p: Point, gap: number) =>
      Math.abs(p[0] - center[0]) <= seaReach && Math.abs(p[1] - center[1]) <= seaReach
        ? nearSea.some(([a, b]) => distanceToSegment(p, a, b) < gap)
        : seaRings.some(w => [w.outer, ...w.holes].some(r => ringDistance(p, r) < gap));
  const clearOfSea = (ring: Point[]): Point[] => {
    if (!seaRings.length) return ring;
    const wet = (p: Point) => inSea.some(contains => contains(p)) || nearSeaEdge(p, seaClearance);
    const dense = densify([...ring, ring[0]], 4);
    if (!dense.some(wet)) return ring;
    const pulled = dense.map(p => {
      if (!wet(p)) return p;
      let lo = 0,
        hi = 1;
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2,
          q: Point = [center[0] + (p[0] - center[0]) * mid, center[1] + (p[1] - center[1]) * mid];
        if (wet(q)) hi = mid;
        else lo = mid;
      }
      return [center[0] + (p[0] - center[0]) * lo, center[1] + (p[1] - center[1]) * lo] as Point;
    });
    // Eased by the wall's own thickness, so the pulled line has no kinks narrower than the wall.
    const simple = simplifyFreehand([...pulled, pulled[0]], 4.5).slice(0, -1);
    return simple.filter((p, i) => i === 0 || distance(p, simple[i - 1]) > 0.05);
  };
  /** The pulled ring opened where it runs along the sea, its ends carried out to the shore. */
  const opened = (ring: Point[]): Point[] | undefined => {
    const dense = densify([...ring, ring[0]], 4).slice(0, -1),
      n = dense.length,
      seaside = dense.map(p => nearSeaEdge(p, seaClearance + 1.5));
    if (!seaside.some(Boolean) || seaside.every(Boolean)) return undefined;
    // The longest run of the line along the sea, walked from a dry point so no run is split across the seam.
    const startAt = seaside.findIndex(w => !w);
    let best: [number, number] = [0, 0];
    for (let k = 0, run = -1; k <= n; k++) {
      const i = (startAt + k) % n;
      if (k < n && seaside[i]) {
        if (run < 0) run = k;
      } else if (run >= 0) {
        if (k - run > best[1] - best[0]) best = [run, k];
        run = -1;
      }
    }
    let [from, to] = best;
    if (settings.wallCoast === "opening") {
      // One harbour gap of up to 120 m, centred on the sea-side point nearest the town centre.
      const mid = Array.from({ length: to - from }, (_, k) => from + k).sort(
          (a, b) => distance(dense[(startAt + a) % n], center) - distance(dense[(startAt + b) % n], center)
        )[0],
        half = 15;
      from = Math.max(from, mid - half);
      to = Math.min(to, mid + half);
    }
    if (to - from < 3) return undefined;
    // The kept line is eased by the wall's thickness again: the 4 m samples are finer than the wall is wide.
    const kept = simplifyFreehand(
      Array.from({ length: n - (to - from) + 2 }, (_, k) => dense[(startAt + to - 1 + k) % n]),
      4.5
    );
    // Each end is carried straight to the nearest shore, stopping its half width and a little short of the water.
    const halfWall = settings.wallMaterial ? VECTOR_WALL_WIDTH_METERS[settings.wallMaterial] / 2 : 1;
    const reachShore = (end: Point): Point => {
      let best: Point = end,
        bestD = Infinity;
      for (const r of seaRings.flatMap(w => [w.outer, ...w.holes]))
        for (let k = 0; k < r.length; k++) {
          const a = r[k],
            b = r[(k + 1) % r.length],
            dx = b[0] - a[0],
            dy = b[1] - a[1],
            t = Math.max(0, Math.min(1, ((end[0] - a[0]) * dx + (end[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))),
            q: Point = [a[0] + dx * t, a[1] + dy * t],
            d = distance(end, q);
          if (d < bestD) {
            bestD = d;
            best = q;
          }
        }
      const stop = halfWall + 0.5;
      if (bestD <= stop) return end;
      return [
        end[0] + ((best[0] - end[0]) * (bestD - stop)) / bestD,
        end[1] + ((best[1] - end[1]) * (bestD - stop)) / bestD
      ];
    };
    // An end that would turn back on the line (a fold no wall's width can take) is carried from an earlier point.
    const turn = (a: Point, b: Point, c: Point) => {
      const u: Point = [b[0] - a[0], b[1] - a[1]],
        v: Point = [c[0] - b[0], c[1] - b[1]];
      return Math.acos(
        Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1)))
      );
    };
    // A stub shorter than the wall is wide cannot take its width: the end then runs to the shore itself.
    // A run to the shore must not cross the water on its way.
    const dry = (a: Point, b: Point) => {
      const d = distance(a, b) || 1,
        n: Point = [(-(b[1] - a[1]) / d) * halfWall, ((b[0] - a[0]) / d) * halfWall],
        strip = {
          outer: [
            [a[0] + n[0], a[1] + n[1]],
            [b[0] + n[0], b[1] + n[1]],
            [b[0] - n[0], b[1] - n[1]],
            [a[0] - n[0], a[1] - n[1]]
          ] as Point[],
          holes: []
        };
      return regionBoolean([strip], seaRings, "intersection").reduce((sum, r) => sum + regionArea(r), 0) < 0.2;
    };
    const carry = (line: Point[]) => {
      for (let tries = 0; tries < 8 && line.length > 3; tries++) {
        const shore = reachShore(line[0]),
          stub = distance(shore, line[0]);
        if (stub < 0.5) return;
        if (stub >= 4 * halfWall && turn(shore, line[0], line[1]) < (2 * Math.PI) / 3 && dry(shore, line[0])) {
          line.unshift(shore);
          return;
        }
        if (stub < 4 * halfWall && turn(shore, line[1], line[2]) < (2 * Math.PI) / 3 && dry(shore, line[1])) {
          line[0] = shore;
          return;
        }
        line.shift();
      }
      line.unshift(reachShore(line[0]));
    };
    carry(kept);
    kept.reverse();
    carry(kept);
    kept.reverse();
    return kept.filter((p, i) => i === 0 || distance(p, kept[i - 1]) > 0.05);
  };
  return { seaRings, clearOfSea, opened };
}
