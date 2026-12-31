import {
  containsRegion,
  offsetSimpleRing,
  regionArea,
  regionBoolean,
  regionContains,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** Share of the walled dry land beyond the river above which the far bank is walled too: the town spans both banks
 * (a synthesized `through` river leaves a quarter of the town beyond it). An FMG town on one bank holds a sliver. */
const FAR_BANK_SHARE = 0.1;
/** How far a wall's end, beyond its half width, stands out into the river from the bank. */
const RIVER_FOOT_METERS = 1;
/** A wall's end reaches no further than this share of the river's width. */
const RIVER_FOOT_SHARE = 0.25;
/** The least the wall is drawn in to keep the land it holds when opened on the river. */
const MIN_RIVER_BANK_SCALE = 0.5;

const wetTests = new WeakMap<VectorPolygon[], (p: Point) => boolean>();
/**
 * `containsRegion(river, p)` with the same answers, indexed (`regionContains`) and kept for the river: a wall's outline
 * is tried at every turn and size against the same water (docs/analytics/ce-meshless-fmg-20261205.md D).
 */
function inRiver(river: VectorPolygon[], p: Point): boolean {
  let test = wetTests.get(river);
  if (!test) {
    const probes = river.map(regionContains);
    test = (q: Point) => probes.some(contains => contains(q));
    wetTests.set(river, test);
  }
  return test(p);
}

function nearestOnEdges(p: Point, water: VectorPolygon[]): { point: Point; distance: number } | undefined {
  let best: { point: Point; distance: number } | undefined;
  for (const ring of water.flatMap(w => [w.outer, ...w.holes]))
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))),
        q: Point = [a[0] + dx * t, a[1] + dy * t],
        d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (!best || d < best.distance) best = { point: q, distance: d };
    }
  return best;
}

/** Dry land of the site an outline holds, closed across its ends when open. */
function heldDryLand(line: Point[], domain: VectorPolygon[], river: VectorPolygon[]): VectorPolygon[] {
  return regionBoolean(regionBoolean([{ outer: line, holes: [] }], domain, "intersection"), river, "difference");
}

/**
 * A town wall on one bank of a river (the user's decision 2026-12-05): its outline measured across, parallel to the
 * river, and from the two ends of that widest span run straight down to the near bank, square to it, the shortest
 * way, their ends founded a little out in the river so the bank is no way round them. The waterfront between is left
 * open, as a medieval wall meeting a river (Paris under Philip Augustus). `ring` is the closed outline; the land arc kept is the side away from the river. Undefined when the centre stands
 * in the river or the outline does not reach down to the bank.
 */
export function riverBankWall(
  ring: Point[],
  center: Point,
  river: VectorPolygon[],
  /** Half the wall's width: its ends reach into the water by it and `RIVER_FOOT_METERS`. */
  halfWall: number
): Point[] | undefined {
  if (ring.length < 4 || !river.length || inRiver(river, center)) return undefined;
  const bank = nearestOnEdges(center, river);
  if (!bank || bank.distance < 1e-6) return undefined;
  // `n` points from the river to the town, `u` along the river.
  const n: Point = [(center[0] - bank.point[0]) / bank.distance, (center[1] - bank.point[1]) / bank.distance],
    u: Point = [-n[1], n[0]],
    along = (p: Point) => (p[0] - center[0]) * u[0] + (p[1] - center[1]) * u[1],
    away = (p: Point) => (p[0] - center[0]) * n[0] + (p[1] - center[1]) * n[1];
  let lo = 0,
    hi = 0;
  ring.forEach((p, i) => {
    if (along(p) < along(ring[lo])) lo = i;
    if (along(p) > along(ring[hi])) hi = i;
  });
  if (lo === hi) return undefined;
  const walk = (from: number, to: number) => {
    const arc: Point[] = [];
    for (let i = from; ; i = (i + 1) % ring.length) {
      arc.push(ring[i]);
      if (i === to) return arc;
    }
  };
  const mean = (arc: Point[]) => arc.reduce((s, p) => s + away(p), 0) / arc.length,
    first = walk(lo, hi),
    second = walk(hi, lo).reverse(),
    arc = mean(first) >= mean(second) ? first : second;
  // The land arc must stay on the town's bank. Where it runs into water again (a second river at a confluence, or the
  // same river bending round the town), each end is measured against its own river instead.
  if (arc.some(p => inRiver(river, p))) return forkWall(ring, center, river, halfWall);
  const a = riverLeg(arc[0], n, river, halfWall),
    b = riverLeg(arc.at(-1)!, n, river, halfWall);
  if (!a || !b) return undefined;
  return openWallLine(a, arc, b);
}

