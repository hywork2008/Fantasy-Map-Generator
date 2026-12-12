import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { type ReliefPrism, STONE_COLOR } from "./reliefYards";

/**
 * Steps at a square's edge (docs/plan/ce-meshless-natural-relief.md §5.3). Where the square's plane stands above or
 * below a street beside it, behind a retaining wall or a cut, people pass between the two by steps; carts enter by
 * the streets that run into the square, which meet its plane.
 *
 * - A square above the street: a flight is let into the square's edge square to the wall, from the street at its
 *   mouth up to the square's plane at its head (a notch with walls either side), so the street stays clear.
 * - A square below the street: a flight runs along the cut on the square, from its plane up to the street's edge.
 */
const STEP_RISER = 0.16;
const STEP_TREAD = 0.3;
/** A notch's flight, across. */
const NOTCH_WIDTH_METERS = 2.4;
/** A flight along a cut, out from it. */
const FLIGHT_DEPTH_METERS = 1.4;
/** Top landing length where an along-cut flight meets the street above, giving room to turn onto the street. */
const TOP_LANDING_METERS = FLIGHT_DEPTH_METERS;
/** Break long along-cut flights with an intermediate landing after this many risers. */
const MAX_RUN_STEPS = 12;
const MID_LANDING_METERS = 1.2;
/** Below this difference the edge meets the street without a wall (as the faces, §5.2.7). */
export const SQUARE_STEP_MIN_METERS = 0.5;
/** One flight for each this much of a wall run along a street. */
const FLIGHT_EVERY_METERS = 50;
/** A flight keeps this far from the ends of its run (a corner, a junction). */
const RUN_MARGIN_METERS = 1;
const SAMPLE_METERS = 1;
const TREAD_COLOR = "#d4cbb8";

export interface SquareEdgeSquare {
  ring: Point[];
  level: (p: Point) => number;
}

/** A flight let into a square's edge. */
export interface SquareNotch {
  square: number;
  ring: Point[];
  /** The mouth on the square's edge, as distances along it. */
  edge: { a: Point; b: Point; from: number; to: number };
  /** The flight's level (its step's top) at a point within the notch. */
  level(p: Point): number;
  /** The notch's sides from mouth to head, each as [mouth, head]. */
  sides: [Point, Point][];
  inside(p: Point): boolean;
}

export interface SquareSteps {
  notches: SquareNotch[];
  prisms: ReliefPrism[];
}

