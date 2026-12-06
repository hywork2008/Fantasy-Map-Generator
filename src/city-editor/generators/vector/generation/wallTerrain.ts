import { simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorGroundNow } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * The town wall's line on natural relief (docs/plan/ce-meshless-natural-relief.md §6.5): the outline is moved in or
 * out along rays from the centre so that it does not climb ground steeper than 1 in 3 at a slant (it keeps to the
 * contour there, and climbs, where it must, short and straight up the slope), stays off cliff faces, and keeps to the
 * top edge of a steep fall within its reach. An outline that nowhere crosses steep ground is left as it was.
 */
export const WALL_STEEP_GROUND = 0.35;
/** The wall walk's steps take this grade (`renderers/vector/wallRelief.ts`); a line climbing more is a climb. */
const WALL_CLIMB_GRADE = 0.12;
/** Ground this steep is a cliff face: no wall stands on it. */
const CLIFF_FACE = 0.6;
/** A fall at least this steep within EDGE_REACH_METERS outside the line makes its top edge the wall's line. */
const EDGE_FALL = 0.5;
const EDGE_REACH_METERS = 20;
/** Rays every RAY_METERS of the outline, each with places every STEP_METERS from SHRINK in to GROW out. */
const RAY_METERS = 8;
const STEP_METERS = 4;
const SHRINK = 0.2;
const GROW = 0.05;
/** Costs per metre of wall: a slanting climb on steep ground, standing on a cliff face, the top of a steep fall, and
 * per metre moved from the outline (its shape and the town's area are kept unless the ground gains enough). */
const SLANT_COST = 4;
const FACE_COST = 6;
const EDGE_GAIN = 1.5;
const MOVE_COST = 0.006;
const BEND_COST = 1;
/** Neighbouring rays' places differ by at most this share of the ray spacing (the line turns at most about 60° from the outline). */
const MAX_SHIFT = 1.8;
const GRID_METERS = 5;

export type WallGround = { heightAt: (p: Point) => number; slopeAt: (p: Point) => number };

/** The finished ground on a grid over `reach` metres about `center`, or undefined without relief. */
export function vectorWallGround(doc: VectorCityDocument, center: Point, reach: number): WallGround | undefined {
  if (!doc.environment?.relief) return undefined;
  const h = vectorGroundNow(doc),
    n = Math.ceil((2 * reach) / GRID_METERS) + 1,
    x0 = center[0] - reach,
    y0 = center[1] - reach,
    // Filled as the line asks: only the band about the outline is ever measured.
    grid = new Float64Array(n * n).fill(Number.NaN),
    node = (i: number, j: number) => {
      const k = j * n + i;
      if (Number.isNaN(grid[k])) grid[k] = h([x0 + i * GRID_METERS, y0 + j * GRID_METERS]);
      return grid[k];
    };
  const heightAt = ([x, y]: Point) => {
    const u = Math.max(0, Math.min(n - 1.000001, (x - x0) / GRID_METERS)),
      v = Math.max(0, Math.min(n - 1.000001, (y - y0) / GRID_METERS)),
      i = Math.floor(u),
      j = Math.floor(v),
      fu = u - i,
      fv = v - j,
      a = node(i, j),
      b = node(i + 1, j),
      c = node(i, j + 1),
      d = node(i + 1, j + 1);
    return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
  };
  const slopeAt = ([x, y]: Point) =>
    Math.hypot(heightAt([x + 6, y]) - heightAt([x - 6, y]), heightAt([x, y + 6]) - heightAt([x, y - 6])) / 12;
  return { heightAt, slopeAt };
}