function openWallLine(a: Point, arc: Point[], b: Point): Point[] {
  const line = [a, ...arc, b];
  return line.filter((p, i) => i === 0 || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 0.05);
}

/**
 * A wall's straight run from `end` down to the nearest bank, square to it, its foot founded a little out in the river
 * so no one walks round it along the bank (the user's decision 2026-12-05). `n` points from the river to the town:
 * a run that would go back across the town is refused.
 */
function riverLeg(end: Point, n: Point, river: VectorPolygon[], halfWall: number): Point | undefined {
  const shore = nearestOnEdges(end, river);
  if (!shore || shore.distance < 1e-6) return undefined;
  const dx = (shore.point[0] - end[0]) / shore.distance,
    dy = (shore.point[1] - end[1]) / shore.distance;
  if (dx * n[0] + dy * n[1] > 0) return undefined;
  // The river's width straight out from the bank: the foot keeps to its near quarter. Measured only as far as it
  // can cut the foot short.
  const foot = halfWall + RIVER_FOOT_METERS;
  let width = 0;
  while (
    width < 400 &&
    width * RIVER_FOOT_SHARE < foot &&
    inRiver(river, [shore.point[0] + dx * (width + 0.5), shore.point[1] + dy * (width + 0.5)])
  )
    width += 0.5;
  const into = Math.min(foot, width * RIVER_FOOT_SHARE);
  return [shore.point[0] + dx * into, shore.point[1] + dy * into];
}

/** Whether the straight way from `a` to `b` stays out of the water, tried every metre. */
function dryWay(a: Point, b: Point, river: VectorPolygon[]): boolean {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
  for (let i = 1; i < steps; i++)
    if (inRiver(river, [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps])) return false;
  return true;
}

/**
 * The river-bank wall of a town with water on more than one side: in the fork of two rivers (Koblenz, Lyon) or in a
 * river's bend (Besançon). The outline's dry stretch on the town's side is kept, and each of its ends, measured against
 * the river it meets, is drawn back to the widest point parallel to that river and run straight down to it, as a
 * wall on one bank is (`riverBankWall`). Undefined when no dry stretch is seen from the centre across dry land.
 */
function forkWall(ring: Point[], center: Point, river: VectorPolygon[], halfWall: number): Point[] | undefined {
  const wet = ring.map(p => inRiver(river, p)),
    first = wet.indexOf(true);
  if (first < 0) return undefined;
  // The dry stretches of the outline, in its order, starting after a wet point.
  const runs: Point[][] = [];
  let run: Point[] = [];
  for (let k = 1; k <= ring.length; k++) {
    const i = (first + k) % ring.length;
    if (wet[i]) {
      if (run.length) runs.push(run);
      run = [];
    } else run.push(ring[i]);
  }
  const home = runs
    .filter(r => r.length >= 3 && dryWay(center, r[Math.floor(r.length / 2)], river))
    .sort((p, q) => q.length - p.length)[0];
  if (!home) return undefined;
  const middle = home[Math.floor(home.length / 2)];
  /** The index of the stretch's widest point toward `end`, parallel to the river `end` meets, and that river's `n`. */
  const widest = (end: Point) => {
    const shore = nearestOnEdges(end, river);
    if (!shore || shore.distance < 1e-6) return undefined;
    const n: Point = [(end[0] - shore.point[0]) / shore.distance, (end[1] - shore.point[1]) / shore.distance];
    let u: Point = [-n[1], n[0]];
    const along = (p: Point) => (p[0] - middle[0]) * u[0] + (p[1] - middle[1]) * u[1];
    if (along(end) < 0) u = [-u[0], -u[1]];
    let best = 0;
    home.forEach((p, i) => {
      if (along(p) > along(home[best])) best = i;
    });
    return { index: best, n };
  };
  const s = widest(home[0]),
    e = widest(home.at(-1)!);
  if (!s || !e || s.index >= e.index) return undefined;
  const arc = home.slice(s.index, e.index + 1),
    a = riverLeg(arc[0], s.n, river, halfWall),
    b = riverLeg(arc.at(-1)!, e.n, river, halfWall);
  if (!a || !b) return undefined;
  return openWallLine(a, arc, b);
}

