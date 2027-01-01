import type { Point } from "@/city-editor/types/primitives";
import type { CropFurlong } from "./cropStrips";

/**
 * Paddies as level basins between low banks (docs/plan/ce-japanese-seasonal-fields.md), from their outlines in the city's
 * data alone. Plain numbers in plan metres, the same for the same outlines.
 */

/** Half of a bank's flat top, and how far its foot lies inside the paddy's outline. */
const CREST = 0.2,
  FOOT = 0.5;
/** A bank's outer face runs out this far, under the neighbour's where there is one. */
const SKIRT = 0.3;
/** Heights over the paddy's bed. */
export const BANK_METERS = 0.24;
export const PADDY_WATER_METERS = 0.07;
/** The water this near to a bank shows its mud and its mirror image. */
export const SHALLOWS_METERS = 1.8;
/** Sides shorter than this are taken into their neighbours before the banks are laid. */
const SHORT_SIDE = 0.8;
/** A paddy whose banks leave less than this share of it open is drawn as bank alone. */
const LEAST_OPEN = 0.35;

export interface PaddyPlot {
  /** The outline moved in to the bank's foot: where the rice stands. */
  inner: Point[];
  /** The same, `SHALLOWS_METERS` further in, where there is room: the water between mirrors the bank. */
  open?: Point[];
  /** The bank's lines from outside inwards, vertex by vertex, and their heights. */
  lines: { ring: Point[]; heights: number[] }[];
  /** Height of its bed. */
  level: number;
}
export interface PaddyBundle {
  id: string;
  angle: number;
  plots: PaddyPlot[];
}

const areaOf = (ring: readonly Point[]) =>
  ring.reduce((sum, [x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    return sum + x * v - u * y;
  }, 0) / 2;

/** The ring counter-clockwise, without its short sides and the vertices on a straight line. */
function simplified(ring: readonly Point[]): Point[] {
  const out = areaOf(ring) < 0 ? [...ring].reverse() : [...ring];
  for (let i = 0; i < out.length && out.length > 3; ) {
    const a = out[(i + out.length - 1) % out.length],
      b = out[i],
      c = out[(i + 1) % out.length],
      cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]),
      straight = Math.abs(cross) < 0.03 * Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (straight || Math.hypot(c[0] - b[0], c[1] - b[1]) < SHORT_SIDE) out.splice(i, 1);
    else i++;
  }
  return out;
}

/** The counter-clockwise ring moved in by `by` metres (out, when negative), vertex for vertex. */
function moved(ring: readonly Point[], by: number): Point[] {
  return ring.map((b, i) => {
    const a = ring[(i + ring.length - 1) % ring.length],
      c = ring[(i + 1) % ring.length],
      normal = (p: Point, q: Point): Point => {
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
        return [-(q[1] - p[1]) / length, (q[0] - p[0]) / length];
      },
      n = normal(a, b),
      m = normal(b, c),
      // In a sharp corner the point would run far off.
      reach = by / Math.max(0.25, 1 + n[0] * m[0] + n[1] * m[1]);
    return [b[0] + (n[0] + m[0]) * reach, b[1] + (n[1] + m[1]) * reach];
  });
}

/** Whether every side of the moved ring still runs the way it did. */
const keepsShape = (ring: readonly Point[], inner: readonly Point[]) =>
  ring.every((a, i) => {
    const k = (i + 1) % ring.length,
      b = ring[k];
    return (b[0] - a[0]) * (inner[k][0] - inner[i][0]) + (b[1] - a[1]) * (inner[k][1] - inner[i][1]) > 0;
  });

/** On a slope a paddy lies as high as its highest corner: its lower banks are the faces of a terrace. */
export function planPaddies(furlongs: readonly CropFurlong[], landAt: (point: Point) => number): PaddyBundle[] {
  return furlongs.map(({ id, angle, strips }) => ({
    id,
    angle,
    plots: strips.flatMap(({ outer, holes }): PaddyPlot[] => {
      const ring = simplified(outer);
      if (holes.length || ring.length < 3) return [];
      const inner = moved(ring, FOOT);
      if (!keepsShape(ring, inner) || areaOf(inner) < LEAST_OPEN * areaOf(ring)) return [];
      const middle: Point = [0, 1].map(k => inner.reduce((sum, p) => sum + p[k], 0) / inner.length) as Point,
        level = Math.max(...[...ring, middle].map(landAt)),
        open = moved(inner, SHALLOWS_METERS),
        outside = moved(ring, -SKIRT),
        flat = (height: number) => ring.map(() => level + height);
      return [
        {
          inner,
          ...(keepsShape(inner, open) && areaOf(open) > 0 ? { open } : {}),
          level,
          lines: [
            { ring: outside, heights: outside.map(p => Math.min(landAt(p), level) - 0.05) },
            { ring, heights: flat(BANK_METERS) },
            { ring: moved(ring, CREST), heights: flat(BANK_METERS) },
            { ring: inner, heights: flat(-0.02) }
          ]
        }
      ];
    })
  }));
}

/** The rice of a bundle's paddies. */
export const paddyCrop = ({ id, angle, plots }: PaddyBundle): CropFurlong => ({
  id,
  angle,
  strips: plots.map(({ inner }) => ({ outer: inner, holes: [] })),
  levels: plots.map(({ level }) => level)
});

const RACK_METERS = 5;
/** Racks keep this far from the banks, and are no longer than this. */
const RACK_CLEARANCE = 0.9,
  MOST_LENGTHS = 4;

export interface RackPlace {
  center: Point;
  angle: number;
  level: number;
}

/** Racks for the sheaves of each paddy, in a line along it: as long as its breadth of straw asks and its bed allows. */
export function paddyRacks({ angle, plots }: PaddyBundle): RackPlace[] {
  const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
  return plots.flatMap(({ inner, level }) => {
    const us = inner.map(([x, y]) => x * ux + y * uy),
      vs = inner.map(([x, y]) => -x * uy + y * ux),
      v = (Math.min(...vs) + Math.max(...vs)) / 2;
    // Where the line along the middle crosses the bed.
    const crossings = inner
      .flatMap((_, i) => {
        const k = (i + 1) % inner.length;
        return vs[i] > v !== vs[k] > v ? [us[i] + ((us[k] - us[i]) * (v - vs[i])) / (vs[k] - vs[i])] : [];
      })
      .sort((a, b) => a - b);
    if (crossings.length < 2 || Math.max(...vs) - Math.min(...vs) < 2 * RACK_CLEARANCE) return [];
    const from = crossings[0] + RACK_CLEARANCE,
      room = crossings[1] - RACK_CLEARANCE - from,
      count = Math.min(MOST_LENGTHS, Math.floor(room / RACK_METERS), Math.ceil(areaOf(inner) / 130)),
      start = from + (room - count * RACK_METERS) / 2;
    return Array.from({ length: Math.max(0, count) }, (_, i) => {
      const u = start + (i + 0.5) * RACK_METERS;
      return { center: [u * ux - v * uy, u * uy + v * ux] as Point, angle, level };
    });
  });
}
