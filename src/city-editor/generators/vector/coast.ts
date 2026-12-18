import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { regionContains } from "./geometry/regions";

/**
 * Standing water on natural relief (docs/plan/ce-meshless-natural-relief.md §4.2, P8i-2): the sea and lakes lie
 * level, and the land comes down to them. Under the water the ground is a bed below its surface; on the land a shore
 * strip stands SHORE_FREEBOARD_METERS over the water, and the relief eases up from it to the natural ground.
 */
/** The sea's surface: a harbour's water level (the quays stand at 0, as on level ground). */
export const SEA_LEVEL_METERS = -1;
/** The shore and the quays over the water. */
export const SHORE_FREEBOARD_METERS = 1;
/** The bed just off the shore, and how it falls further out. */
const BED_DROP_METERS = 1.5;
const BED_FALL = 0.03;
const BED_DEEPEST_METERS = 8;
/** The land eases up from the shore over six times its rise (steepest about 1 in 4), between these lengths (a hypothesis). */
const SHORE_RUN_PER_METER = 6;
const SHORE_RUN_MIN_METERS = 10;
export const SHORE_RUN_MAX_METERS = 450;
const CELL_METERS = 32;

export interface StandingWater {
  level: number;
  polygons: VectorPolygon[];
}

interface Edge {
  a: Point;
  b: Point;
  /** The water body the edge bounds, or -1 for a shore pad. */
  body: number;
}

export interface Coast {
  /** The water's level inside a standing water, else null. */
  waterAt(p: Point): number | null;
  /** The ground at `p` given its natural height: a bed under the water, the shore eased into the land. */
  shape(p: Point, natural: number): number;
}

export interface VectorCoastOptions {
  /** When false (`shoreMode === "heightmap-level"`), preserves natural land elevations without 1:6 easing. */
  easeLand?: boolean;
}

export function vectorCoast(
  bodies: readonly StandingWater[],
  pads: readonly VectorPolygon[] = [],
  options: VectorCoastOptions = {}
): Coast | undefined {
  if (!bodies.length) return undefined;
  const easeLand = options.easeLand !== false;
  const edges: Edge[] = [];
  const addRing = (ring: Point[], body: number) => {
    for (let i = 0; i < ring.length; i++) edges.push({ a: ring[i], b: ring[(i + 1) % ring.length], body });
  };
  bodies.forEach((w, body) => {
    for (const polygon of w.polygons) for (const ring of [polygon.outer, ...polygon.holes]) addRing(ring, body);
  });
  for (const pad of pads) addRing(pad.outer, -1);
  const reach = SHORE_RUN_MAX_METERS + CELL_METERS;
  // Indexed point-in-polygon tests with `pointInPolygon`'s answers: every height on the coast asks them, and a town's
  // harbour pads and shores are many (docs/analytics/ce-meshless-fmg-20261205.md G).
  const bodyTests = bodies.map(w => w.polygons.map(regionContains)),
    padTests = pads.map(g => {
      const contains = regionContains({ outer: g.outer, holes: [] }),
        xs = g.outer.map(q => q[0]),
        ys = g.outer.map(q => q[1]),
        [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      return (p: Point) => p[0] >= minX && p[0] <= maxX && p[1] >= minY && p[1] <= maxY && contains(p);
    });
  // A height asks for the water at a point and then shapes the ground there: the last point's body is kept.
  let lastX = Number.NaN,
    lastY = Number.NaN,
    lastBody = -1;
  const bodyAt = (p: Point) => {
    if (p[0] === lastX && p[1] === lastY) return lastBody;
    lastX = p[0];
    lastY = p[1];
    lastBody = bodyTests.findIndex(tests => tests.some(contains => contains(p)));
    return lastBody;
  };
  /** Per cell: the edges that may be nearest, or none past the reach, and the water body at its centre. */
  const cells = new Map<string, { edges: Edge[]; body: number }>();
  const segment = (p: Point, e: Edge) => {
    const dx = e.b[0] - e.a[0],
      dy = e.b[1] - e.a[1],
      lengthSq = dx * dx + dy * dy,
      t = lengthSq ? Math.max(0, Math.min(1, ((p[0] - e.a[0]) * dx + (p[1] - e.a[1]) * dy) / lengthSq)) : 0;
    return Math.hypot(p[0] - e.a[0] - dx * t, p[1] - e.a[1] - dy * t);
  };
  /** Edges that may be nearest to some point of the cell, none when every edge is beyond the reach. */
  const candidates = (p: Point) => {
    const cx = Math.floor(p[0] / CELL_METERS),
      cy = Math.floor(p[1] / CELL_METERS),
      key = `${cx}:${cy}`;
    let cell = cells.get(key);
    if (!cell) {
      const centre: Point = [(cx + 0.5) * CELL_METERS, (cy + 0.5) * CELL_METERS],
        diagonal = CELL_METERS * Math.SQRT2,
        distances = edges.map(e => segment(centre, e)),
        nearest = Math.min(...distances);
      cell = {
        edges: nearest - diagonal > reach ? [] : edges.filter((_, i) => distances[i] <= nearest + diagonal),
        body: nearest - diagonal > reach ? bodyAt(centre) : -1
      };
      cells.set(key, cell);
    }
    return cell;
  };

  const onPad = (p: Point) => padTests.some(contains => contains(p));
  return {
    waterAt: p => {
      const cell = candidates(p),
        body = cell.edges.length ? bodyAt(p) : cell.body;
      return body < 0 ? null : bodies[body].level;
    },
    shape: (p, natural) => {
      const cell = candidates(p),
        near = cell.edges;
      // Far from every shore: the open water's deepest bed, or the land as it is.
      if (!near.length)
        return cell.body < 0
          ? natural
          : Math.min(natural, bodies[cell.body].level - BED_DROP_METERS - BED_DEEPEST_METERS);
      let distance = Infinity,
        nearestBody = -1;
      let padEdge = Infinity;
      for (const e of near) {
        const d = segment(p, e);
        if (e.body < 0) padEdge = Math.min(padEdge, d);
        if (d < distance) {
          distance = d;
          if (e.body >= 0) nearestBody = e.body;
        }
      }
      // A quay built out into the water stands at the shore's level.
      if (padEdge < 0.05 || onPad(p)) return bodies[Math.max(nearestBody, 0)].level + SHORE_FREEBOARD_METERS;
      const body = bodyAt(p);
      if (body >= 0) {
        const bed = bodies[body].level - BED_DROP_METERS - Math.min(BED_DEEPEST_METERS, BED_FALL * distance);
        return Math.min(natural, bed);
      }
      if (!easeLand) return natural;
      const level = bodies[Math.max(nearestBody, 0)].level,
        shore = level + SHORE_FREEBOARD_METERS;
      // Land lower than the shore is banked up to it.
      if (natural <= shore) return Math.max(natural, shore - distance / 2);
      const run = Math.min(
        SHORE_RUN_MAX_METERS,
        Math.max(SHORE_RUN_MIN_METERS, (natural - shore) * SHORE_RUN_PER_METER)
      );
      if (distance >= run) return natural;
      const t = distance / run;
      return shore + (natural - shore) * t * t * (3 - 2 * t);
    }
  };
}
