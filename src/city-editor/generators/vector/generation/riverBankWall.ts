import type { Point } from "../../../types/primitives";
import type { VectorPolygon } from "../../../types/vector/generation";
import { containsRegion, regionArea, regionBoolean, regionsOverlap } from "../geometry/regions";

/** Share of the walled dry land beyond the river above which the far bank is walled too: the town spans both banks
 * (a synthesized `through` river leaves a quarter of the town beyond it). An FMG town on one bank holds a sliver. */
const FAR_BANK_SHARE = 0.1;
/** How far a wall's end, beyond its half width, stands out into the river from the bank. */
const RIVER_FOOT_METERS = 1;
/** A wall's end reaches no further than this share of the river's width. */
const RIVER_FOOT_SHARE = 0.25;
/** The least the wall is drawn in to keep the land it holds when opened on the river. */
const MIN_RIVER_BANK_SCALE = 0.5;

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
  if (ring.length < 4 || !river.length || containsRegion(river, center)) return undefined;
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
  // The land arc must stay on the town's bank.
  if (arc.some(p => containsRegion(river, p))) return undefined;
  // The wall's end is founded in the river, so no one walks round it along the bank (the user's decision 2026-12-05).
  const foot = halfWall + RIVER_FOOT_METERS;
  const leg = (end: Point): Point | undefined => {
    const shore = nearestOnEdges(end, river);
    if (!shore || shore.distance < 1e-6) return undefined;
    // The leg runs down to the river, not back across the town.
    const dx = (shore.point[0] - end[0]) / shore.distance,
      dy = (shore.point[1] - end[1]) / shore.distance;
    if (dx * n[0] + dy * n[1] > 0) return undefined;
    // The river's width straight out from the bank: the foot keeps to its near quarter.
    let width = 0;
    while (
      width < 400 &&
      containsRegion(river, [shore.point[0] + dx * (width + 0.5), shore.point[1] + dy * (width + 0.5)])
    )
      width += 0.5;
    const into = Math.min(foot, width * RIVER_FOOT_SHARE);
    return [shore.point[0] + dx * into, shore.point[1] + dy * into];
  };
  const a = leg(arc[0]),
    b = leg(arc.at(-1)!);
  if (!a || !b) return undefined;
  const line = [a, ...arc, b];
  return line.filter((p, i) => i === 0 || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 0.05);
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
