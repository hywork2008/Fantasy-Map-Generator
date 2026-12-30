import type { KitPoint, KitWall } from "@/buildings/fortresses/castleKit";
import type { CastleCurtain } from "./castlePlacement";

/** A castle wall's line by length, with its mitred outward side: what every kind of its walls is swept along. */

const MAX_MITRE = 1.6;

const direction = (a: KitPoint, b: KitPoint): KitPoint => {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
};

/** The direction a wall of another height goes on in from `end`, away from it: the corner is mitred between the two. */
function neighbour(end: KitPoint, own: KitWall, walls: readonly KitWall[]): KitPoint | undefined {
  for (const wall of walls) {
    if (wall === own || wall.closed || wall.line.length < 2) continue;
    const { line } = wall,
      n = line.length;
    if (Math.hypot(line[0][0] - end[0], line[0][1] - end[1]) < 0.2) return direction(line[0], line[1]);
    if (Math.hypot(line[n - 1][0] - end[0], line[n - 1][1] - end[1]) < 0.2) return direction(line[n - 1], line[n - 2]);
  }
  return undefined;
}

/** The wall's line by length, with its mitred outward offsets. */
export type WallPath = NonNullable<ReturnType<typeof wallPath>>;
export function wallPath({ wall, inside, facesIn }: CastleCurtain, walls: readonly KitWall[]) {
  const points = wall.line.filter((p, i, all) => !i || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 1e-3);
  if (wall.closed) points.push(points[0]);
  if (points.length < 2) return undefined;
  const cum = [0];
  for (let i = 1; i < points.length; i++)
    cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const n = points.length,
    dirs = points.slice(1).map((p, i) => direction(points[i], p));
  let vote = 0;
  dirs.forEach(([ux, uz], i) => {
    const mx = (points[i][0] + points[i + 1][0]) / 2 - inside[0],
      mz = (points[i][1] + points[i + 1][1]) / 2 - inside[1];
    vote += Math.sign(-uz * mx + ux * mz) * (cum[i + 1] - cum[i]);
  });
  const side = vote < 0 !== !!facesIn ? -1 : 1,
    before = wall.closed ? dirs[n - 2] : neighbour(points[0], wall, walls)?.map(v => -v),
    after = wall.closed ? dirs[0] : neighbour(points[n - 1], wall, walls),
    offsets = points.map((_, i): KitPoint => {
      const a = i ? dirs[i - 1] : (before ?? dirs[0]),
        b = i < n - 1 ? dirs[i] : (after ?? dirs[n - 2]),
        x = -(a[1] + b[1]),
        z = a[0] + b[0],
        length = Math.hypot(x, z);
      if (length < 0.2) return [-b[1] * side, b[0] * side];
      const mitre = Math.min(MAX_MITRE, 2 / length) / length;
      return [x * mitre * side, z * mitre * side];
    });
  const segment = (s: number) => {
    let i = 0;
    while (i < n - 2 && cum[i + 1] < s) i++;
    return i;
  };
  return {
    cum,
    total: cum[n - 1],
    segment,
    at(s: number) {
      const i = segment(s),
        t = (s - cum[i]) / (cum[i + 1] - cum[i]),
        mix = (a: number, b: number) => a + (b - a) * t;
      return {
        x: mix(points[i][0], points[i + 1][0]),
        z: mix(points[i][1], points[i + 1][1]),
        nx: mix(offsets[i][0], offsets[i + 1][0]),
        nz: mix(offsets[i][1], offsets[i + 1][1])
      };
    },
    /** The square-on outward direction at `s`. */
    outward(s: number): KitPoint {
      const [ux, uz] = dirs[segment(s)];
      return [-uz * side, ux * side];
    },
    /** Line length nearest `p`, and how far off the line it lies. */
    nearest(p: KitPoint) {
      let best = { s: 0, off: Infinity };
      for (let i = 0; i < n - 1; i++) {
        const [ux, uz] = dirs[i],
          dx = p[0] - points[i][0],
          dz = p[1] - points[i][1],
          s = Math.max(0, Math.min(cum[i + 1] - cum[i], dx * ux + dz * uz)),
          off = Math.hypot(dx - ux * s, dz - uz * s);
        if (off < best.off) best = { s: cum[i] + s, off };
      }
      return best;
    }
  };
}

export type Span = [number, number];

/** What is left of `spans` without `gaps`. */
export function without(spans: readonly Span[], gaps: readonly Span[]): Span[] {
  let left = [...spans];
  for (const [g0, g1] of gaps)
    left = left.flatMap(([a, b]): Span[] =>
      g1 <= a || g0 >= b
        ? [[a, b]]
        : (
            [
              [a, g0],
              [g1, b]
            ] as Span[]
          ).filter(([p, q]) => q - p > 0.05)
    );
  return left;
}
