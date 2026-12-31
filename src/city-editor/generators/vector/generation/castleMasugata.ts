/** The square court inside a Japanese castle's gate (masugata), and where it fits. */

import type { FortressPlan } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, segmentsIntersect } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { ringDistance } from "./castleRings";

/**
 * An enemy through the outer gate, a light one (koraimon), stood in a walled square under the turret gate (yagura-mon)
 * that let him on, best at a right angle to his way in. In plan coordinates.
 */
export interface CastleGateCourt {
  /**
   * `between`: the ground between the outer gate and the inner curtain's, closed by a wall each side. `bent`: a square
   * of its own whose turret gate stands in a side. `straight`: the same with the turret gate opposite the outer one.
   */
  kind: "between" | "bent" | "straight";
  /** The court on its walls' centre lines. */
  outline: Point[];
  /** Its own walls' centre lines, from the outer curtain round. */
  walls: Point[][];
  gates: CastleCourtGate[];
}

export interface CastleCourtGate {
  kind: "koraimon" | "yagura" | "side";
  at: Point;
  /** Unit direction its front looks in: out of the castle, or into the court. */
  front: Point;
  widthMeters: number;
}

export const COURT_GATE_METERS = { koraimon: 4.5, yagura: 4.5, side: 3 };
/** Half of what each gate takes up along its wall, abutments and all. */
const GATE_REACH = { koraimon: 4.2, yagura: 5.9 };
/** A free-standing court, centre line to centre line. */
const COURT = { depth: 13.4, near: 5.6, far: 11.4, half: 6.6 };
/** A court between two curtains reaches this far either side of its gates, where the curtains run on. */
const BETWEEN = { side: 9, maxDepth: 24, maxOffset: 12 };
/** From a wall's centre line to the ground clear of its foot. */
const WALL_CLEAR_METERS = 2.6;
/** The same for a free-standing court's own walls, whose steep backs stand to the castle. */
const COURT_WALL_CLEAR_METERS = 1.9;
/** The open way before a gate that leads out of the court. */
const APRON = { length: 5, half: 2.6 };
/** A keep's stone base stands this far out from its plan; other buildings need only their eaves. */
const KEEP_BASE_METERS = 2.6;
const EAVES_METERS = 1;
/** Ground kept free of buildings for a court, where the plan is still being laid. */
const RESERVE = { half: 8, depth: 16.5 };
/** What stays free where no court fits: the way in from the gate. */
const PASSAGE = { half: 3.5, depth: 9 };

/** The gate's own frame: `a` along the curtain, `d` into the castle. */
function gateFrame(ring: readonly Point[], gate: Point) {
  let best = Infinity,
    along: Point = [1, 0];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length],
      dx = q[0] - p[0],
      dy = q[1] - p[1],
      length = Math.hypot(dx, dy);
    if (length < 1e-6) return;
    const t = Math.max(0, Math.min(1, ((gate[0] - p[0]) * dx + (gate[1] - p[1]) * dy) / length ** 2)),
      off = Math.hypot(p[0] + dx * t - gate[0], p[1] + dy * t - gate[1]);
    if (off < best) {
      best = off;
      along = [dx / length, dy / length];
    }
  });
  let inward: Point = [-along[1], along[0]];
  if (!pointInPolygon([gate[0] + inward[0], gate[1] + inward[1]], [...ring])) inward = [-inward[0], -inward[1]];
  const at = (a: number, d: number): Point => [
      gate[0] + along[0] * a + inward[0] * d,
      gate[1] + along[1] * a + inward[1] * d
    ],
    local = (p: Point): Point => {
      const dx = p[0] - gate[0],
        dy = p[1] - gate[1];
      return [dx * along[0] + dy * along[1], dx * inward[0] + dy * inward[1]];
    },
    turn = (a: number, d: number): Point => [along[0] * a + inward[0] * d, along[1] * a + inward[1] * d];
  return {
    at,
    local,
    turn,
    rect: (a0: number, a1: number, d0: number, d1: number) => [at(a0, d0), at(a1, d0), at(a1, d1), at(a0, d1)]
  };
}

/** The ground a court would take, for the plan's buildings to stand clear of, and the least a castle's gate needs. */
export function gateCourtReserve(ring: readonly Point[], gate: Point): { court: Point[]; passage: Point[] } {
  const { rect } = gateFrame(ring, gate);
  return {
    court: rect(-RESERVE.half, RESERVE.half, 0, RESERVE.depth),
    passage: rect(-PASSAGE.half, PASSAGE.half, 0, PASSAGE.depth)
  };
}

function overlap(a: readonly Point[], b: readonly Point[]): boolean {
  if (a.some(p => pointInPolygon(p, [...b])) || b.some(p => pointInPolygon(p, [...a]))) return true;
  return a.some((p, i) => b.some((q, k) => segmentsIntersect(p, a[(i + 1) % a.length], q, b[(k + 1) % b.length])));
}

/** A rectangle grown by `by` on every side. */
function grown(polygon: readonly Point[], by: number): Point[] {
  const n = polygon.length,
    c: Point = [polygon.reduce((s, p) => s + p[0], 0) / n, polygon.reduce((s, p) => s + p[1], 0) / n];
  return polygon.map(p => {
    const d = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1;
    return [p[0] + ((p[0] - c[0]) / d) * by * Math.SQRT2, p[1] + ((p[1] - c[1]) / d) * by * Math.SQRT2];
  });
}

