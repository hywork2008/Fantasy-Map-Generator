import type { Point } from "../../../types/primitives";
import { type BuildingGeometry, createRotatedRect, type FortressPlan, offsetPolygon } from "../../castleLayoutBuilder";
import { pointInPolygon, polygonArea, polygonCentroid } from "../../geom";

/** Clear walk between the inner face of a curtain and the buildings in its court (castle overhaul §5.2). */
const COURT_WALK_METERS = 2;
/** The court the style templates were drawn for: their buildings stand within some 20 m of its centre. */
const TEMPLATE_COURT_METERS = 40;
/** The most a template's layout is spread over a large court. */
const MAX_SPREAD = 3;
/** Smaller copies of a building tried before it is left out of a small court. */
const SHRINK = [1, 0.85, 0.7, 0.6];
/** Steps of a building's way back towards the court's centre. */
const PULL = [0, 0.25, 0.5, 0.75, 1];
/** Buildings keep this far apart. */
const BUILDING_GAP_METERS = 1;
/** Ranges against the curtain: their depth, longest run, and the gap between two of them. */
const RANGE_DEPTH_METERS = 6;
const RANGE_LENGTH_METERS = 18;
const RANGE_GAP_METERS = 4;
/** Ranges stop once this share of the court is built over: a castle keeps its open court. */
const COURT_BUILT_SHARE = 0.35;
/** No range in front of the gate, nor in its passage. */
const GATE_CLEARANCE_METERS = 12;
/** A court narrower than this takes no ranges. */
const RANGE_MIN_COURT_METERS = 30;
/** A gun tower (rondel) is wider than the drum tower it replaces (castle overhaul §5.3). */
const GUN_TOWER_SCALE = 1.3;

/**
 * The style's works fitted to the castle's own curtain on a meshless site (castle overhaul C4, §5.2). The style
 * templates (`castleLayoutBuilder`) place their buildings at fixed offsets drawn for a court of about 40 m: a smaller
 * court had them stand over its curtain, a larger one left them in a knot at its centre. Here the layout is spread over
 * a large court, every building is kept within the court (a smaller copy or nearer the centre where it does not fit,
 * else left out), and a court with room left takes ranges of service buildings against its curtain, as castles built
 * their halls, kitchens, stables and barracks against the curtain round an open court. `artillery` makes the
 * late medieval castle an artillery castle (§5.3): its outer towers are cut down into gun towers.
 */
export function fitVectorCastlePlan(
  plan: FortressPlan,
  ring: Point[],
  gatePoint: Point,
  options: { wallWidthMeters: number; artillery?: boolean }
): FortressPlan {
  const inner = plan.ramparts.find(r => r.kind === "inner_wall")?.polygon,
    wall = options.wallWidthMeters / 2 + COURT_WALK_METERS,
    court = safeOffset(inner ?? ring, -wall);
  if (options.artillery)
    for (const tower of plan.towers)
      if (
        tower.kind === "drum_tower" &&
        ring.some(p => Math.hypot(p[0] - tower.point[0], p[1] - tower.point[1]) < 1e-6)
      ) {
        tower.kind = "gun_tower";
        tower.radius = (tower.radius ?? 3.5) * GUN_TOWER_SCALE;
      }
  if (!court) {
    plan.buildings = [];
    return plan;
  }
  fitMotte(plan, court);
  const centre = polygonCentroid(court),
    courtSide = Math.sqrt(Math.abs(polygonArea(court))),
    spread = Math.min(MAX_SPREAD, Math.max(1, courtSide / TEMPLATE_COURT_METERS)),
    motte = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon,
    kept: Point[][] = motte ? [motte] : [],
    fitted: BuildingGeometry[] = [];
  for (const building of plan.buildings) {
    // The motte's tower stands on its summit, which the style placed for it.
    if (motte && building.kind === "main_keep") {
      fitted.push(building);
      continue;
    }
    const own = polygonCentroid(building.polygon),
      spreadTo: Point = [centre[0] + (own[0] - centre[0]) * spread, centre[1] + (own[1] - centre[1]) * spread];
    let placed: Point[] | undefined;
    search: for (const scale of SHRINK)
      for (const pull of PULL) {
        const at: Point = [
            spreadTo[0] + (centre[0] - spreadTo[0]) * pull,
            spreadTo[1] + (centre[1] - spreadTo[1]) * pull
          ],
          polygon = building.polygon.map(
            p => [at[0] + (p[0] - own[0]) * scale, at[1] + (p[1] - own[1]) * scale] as Point
          );
        if (polygon.every(p => pointInPolygon(p, court)) && !kept.some(k => convexOverlap(polygon, k))) {
          placed = polygon;
          break search;
        }
      }
    if (!placed) continue;
    kept.push(placed);
    fitted.push({ ...building, polygon: placed });
  }
  plan.buildings = fitted;
  addCurtainRanges(plan, court, gatePoint, kept, courtSide);
  return plan;
}

