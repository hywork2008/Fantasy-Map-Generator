import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** The strips of one bundle sown with one crop, in plan metres. */
export interface CropFurlong {
  id: string;
  /** Direction of the strips, radians from the +x axis. */
  angle: number;
  strips: readonly VectorPolygon[];
  /** Heights of strips that lie level whatever the ground does, as paddies do. */
  levels?: readonly number[];
}

/** Part of a strip between two of its vertices: its sides are straight there. */
export interface Column {
  u0: number;
  u1: number;
  low0: number;
  low1: number;
  high0: number;
  high1: number;
}
type Edge = [ax: number, ay: number, bx: number, by: number];
export interface Strip {
  serial: number;
  furlong: number;
  cos: number;
  sin: number;
  rings: readonly (readonly Point[])[];
  box: [number, number, number, number];
  columns: Column[];
  /** Edges with none of the crop beyond them. */
  open: Edge[];
  /** Where its ground lies, if not on the land's own. */
  level?: number;
}

const inRings = (x: number, y: number, rings: readonly (readonly Point[])[]) => {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i],
        [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  return inside;
};

export const contains = (s: Strip, x: number, y: number) =>
  x >= s.box[0] && y >= s.box[1] && x <= s.box[2] && y <= s.box[3] && inRings(x, y, s.rings);

/** The strip cut square to its direction at each of its vertices; holes and several arms are kept apart. */
function columnsOf(rings: readonly (readonly Point[])[], cos: number, sin: number): Column[] {
  const edges = rings.flatMap(ring => {
    const turned = ring.map(([x, y]): Point => [x * cos + y * sin, -x * sin + y * cos]);
    return turned.map((a, i) => [a, turned[(i + 1) % turned.length]] as const);
  });
  const stations = [...new Set(edges.map(([a]) => a[0]))]
    .sort((a, b) => a - b)
    .filter((u, i, all) => !i || u - all[i - 1] > 1e-6);
  const columns: Column[] = [];
  for (let i = 1; i < stations.length; i++) {
    const u0 = stations[i - 1],
      u1 = stations[i],
      mid = (u0 + u1) / 2;
    const crossing = edges
      .filter(([a, b]) => a[0] > mid !== b[0] > mid)
      .map(([a, b]) => {
        const at = (u: number) => a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]);
        return [at(u0), at(u1)] as const;
      })
      .sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (let k = 1; k < crossing.length; k += 2) {
      const [low0, low1] = crossing[k - 1],
        [high0, high1] = crossing[k];
      if (high0 - low0 + high1 - low1 > 0.02) columns.push({ u0, u1, low0, low1, high0, high1 });
    }
  }
  return columns;
}

/** The strips, read bundle by bundle: a step each. */
export function* readStrips(furlongs: readonly CropFurlong[]): Generator<void, Strip[]> {
  const strips: Strip[] = [];
  for (const [f, furlong] of furlongs.entries()) {
    const cos = Math.cos(furlong.angle),
      sin = Math.sin(furlong.angle),
      bundle = furlong.strips
        .map((strip, i) => ({ ...strip, level: furlong.levels?.[i] }))
        .filter(({ outer }) => outer.length >= 3)
        .map(({ outer, holes, level }, i): Strip => {
          const xs = outer.map(p => p[0]),
            ys = outer.map(p => p[1]),
            rings = [outer, ...holes];
          return {
            serial: strips.length + i,
            furlong: f,
            cos,
            sin,
            rings,
            box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
            columns: columnsOf(rings, cos, sin),
            open: [],
            level
          };
        });
    for (const strip of bundle) {
      const { box } = strip,
        near = bundle.filter(
          s =>
            s !== strip &&
            s.box[0] <= box[2] + 1 &&
            s.box[2] >= box[0] - 1 &&
            s.box[1] <= box[3] + 1 &&
            s.box[3] >= box[1] - 1
        );
      for (const ring of strip.rings)
        ring.forEach(([ax, ay], i) => {
          const [bx, by] = ring[(i + 1) % ring.length],
            length = Math.hypot(bx - ax, by - ay);
          if (length < 1e-6) return;
          const nx = ((by - ay) / length) * 0.05,
            ny = (-(bx - ax) / length) * 0.05;
          const sown = (t: number) => {
            const x = ax + (bx - ax) * t,
              y = ay + (by - ay) * t;
            // One side of the edge is the strip itself; the other has to be a neighbour.
            return near.some(s => contains(s, x + nx, y + ny) || contains(s, x - nx, y - ny));
          };
          if (!(sown(0.1) && sown(0.5) && sown(0.9))) strip.open.push([ax, ay, bx, by]);
        });
    }
    strips.push(...bundle);
    yield;
  }
  return strips;
}

/** Unit direction from an edge into its strip. */
export function edgeNormal(strip: Strip, [ax, ay, bx, by]: Edge): Point {
  const length = Math.hypot(bx - ax, by - ay),
    nx = -(by - ay) / length,
    ny = (bx - ax) / length;
  return contains(strip, (ax + bx) / 2 + nx * 0.02, (ay + by) / 2 + ny * 0.02) ? [nx, ny] : [-nx, -ny];
}

/** Where a point on the open edge moves when the sides stand back; the edges of a corner add up. Local axes. */
export function inward(strip: Strip, x: number, y: number): Point {
  let nx = 0,
    ny = 0;
  for (const edge of strip.open) {
    const [ax, ay, bx, by] = edge,
      t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    if (Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) > 0.05) continue;
    const [ex, ey] = edgeNormal(strip, edge),
      along = nx * ex + ny * ey;
    // Nearly straight on: the same side again. Round a corner: both sides count.
    if (along > 0.9) continue;
    // In a sharp corner the two directions nearly cancel out: go on until the point stands back from both sides.
    const reach = along < 0 ? Math.min(12, 1 / (1 + along)) : 1;
    nx = (nx + ex) * reach;
    ny = (ny + ey) * reach;
  }
  return [nx, -ny];
}

export function openDistance(strip: Strip, x: number, y: number): number {
  let best = Infinity;
  for (const [ax, ay, bx, by] of strip.open) {
    const dx = bx - ax,
      dy = by - ay,
      t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, (ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2);
  }
  return Math.sqrt(best);
}