/** The span along the wall through `line` = its edge nearest `d`, where the ring runs level with the gate's wall. */
function straightRun(local: readonly Point[], a: number, d: number): [number, number] | undefined {
  for (let i = 0; i < local.length; i++) {
    const p = local[i],
      q = local[(i + 1) % local.length],
      low = Math.min(p[0], q[0]),
      high = Math.max(p[0], q[0]);
    if (Math.abs(p[1] - d) < 0.8 && Math.abs(q[1] - d) < 0.8 && a >= low && a <= high) return [low, high];
  }
  return undefined;
}

export interface GateCourtSite {
  ring: readonly Point[];
  gate: Point;
  inner?: { ring: readonly Point[]; gate: Point };
  buildings: readonly { polygon: readonly Point[]; keep: boolean }[];
  towers: FortressPlan["towers"];
}

/** The court for a castle's gate, or undefined where none fits: the outer gate then keeps its turret. */
export function layGateCourt({ ring, gate, inner, buildings, towers }: GateCourtSite): CastleGateCourt | undefined {
  const frame = gateFrame(ring, gate),
    { at, local, turn, rect } = frame,
    outerRun = straightRun(ring.map(local), 0, 0);
  if (!outerRun) return undefined;
  const taken = buildings.map(b => grown(b.polygon, b.keep ? KEEP_BASE_METERS : EAVES_METERS)),
    /** Open ground: within the outer curtain and clear of its foot, out of the inner ward, and nothing on it. */
    open = (ground: Point[], fromOuter = WALL_CLEAR_METERS) =>
      ground.every(
        p =>
          (local(p)[1] < 1 || (pointInPolygon(p, [...ring]) && ringDistance(p, [...ring]) > fromOuter)) &&
          (!inner || (!pointInPolygon(p, [...inner.ring]) && ringDistance(p, [...inner.ring]) > WALL_CLEAR_METERS))
      ) &&
      (!inner || !overlap(ground, inner.ring)) &&
      !taken.some(b => overlap(ground, b)) &&
      towers.every(t => {
        const reach = (t.radius ?? 3.5) + 1.8,
          [a, d] = local(t.point);
        return !overlap(ground, rect(a - reach, a + reach, d - reach, d + reach));
      }),
    outerGate: CastleCourtGate = {
      kind: "koraimon",
      at: gate,
      front: turn(0, -1),
      widthMeters: COURT_GATE_METERS.koraimon
    };

  // Between the curtains: the inner gate across the ward is the court's turret gate already.
  if (inner) {
    const [a1, depth] = local(inner.gate),
      innerRun = straightRun(inner.ring.map(local), a1, depth);
    if (innerRun && depth > 9 && depth <= BETWEEN.maxDepth && Math.abs(a1) <= BETWEEN.maxOffset) {
      const left = Math.max(Math.min(0, a1) - BETWEEN.side, innerRun[0], outerRun[0]),
        right = Math.min(Math.max(0, a1) + BETWEEN.side, innerRun[1], outerRun[1]),
        fits =
          left <= Math.min(-GATE_REACH.koraimon, a1 - GATE_REACH.yagura) &&
          right >= Math.max(GATE_REACH.koraimon, a1 + GATE_REACH.yagura),
        // Its side gate opens on the ward, to the side where the ward runs on farther.
        room = (sign: 1 | -1) => {
          const from = sign < 0 ? left : right;
          let reach = 0;
          while (reach < 80 && pointInPolygon(at(from + sign * (reach + 1), depth / 2), [...ring])) reach++;
          return reach;
        },
        side = ([1, -1] as const)
          .filter(s => room(s) >= APRON.length + WALL_CLEAR_METERS)
          .sort((p, q) => room(q) - room(p))[0];
      if (fits && side && !taken.some(b => overlap(rect(left, right, 0, depth), b)))
        return {
          kind: "between",
          outline: rect(left, right, 0, depth),
          walls: [
            [at(left, 0), at(left, depth)],
            [at(right, 0), at(right, depth)]
          ],
          gates: [
            outerGate,
            {
              kind: "side",
              at: at(side < 0 ? left : right, depth / 2),
              front: turn(-side, 0),
              widthMeters: COURT_GATE_METERS.side
            }
          ]
        };
    }
  }

  const { depth, near, far, half } = COURT,
    margin = COURT_WALL_CLEAR_METERS,
    walls = (a0: number, a1: number) => [[at(a0, 0), at(a0, depth), at(a1, depth), at(a1, 0)]],
    holds = (a0: number, a1: number) =>
      a0 - 1.5 >= outerRun[0] &&
      a1 + 1.5 <= outerRun[1] &&
      open(rect(a0 - margin, a1 + margin, 0.5, depth + margin), 0);
  for (const sign of [1, -1]) {
    const [a0, a1] = [sign * -near, sign * far].sort((p, q) => p - q),
      wall = sign * far,
      middle = depth - 1.5 - GATE_REACH.yagura + 0.6,
      apron = [wall + sign * margin, wall + sign * (margin + APRON.length)].sort((p, q) => p - q);
    if (holds(a0, a1) && open(rect(apron[0], apron[1], middle - APRON.half, middle + APRON.half), 0.8))
      return {
        kind: "bent",
        outline: rect(a0, a1, 0, depth),
        walls: walls(a0, a1),
        gates: [
          outerGate,
          { kind: "yagura", at: at(wall, middle), front: turn(-sign, 0), widthMeters: COURT_GATE_METERS.yagura }
        ]
      };
  }
  if (holds(-half, half) && open(rect(-APRON.half, APRON.half, depth + margin, depth + margin + APRON.length), 0.8))
    return {
      kind: "straight",
      outline: rect(-half, half, 0, depth),
      walls: walls(-half, half),
      gates: [
        outerGate,
        { kind: "yagura", at: at(0, depth), front: turn(0, -1), widthMeters: COURT_GATE_METERS.yagura }
      ]
    };
  return undefined;
}