/** How far a wall along a shallow river's bank stands back from the water: a bridge head's depth. */
const RIVER_FRONT_SETBACK_METERS = 10;

const fronts = new WeakMap<VectorPolygon[], Map<number, VectorPolygon[] | undefined>>();
/** The river widened by a wall's setback, undefined where an outline cannot be: kept for the river, as `inRiver` is. */
function widenedRiver(river: VectorPolygon[], halfWall: number): VectorPolygon[] | undefined {
  let widths = fronts.get(river);
  if (!widths) {
    widths = new Map();
    fronts.set(river, widths);
  }
  if (!widths.has(halfWall)) {
    const widened = river.flatMap(w => {
      const outer = offsetSimpleRing(w.outer, halfWall + RIVER_FRONT_SETBACK_METERS);
      return outer ? [{ outer, holes: [] }] : [];
    });
    widths.set(halfWall, widened.length < river.length ? undefined : widened);
  }
  return widths.get(halfWall);
}

/**
 * The closed wall of a town on one bank of a river shallow enough to wade: its outline, cut along the near bank a little
 * back from the water, so no one comes in over the river (docs/plan/ce-meshless-walled-city-medieval-fixes.md D4).
 * Undefined where the outline does not reach the river, or the cut leaves no plain outline round the centre.
 */
export function riverFrontWall(
  ring: Point[],
  center: Point,
  river: VectorPolygon[],
  halfWall: number
): Point[] | undefined {
  try {
    const kept = widenedRiver(river, halfWall);
    if (!kept) return undefined;
    const front = regionBoolean([{ outer: ring, holes: [] }], kept, "difference").find(p =>
      containsRegion([p], center)
    );
    if (!front || front.holes.length) return undefined;
    // Eased by the wall's own thickness: a surveyed bank turns more finely than a wall does.
    const eased = simplifyFreehand([...front.outer, front.outer[0]], Math.max(1, halfWall)).slice(0, -1);
    return eased.length >= 4 ? eased : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The scale at which a wall opened on the river (`riverBankWall`) holds no more dry land than its closed outline
 * would: the straight runs to the bank take in the land between the widest span and the river, so the outline is
 * drawn in. Undefined when the wall is not opened: the outline does not reach the river, or the town holds land on
 * the far bank as well (`FAR_BANK_SHARE`), which keeps the wall round both banks.
 */
export function riverBankWallScale(
  /** The closed outline at a scale of the wall's. */
  ringAt: (scale: number) => Point[],
  center: Point,
  domain: VectorPolygon[],
  river: VectorPolygon[],
  halfWall: number
): number | undefined {
  if (!river.length) return undefined;
  const ring = ringAt(1);
  if (!regionsOverlap([{ outer: ring, holes: [] }], river, 1)) return undefined;
  let pieces: VectorPolygon[];
  try {
    pieces = heldDryLand(ring, domain, river);
  } catch {
    return undefined;
  }
  const areas = pieces.map(regionArea),
    total = areas.reduce((s, a) => s + a, 0);
  if (total <= 0) return undefined;
  const home = pieces.findIndex(p => containsRegion([p], center)),
    near = home >= 0 ? areas[home] : Math.max(...areas);
  if (total - near > total * FAR_BANK_SHARE) return undefined;
  const held = (scale: number): number | undefined => {
    const line = riverBankWall(ringAt(scale), center, river, halfWall);
    if (!line) return undefined;
    try {
      return heldDryLand(line, domain, river).reduce((s, p) => s + regionArea(p), 0);
    } catch {
      return undefined;
    }
  };
  const whole = held(1);
  if (whole === undefined) return undefined;
  if (whole <= total) return 1;
  let low = MIN_RIVER_BANK_SCALE,
    high = 1;
  const least = held(low);
  if (least === undefined || least > total) return least === undefined ? undefined : low;
  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2,
      area = held(mid);
    if (area === undefined) return undefined;
    if (area > total) high = mid;
    else low = mid;
  }
  return low;
}