/** Ranges of service buildings against the curtain's inner face, clear of the gate, till the court is built enough. */
function addCurtainRanges(plan: FortressPlan, court: Point[], gatePoint: Point, kept: Point[][], courtSide: number) {
  if (courtSide < RANGE_MIN_COURT_METERS) return;
  const area = Math.abs(polygonArea(court)),
    built = () => kept.reduce((n, k) => n + Math.abs(polygonArea(k)), 0),
    // `polygonArea` is negative for a counter-clockwise ring, whose inside lies to the left of each side.
    sign = polygonArea(court) < 0 ? 1 : -1,
    kind: BuildingGeometry["kind"] = plan.style === "bastion-citadel" ? "barracks" : "service";
  let n = 0;
  for (let i = 0; i < court.length && built() < area * COURT_BUILT_SHARE; i++) {
    const a = court[i],
      b = court[(i + 1) % court.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < RANGE_DEPTH_METERS * 2) continue;
    const along: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
      inward: Point = [-along[1] * sign, along[0] * sign],
      run = Math.min(RANGE_LENGTH_METERS, length * 0.4),
      angle = Math.atan2(along[1], along[0]);
    for (
      let s = RANGE_DEPTH_METERS + run / 2;
      s + run / 2 <= length - RANGE_DEPTH_METERS;
      s += run + RANGE_GAP_METERS
    ) {
      if (built() >= area * COURT_BUILT_SHARE) break;
      const at: Point = [
          a[0] + along[0] * s + inward[0] * (RANGE_DEPTH_METERS / 2 + 0.2),
          a[1] + along[1] * s + inward[1] * (RANGE_DEPTH_METERS / 2 + 0.2)
        ],
        polygon = createRotatedRect(at, run, RANGE_DEPTH_METERS, angle);
      if (Math.hypot(at[0] - gatePoint[0], at[1] - gatePoint[1]) < GATE_CLEARANCE_METERS + run / 2) continue;
      if (!polygon.every(p => pointInPolygon(p, court)) || kept.some(k => convexOverlap(polygon, k))) continue;
      kept.push(polygon);
      plan.buildings.push({ id: `curtain-range-${++n}`, kind, polygon, roofStyle: "lean_to" });
    }
  }
}

/** The least a motte's foot may shrink to fit a small bailey: still a mound some 16 m across. */
const MOTTE_MIN_RADIUS_METERS = 8;

/**
 * A motte drawn for a larger bailey stood over a small castle's curtain: it is moved in towards the court's centre,
 * and made smaller down to `MOTTE_MIN_RADIUS_METERS`, until its foot is within the court. Its summit, tower, keep,
 * cross-palisade and ramp go with it.
 */
function fitMotte(plan: FortressPlan, court: Point[]) {
  const mound = plan.ramparts.find(r => r.kind === "motte_slope");
  if (!mound) return;
  const c = polygonCentroid(mound.polygon),
    radius = Math.max(...mound.polygon.map(p => Math.hypot(p[0] - c[0], p[1] - c[1]))),
    centre = polygonCentroid(court),
    // The court's inradius about its centre.
    room = Math.min(
      ...court.map((a, i) => {
        const b = court[(i + 1) % court.length],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return Math.abs((b[0] - a[0]) * (a[1] - centre[1]) - (a[0] - centre[0]) * (b[1] - a[1])) / length;
      })
    );
  if (mound.polygon.every(p => pointInPolygon(p, court))) return;
  const scale = Math.min(1, Math.max(MOTTE_MIN_RADIUS_METERS, room) / radius),
    away = Math.hypot(c[0] - centre[0], c[1] - centre[1]),
    reach = Math.max(0, Math.min(away, room - radius * scale)),
    to: Point =
      away > 1e-6
        ? [centre[0] + ((c[0] - centre[0]) / away) * reach, centre[1] + ((c[1] - centre[1]) / away) * reach]
        : centre,
    move = (p: Point): Point => [to[0] + (p[0] - c[0]) * scale, to[1] + (p[1] - c[1]) * scale],
    near = (p: Point) => Math.hypot(p[0] - c[0], p[1] - c[1]) < radius * 2;
  for (const r of plan.ramparts)
    if (r === mound || (r.kind === "palisade" && r.polygon.every(near))) r.polygon = r.polygon.map(move);
  for (const b of plan.buildings) if (b.polygon.every(near)) b.polygon = b.polygon.map(move);
  for (const t of plan.towers) if (Math.hypot(t.point[0] - c[0], t.point[1] - c[1]) < 1e-6) t.point = move(t.point);
  for (const g of plan.defensiveGates)
    if (g.kind === "timber_ramp" && g.approachPoints) g.approachPoints = g.approachPoints.map(move);
}

function safeOffset(ring: Point[], meters: number): Point[] | undefined {
  const out = offsetPolygon(ring, meters);
  return out.length >= 3 &&
    Math.abs(polygonArea(out)) > 1 &&
    Math.sign(polygonArea(out)) === Math.sign(polygonArea(ring))
    ? out
    : undefined;
}

/** Whether two convex outlines come within `BUILDING_GAP_METERS` of each other (separating axes). */
function convexOverlap(a: Point[], b: Point[]): boolean {
  for (const ring of [a, b])
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i],
        q = ring[(i + 1) % ring.length],
        length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (length < 1e-9) continue;
      const axis: Point = [-(q[1] - p[1]) / length, (q[0] - p[0]) / length],
        project = (r: Point[]) => r.map(v => v[0] * axis[0] + v[1] * axis[1]),
        pa = project(a),
        pb = project(b);
      if (
        Math.max(...pa) + BUILDING_GAP_METERS <= Math.min(...pb) ||
        Math.max(...pb) + BUILDING_GAP_METERS <= Math.min(...pa)
      )
        return false;
    }
  return true;
}