/** `ring` (closed, about `center`) fitted to the ground; `allowed` keeps moved places within the site. */
export function fitWallToGround(
  ring: Point[],
  center: Point,
  ground: WallGround,
  allowed: (p: Point) => boolean = () => true
): Point[] {
  // Rays through the outline, RAY_METERS apart.
  const rays: { base: Point; dir: Point; radius: number; ds: number }[] = [];
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k],
      b = ring[(k + 1) % ring.length],
      n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / RAY_METERS));
    for (let s = 0; s < n; s++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n],
        radius = Math.hypot(p[0] - center[0], p[1] - center[1]);
      if (radius < 1) return ring;
      rays.push({ base: p, dir: [(p[0] - center[0]) / radius, (p[1] - center[1]) / radius], radius, ds: 0 });
    }
  }
  const count = rays.length;
  if (count < 8) return ring;
  for (let i = 0; i < count; i++) {
    const a = rays[i].base,
      b = rays[(i + 1) % count].base;
    rays[i].ds = Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  // Places on each ray, as steps from the outline (0 = on it).
  const lowest = Math.floor(-(SHRINK * Math.min(...rays.map(r => r.radius))) / STEP_METERS),
    highest = Math.ceil((GROW * Math.max(...rays.map(r => r.radius))) / STEP_METERS),
    width = highest - lowest + 1,
    at = (i: number, k: number): Point => {
      const r = rays[i],
        o = (k + lowest) * STEP_METERS;
      return [r.base[0] + r.dir[0] * o, r.base[1] + r.dir[1] * o];
    };
  // The outline is left alone where it nowhere crosses steep ground.
  if (rays.every(r => ground.slopeAt(r.base) <= WALL_STEEP_GROUND)) return ring;
  const height = new Float64Array(count * width),
    slope = new Float64Array(count * width),
    own = new Float64Array(count * width).fill(Infinity);
  for (let i = 0; i < count; i++)
    for (let k = 0; k < width; k++) {
      const o = (k + lowest) * STEP_METERS,
        r = rays[i];
      if (o < -SHRINK * r.radius || o > GROW * r.radius) continue;
      const p = at(i, k);
      if (o !== 0 && !allowed(p)) continue;
      const h = ground.heightAt(p),
        g = ground.slopeAt(p);
      height[i * width + k] = h;
      slope[i * width + k] = g;
      const out: Point = [p[0] + r.dir[0] * EDGE_REACH_METERS, p[1] + r.dir[1] * EDGE_REACH_METERS],
        fall = (h - ground.heightAt(out)) / EDGE_REACH_METERS;
      own[i * width + k] =
        r.ds *
        (MOVE_COST * Math.abs(o) +
          (g > CLIFF_FACE ? FACE_COST : 0) -
          (g <= CLIFF_FACE && fall > EDGE_FALL ? EDGE_GAIN : 0));
    }
  const zero = -lowest;
  // The line is closed: it starts and ends on the outline at the ray on the gentlest ground.
  let start = 0;
  for (let i = 1; i < count; i++) if (slope[i * width + zero] < slope[start * width + zero]) start = i;
  const step = (i: number, ka: number, kb: number) => {
    const ia = (start + i) % count,
      ib = (start + i + 1) % count,
      a = at(ia, ka),
      b = at(ib, kb),
      d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6,
      climb = Math.abs(height[ib * width + kb] - height[ia * width + ka]) / d,
      g = (slope[ia * width + ka] + slope[ib * width + kb]) / 2;
    return g > WALL_STEEP_GROUND && climb > WALL_CLIMB_GRADE ? SLANT_COST * d : 0;
  };
  // States are a place and the step taken into it, so a bend (a change of step) is charged: the line keeps straight
  // runs and climbs in one stretch rather than in a saw of short steps.
  const reach = Math.max(...rays.map(r => Math.floor((MAX_SHIFT * r.ds) / STEP_METERS))),
    turns = 2 * reach + 1,
    states = width * turns,
    cost = new Float64Array(count * states).fill(Infinity),
    from = new Int32Array(count * states).fill(-1);
  cost[zero * turns + reach] = 0;
  // The closing step lands back on the start's own place.
  let closing = Infinity,
    closeFrom = -1;
  for (let i = 0; i < count; i++) {
    const shift = Math.floor((MAX_SHIFT * rays[(start + i) % count].ds) / STEP_METERS),
      ib = (start + i + 1) % count,
      last = i === count - 1;
    for (let ka = 0; ka < width; ka++)
      for (let ta = 0; ta < turns; ta++) {
        const state = ka * turns + ta,
          c = cost[i * states + state];
        if (!Number.isFinite(c)) continue;
        for (let kb = Math.max(0, ka - shift); kb <= Math.min(width - 1, ka + shift); kb++) {
          const tb = kb - ka + reach,
            bend = BEND_COST * Math.abs(tb - ta) * STEP_METERS;
          if (last) {
            if (kb !== zero) continue;
            const next = c + step(i, ka, kb) + bend;
            if (next < closing) {
              closing = next;
              closeFrom = state;
            }
            continue;
          }
          if (!Number.isFinite(own[ib * width + kb])) continue;
          const next = c + step(i, ka, kb) + bend + own[ib * width + kb],
            slot = (i + 1) * states + kb * turns + tb;
          if (next < cost[slot] - 1e-9) {
            cost[slot] = next;
            from[slot] = state;
          }
        }
      }
  }
  if (closeFrom < 0) return ring;
  const offsets = new Int32Array(count);
  offsets[0] = zero;
  for (let i = count - 1, state = closeFrom; i >= 1; i--) {
    offsets[i] = Math.floor(state / turns);
    state = from[i * states + state];
  }
  if (offsets.every(k => k === zero)) return ring;
  const line = Array.from(offsets, (k, i) => at((start + i) % count, k));
  // Places on a straight run collapse to its ends; the outline's own corners stay where the line keeps them.
  const simple = simplifyFreehand([...line, line[0]], 0.5).slice(0, -1);
  return simple.length >= 3 ? simple : ring;
}