export function planSquareSteps(
  squares: readonly SquareEdgeSquare[],
  /** A street's (not a square's) surface at a point, null off every street. */
  streetAt: (p: Point) => number | null,
  /** Ground taken by something else (a building, a stall): no flight stands on it. */
  blocked: (p: Point) => boolean
): SquareSteps {
  const notches: SquareNotch[] = [],
    prisms: ReliefPrism[] = [];
  squares.forEach((square, s) => {
    const ring = square.ring,
      turn =
        Math.sign(
          ring.reduce((n, a, i) => n + a[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * a[1], 0)
        ) || 1;
    for (let e = 0; e < ring.length; e++) {
      const a = ring[e],
        b = ring[(e + 1) % ring.length],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 4) continue;
      const t: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
        // Outward: right of the edge on a counter-clockwise ring.
        out: Point = [t[1] * turn, -t[0] * turn],
        at = (d: number, off = 0): Point => [a[0] + t[0] * d + out[0] * off, a[1] + t[1] * d + out[1] * off],
        n = Math.floor(length / SAMPLE_METERS);
      // Each sample's height of the square over the street beside it; NaN where no wall stands to a street.
      const rise = Array.from({ length: n + 1 }, (_, k) => {
        const d = (k * length) / n,
          beside = streetAt(at(d, 0.3));
        if (beside === null) return Number.NaN;
        const diff = square.level(at(d)) - beside;
        return Math.abs(diff) < SQUARE_STEP_MIN_METERS ? Number.NaN : diff;
      });
      const free = (points: Point[]) => points.every(p => pointInPolygon(p, ring) && !blocked(p));

      /** A notch centred at `mid` on the edge, climbing from the street into the square. */
      const notchAt = (mid: number, id: string): boolean => {
        const half = NOTCH_WIDTH_METERS / 2,
          low = Math.min(streetAt(at(mid - half, 0.3)) ?? Infinity, streetAt(at(mid + half, 0.3)) ?? Infinity);
        if (!Number.isFinite(low)) return false;
        // The head's level depends on how deep the notch reaches into the tilted square: settled in a few rounds.
        let depth = STEP_TREAD;
        for (let round = 0; round < 3; round++)
          depth = Math.max(1, Math.ceil((square.level(at(mid, -depth)) - low) / STEP_RISER)) * STEP_TREAD;
        const high = square.level(at(mid, -depth)),
          steps = Math.round(depth / STEP_TREAD),
          riser = (high - low) / steps;
        if (high - low < SQUARE_STEP_MIN_METERS) return false;
        const corner = (d: number, off: number) => at(mid + d, -off),
          probe: Point[] = [];
        for (let off = 0.2; off <= depth + 0.6 + 1e-9; off += 0.5)
          for (const d of [-half - 0.4, 0, half + 0.4]) probe.push(corner(d, off));
        if (!free(probe)) return false;
        const notchRing = [corner(-half, 0), corner(half, 0), corner(half, depth), corner(-half, depth)],
          stepOf = (p: Point) => {
            const into = -((p[0] - a[0]) * out[0] + (p[1] - a[1]) * out[1]);
            return Math.max(0, Math.min(steps - 1, Math.floor(into / STEP_TREAD)));
          };
        notches.push({
          square: s,
          ring: notchRing,
          edge: { a: corner(-half, 0), b: corner(half, 0), from: mid - half, to: mid + half },
          level: p => low + (stepOf(p) + 1) * riser,
          sides: [
            [corner(-half, 0), corner(-half, depth)],
            [corner(half, 0), corner(half, depth)]
          ],
          inside: p => {
            const along = (p[0] - a[0]) * t[0] + (p[1] - a[1]) * t[1] - mid,
              into = -((p[0] - a[0]) * out[0] + (p[1] - a[1]) * out[1]);
            return Math.abs(along) < half - 0.02 && into > 0.02 && into < depth - 0.02;
          }
        });
        for (let i = 0; i < steps; i++) {
          const stepRing = [
            corner(-half, i * STEP_TREAD),
            corner(half, i * STEP_TREAD),
            corner(half, (i + 1) * STEP_TREAD),
            corner(-half, (i + 1) * STEP_TREAD)
          ];
          prisms.push({
            id: `${id}:${i}`,
            ring: stepRing,
            bottom: stepRing.map(() => low - 0.3),
            top: stepRing.map(() => low + (i + 1) * riser),
            sideColor: STONE_COLOR,
            capColor: TREAD_COLOR
          });
        }
        return true;
      };

      /** A flight on the square along a cut, from `mid` toward `dir`, up to a top landing at the street's edge. */
      const alongAt = (mid: number, dir: 1 | -1, from: number, to: number, id: string): boolean => {
        const computeLayout = (steps: number, withMidLanding: boolean) => {
          const midIndex = withMidLanding && steps > MAX_RUN_STEPS ? Math.floor(steps / 2) - 1 : -1;
          const lengths = Array.from({ length: steps }, (_, i) =>
            i === steps - 1 ? TOP_LANDING_METERS : i === midIndex ? MID_LANDING_METERS : STEP_TREAD
          );
          const total = lengths.reduce((sum, l) => sum + l, 0);
          return { midIndex, lengths, total };
        };
        let steps = 1;
        let withMidLanding = true;
        let total = TOP_LANDING_METERS;
        for (let round = 0; round < 3; round++) {
          const landingMid = mid + dir * (total - TOP_LANDING_METERS / 2),
            high = streetAt(at(landingMid, 0.3));
          if (high === null) return false;
          steps = Math.max(1, Math.ceil((high - square.level(at(mid, -FLIGHT_DEPTH_METERS / 2))) / STEP_RISER));
          const layout = computeLayout(steps, withMidLanding);
          total = layout.total;
        }
        let layout = computeLayout(steps, withMidLanding);
        // If an intermediate landing pushes the flight past the run bounds, keep the top landing and drop the mid one.
        if (Math.min(mid, mid + dir * layout.total) < from || Math.max(mid, mid + dir * layout.total) > to) {
          withMidLanding = false;
          layout = computeLayout(steps, false);
        }
        const end = mid + dir * layout.total,
          landingMid = end - dir * (TOP_LANDING_METERS / 2),
          high = streetAt(at(landingMid, 0.3)),
          lowAt = (d: number) => Math.min(square.level(at(d)), square.level(at(d, -FLIGHT_DEPTH_METERS))),
          low = lowAt(mid);
        if (
          high === null ||
          Math.min(mid, end) < from ||
          Math.max(mid, end) > to ||
          high - low < SQUARE_STEP_MIN_METERS
        )
          return false;
        const probe: Point[] = [];
        for (let d = 0; d <= layout.total + 1e-9; d += 0.5)
          for (const off of [0.2, FLIGHT_DEPTH_METERS / 2, FLIGHT_DEPTH_METERS + 0.3])
            probe.push(at(mid + dir * d, -off));
        if (!free(probe)) return false;
        const riser = (high - low) / steps;
        let offset = 0;
        for (let i = 0; i < steps; i++) {
          const runLength = layout.lengths[i],
            d0 = mid + dir * offset,
            d1 = mid + dir * (offset + runLength),
            stepRing = [at(d0), at(d1), at(d1, -FLIGHT_DEPTH_METERS), at(d0, -FLIGHT_DEPTH_METERS)],
            floor = Math.min(lowAt(d0), lowAt(d1)),
            suffix = i === steps - 1 ? "top-landing" : i === layout.midIndex ? "mid-landing" : String(i);
          prisms.push({
            id: `${id}:${suffix}`,
            ring: stepRing,
            bottom: stepRing.map(() => floor - 0.3),
            top: stepRing.map(() => low + (i + 1) * riser),
            sideColor: STONE_COLOR,
            capColor: TREAD_COLOR
          });
          offset += runLength;
        }
        return true;
      };

      // Runs of wall along a street, the square on the same side of it throughout.
      for (let k = 0; k <= n; ) {
        if (Number.isNaN(rise[k])) {
          k++;
          continue;
        }
        const above = rise[k] > 0;
        let j = k;
        while (j + 1 <= n && !Number.isNaN(rise[j + 1]) && rise[j + 1] > 0 === above) j++;
        const from = (k * length) / n + RUN_MARGIN_METERS,
          to = (j * length) / n - RUN_MARGIN_METERS,
          flights = Math.max(1, Math.floor((to - from) / FLIGHT_EVERY_METERS));
        for (let f = 0; f < flights; f++) {
          const mid = from + ((to - from) * (f + 0.5)) / flights,
            id = `square-steps:${s}:${e}:${Math.round(mid)}`;
          if (above) {
            if (to - from < NOTCH_WIDTH_METERS) continue;
            // The middle of the run first, then a little either way past whatever stands there.
            for (const shift of [0, 3, -3, 6, -6, 9, -9])
              if (
                mid + shift - NOTCH_WIDTH_METERS / 2 >= from &&
                mid + shift + NOTCH_WIDTH_METERS / 2 <= to &&
                notchAt(mid + shift, id)
              )
                break;
          } else if (!alongAt(mid, 1, from, to, id)) alongAt(mid, -1, from, to, id);
        }
        k = j + 1;
      }
    }
  });
  return { notches, prisms };
}
