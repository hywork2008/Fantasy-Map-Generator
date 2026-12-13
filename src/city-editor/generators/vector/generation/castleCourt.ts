import {
  type BuildingGeometry,
  createRotatedRect,
  type FortressPlan,
  offsetPolygon
} from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import type { Point } from "@/city-editor/types/primitives";
import type { FortMultiWardPlan } from "./fortCurtain";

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
  options: {
    wallWidthMeters: number;
    artillery?: boolean;
    /** Where a motte-and-bailey's motte is seated, given where it stands in the court (P9h-2: at the bailey's edge,
     * its ditch and the bailey's joined in a figure of eight); absent or undefined leaves it there. */
    motteAt?: (motte: { centre: Point; radius: number }) => Point | undefined;
    /** Two-tier inner/outer ward layout for large forts (Phase F2). */
    fortMultiWard?: FortMultiWardPlan;
  }
): FortressPlan {
  if (options.fortMultiWard) {
    const mw = options.fortMultiWard;
    const existingInner = plan.ramparts.find(r => r.kind === "inner_wall");
    if (existingInner) existingInner.polygon = mw.innerRing;
    else plan.ramparts.push({ kind: "inner_wall", polygon: mw.innerRing, strokeWidth: options.wallWidthMeters });
    plan.courtyards.push({ polygon: mw.innerRing, texture: "stone" });
  } else {
    widenOuterWard(plan, ring);
  }
  const inner = plan.ramparts.find(r => r.kind === "inner_wall")?.polygon,
    wall = options.wallWidthMeters / 2 + COURT_WALK_METERS,
    court = safeOffset(inner ?? ring, -wall);
  flankGate(plan, ring, gatePoint);
  const wardGate = options.fortMultiWard
    ? applyMultiWardGateAndTowers(plan, ring, options.fortMultiWard)
    : inner
      ? innerWardGate(plan, inner, gatePoint)
      : undefined;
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
  const seated = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon;
  if (seated && options.motteAt) {
    const c = polygonCentroid(seated),
      radius = Math.max(...seated.map(p => Math.hypot(p[0] - c[0], p[1] - c[1]))),
      to = options.motteAt({ centre: c, radius });
    if (to) {
      moveMotte(plan, c, radius, p => [p[0] + to[0] - c[0], p[1] + to[1] - c[1]]);
      // The bailey's corner towers give way to the mound now standing at its edge.
      plan.towers = plan.towers.filter(
        t =>
          Math.hypot(t.point[0] - to[0], t.point[1] - to[1]) < 1e-6 ||
          Math.hypot(t.point[0] - to[0], t.point[1] - to[1]) > radius + 2
      );
    }
  }
  const centre = polygonCentroid(court),
    courtSide = Math.sqrt(Math.abs(polygonArea(court))),
    spread = Math.min(MAX_SPREAD, Math.max(1, courtSide / TEMPLATE_COURT_METERS)),
    motte = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon,
    // The way from the inner ward's gate into its court stays open: no building stands in it.
    kept: Point[][] = [...(motte ? [motte] : []), ...(wardGate ? [wardGate.passage] : [])],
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
  addCurtainRanges(plan, court, wardGate ? [gatePoint, wardGate.at] : [gatePoint], kept, courtSide);
  if (options.fortMultiWard) {
    addOuterWardRanges(plan, ring, options.fortMultiWard, gatePoint, kept, wall);
  }
  return plan;
}

/** Configure the inner gate and corner drum towers for a multi-ward fort (Phase F2). */
function applyMultiWardGateAndTowers(plan: FortressPlan, outerRing: Point[], multiWard: FortMultiWardPlan) {
  const inner = multiWard.innerRing;
  // Keep outer-curtain corner towers and gate flankers; drop any stale template inner-ring towers.
  plan.towers = plan.towers.filter(
    t =>
      outerRing.some(p => Math.hypot(p[0] - t.point[0], p[1] - t.point[1]) < 1e-6) ||
      outerRing.some((a, i) => distanceToSegment(t.point, a, outerRing[(i + 1) % outerRing.length]) < 1)
  );

  const side = inner
      .map((a, i) => ({ a, b: inner[(i + 1) % inner.length] }))
      .sort(
        (p, q) => distanceToSegment(multiWard.innerGate, p.a, p.b) - distanceToSegment(multiWard.innerGate, q.a, q.b)
      )[0],
    length = Math.hypot(side.b[0] - side.a[0], side.b[1] - side.a[1]) || 1,
    along: Point = [(side.b[0] - side.a[0]) / length, (side.b[1] - side.a[1]) / length],
    centre = polygonCentroid(inner);
  let inward: Point = [-along[1], along[0]];
  if ((centre[0] - multiWard.innerGate[0]) * inward[0] + (centre[1] - multiWard.innerGate[1]) * inward[1] < 0)
    inward = [-inward[0], -inward[1]];

  const towerRadius = 3.4;
  for (const pt of inner) {
    const alongDist = Math.abs(
      (pt[0] - multiWard.innerGate[0]) * along[0] + (pt[1] - multiWard.innerGate[1]) * along[1]
    );
    const acrossDist = Math.abs(
      (pt[0] - multiWard.innerGate[0]) * inward[0] + (pt[1] - multiWard.innerGate[1]) * inward[1]
    );
    if (alongDist < WARD_GATE.width / 2 + towerRadius && acrossDist <= towerRadius) continue;
    if (plan.towers.some(t => Math.hypot(t.point[0] - pt[0], t.point[1] - pt[1]) < (t.radius ?? 3.5) + towerRadius + 1))
      continue;
    plan.towers.push({ kind: "drum_tower", point: pt, radius: towerRadius });
  }

  plan.defensiveGates = plan.defensiveGates.filter(d => d.kind !== "simple_gate");
  plan.defensiveGates.push({ kind: "simple_gate", innerGate: multiWard.innerGate });

  const w = WARD_GATE.clearWidth / 2;
  const passage: Point[] = [
    [multiWard.innerGate[0] - along[0] * w, multiWard.innerGate[1] - along[1] * w],
    [multiWard.innerGate[0] + along[0] * w, multiWard.innerGate[1] + along[1] * w],
    [
      multiWard.innerGate[0] + along[0] * w + inward[0] * WARD_GATE.clearDepth,
      multiWard.innerGate[1] + along[1] * w + inward[1] * WARD_GATE.clearDepth
    ],
    [
      multiWard.innerGate[0] - along[0] * w + inward[0] * WARD_GATE.clearDepth,
      multiWard.innerGate[1] - along[1] * w + inward[1] * WARD_GATE.clearDepth
    ]
  ];
  return { at: multiWard.innerGate, passage };
}

/** Place barracks ranges along the outer curtain inside the outer ward, clear of gates, ramp, and inner ward. */
function addOuterWardRanges(
  plan: FortressPlan,
  outerRing: Point[],
  multiWard: FortMultiWardPlan,
  outerGate: Point,
  kept: Point[][],
  wallInset: number
) {
  const outerCourt = safeOffset(outerRing, -wallInset);
  if (!outerCourt) return;
  const innerRing = multiWard.innerRing;
  const innerExclusion = safeOffset(innerRing, 3.5) ?? innerRing;
  const rampPadded = (() => {
    const r = multiWard.innerRamp;
    const dx = r.to[0] - r.from[0];
    const dy = r.to[1] - r.from[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const mid: Point = [(r.from[0] + r.to[0]) / 2, (r.from[1] + r.to[1]) / 2];
    return createRotatedRect(mid, len + 4, r.widthMeters + 4, Math.atan2(uy, ux));
  })();

  const outerArea = Math.abs(polygonArea(outerCourt));
  const outerKept: Point[][] = [innerExclusion, rampPadded, ...kept];
  let builtOuter = 0;
  const maxOuterBuilt = outerArea * 0.4;
  const sign = polygonArea(outerCourt) < 0 ? 1 : -1;
  let n = 0;

  for (let i = 0; i < outerCourt.length && builtOuter < maxOuterBuilt; i++) {
    const a = outerCourt[i],
      b = outerCourt[(i + 1) % outerCourt.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < RANGE_DEPTH_METERS * 2) continue;
    const along: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
      inward: Point = [-along[1] * sign, along[0] * sign],
      run = Math.min(RANGE_LENGTH_METERS, length * 0.45),
      angle = Math.atan2(along[1], along[0]);
    for (
      let s = RANGE_DEPTH_METERS + run / 2;
      s + run / 2 <= length - RANGE_DEPTH_METERS;
      s += run + RANGE_GAP_METERS
    ) {
      if (builtOuter >= maxOuterBuilt) break;
      const at: Point = [
          a[0] + along[0] * s + inward[0] * (RANGE_DEPTH_METERS / 2 + 0.2),
          a[1] + along[1] * s + inward[1] * (RANGE_DEPTH_METERS / 2 + 0.2)
        ],
        polygon = createRotatedRect(at, run, RANGE_DEPTH_METERS, angle);
      if (
        [outerGate, multiWard.innerGate].some(
          g => Math.hypot(at[0] - g[0], at[1] - g[1]) < GATE_CLEARANCE_METERS + run / 2
        )
      )
        continue;
      if (!polygon.every(p => pointInPolygon(p, outerCourt)) || polygon.some(p => pointInPolygon(p, innerRing)))
        continue;
      const tooCloseToInner =
        polygon.some(p =>
          innerRing.some((q, k) => distanceToSegment(p, q, innerRing[(k + 1) % innerRing.length]) < 3.5)
        ) ||
        innerRing.some(p => polygon.some((q, k) => distanceToSegment(p, q, polygon[(k + 1) % polygon.length]) < 3.5));
      if (tooCloseToInner || outerKept.some(k => convexOverlap(polygon, k))) continue;
      outerKept.push(polygon);
      builtOuter += Math.abs(polygonArea(polygon));
      plan.buildings.push({ id: `curtain-range-outer-${++n}`, kind: "barracks", polygon, roofStyle: "lean_to" });
    }
  }
}

/** Ranges of service buildings against the curtain's inner face, clear of the gate, till the court is built enough. */
function addCurtainRanges(plan: FortressPlan, court: Point[], gates: Point[], kept: Point[][], courtSide: number) {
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
      if (gates.some(g => Math.hypot(at[0] - g[0], at[1] - g[1]) < GATE_CLEARANCE_METERS + run / 2)) continue;
      if (!polygon.every(p => pointInPolygon(p, court)) || kept.some(k => convexOverlap(polygon, k))) continue;
      kept.push(polygon);
      plan.buildings.push({ id: `curtain-range-${++n}`, kind, polygon, roofStyle: "lean_to" });
    }
  }
}

/**
 * A concentric castle's outer ward (castle overhaul, 2026-11-27): the style draws its inner curtain 7.5 m inside the
 * outer, a lane rather than a ward, so the two curtains read as one doubled wall. Concentric castles kept a ward
 * between them, some 10 m at Harlech to some 18 m at Beaumaris: here 15% of the castle's side, 10 to 20 m.
 */
const OUTER_WARD = { share: 0.15, min: 10, max: 20 };
function widenOuterWard(plan: FortressPlan, ring: Point[]) {
  const inner = plan.ramparts.find(r => r.kind === "inner_wall");
  if (!inner || inner.polygon.length !== ring.length) return;
  const side = Math.sqrt(Math.abs(polygonArea(ring))),
    ward = Math.min(OUTER_WARD.max, Math.max(OUTER_WARD.min, side * OUTER_WARD.share));
  let widened: Point[];
  try {
    // A true inset: the ward is as wide along every side as at the corners.
    widened = offsetRing(ring, -ward);
  } catch {
    return;
  }
  if (Math.sqrt(Math.abs(polygonArea(widened))) < 20) return;
  const old = inner.polygon;
  // Its towers and its court go with it; the hall and chapel are fitted into the new court below.
  for (const tower of plan.towers) {
    const i = old.findIndex(p => Math.hypot(p[0] - tower.point[0], p[1] - tower.point[1]) < 1e-6);
    if (i >= 0) tower.point = widened[i];
  }
  for (const court of plan.courtyards) if (court.polygon === old) court.polygon = widened;
  inner.polygon = widened;
}

/** The inner ward's gate passage, and the way into its court kept clear of buildings. */
const WARD_GATE = { width: 4.5, clearDepth: 12, clearWidth: 7 };

/**
 * The inner ward's gate (castle overhaul, 2026-11-27): a concentric castle's inner curtain is entered through a gate of
 * its own, here on the side facing the outer gate, where the way in crosses the outer ward. It is recorded with the
 * plan's gates (`simple_gate`, its point as `innerGate`); an inner tower in its passage gives way.
 */
function innerWardGate(plan: FortressPlan, inner: Point[], gatePoint: Point) {
  let best = { at: inner[0], a: inner[0], b: inner[1], d: Infinity };
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i],
      b = inner[(i + 1) % inner.length],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = dx * dx + dy * dy,
      t = l ? Math.max(0.25, Math.min(0.75, ((gatePoint[0] - a[0]) * dx + (gatePoint[1] - a[1]) * dy) / l)) : 0.5,
      at: Point = [a[0] + dx * t, a[1] + dy * t],
      d = Math.hypot(at[0] - gatePoint[0], at[1] - gatePoint[1]);
    if (d < best.d) best = { at, a, b, d };
  }
  const length = Math.hypot(best.b[0] - best.a[0], best.b[1] - best.a[1]) || 1,
    along: Point = [(best.b[0] - best.a[0]) / length, (best.b[1] - best.a[1]) / length],
    centre = polygonCentroid(inner);
  let inward: Point = [-along[1], along[0]];
  if ((centre[0] - best.at[0]) * inward[0] + (centre[1] - best.at[1]) * inward[1] < 0)
    inward = [-inward[0], -inward[1]];
  plan.towers = plan.towers.filter(
    t =>
      Math.abs((t.point[0] - best.at[0]) * along[0] + (t.point[1] - best.at[1]) * along[1]) >=
        WARD_GATE.width / 2 + (t.radius ?? 3.5) ||
      Math.abs((t.point[0] - best.at[0]) * inward[0] + (t.point[1] - best.at[1]) * inward[1]) > (t.radius ?? 3.5)
  );
  plan.defensiveGates.push({ kind: "simple_gate", innerGate: best.at });
  const w = WARD_GATE.clearWidth / 2,
    passage: Point[] = [
      [best.at[0] - along[0] * w, best.at[1] - along[1] * w],
      [best.at[0] + along[0] * w, best.at[1] + along[1] * w],
      [
        best.at[0] + along[0] * w + inward[0] * WARD_GATE.clearDepth,
        best.at[1] + along[1] * w + inward[1] * WARD_GATE.clearDepth
      ],
      [
        best.at[0] - along[0] * w + inward[0] * WARD_GATE.clearDepth,
        best.at[1] - along[1] * w + inward[1] * WARD_GATE.clearDepth
      ]
    ];
  return { at: best.at, passage };
}

/** The castle's gate passage: the CE's castle gate (`buildVectorFeature`). */
const GATE_WIDTH_METERS = 4.5;

/**
 * Towers flanking the gate (a twin-drum gatehouse) stand either side of its passage, on the curtain, clear of it: the
 * style drew them 5.5 m either side of the gate whatever their size, so a 4.8 m drum covered half the passage. A
 * flanking tower that then meets a corner tower gives way to it (the corner holds the gate's flank).
 */
function flankGate(plan: FortressPlan, ring: Point[], gatePoint: Point) {
  const inner = plan.ramparts.find(r => r.kind === "inner_wall")?.polygon ?? [],
    corner = (p: Point) => [...ring, ...inner].some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6),
    // The curtain's direction at the gate: its nearest side.
    side = ring
      .map((a, i) => ({ a, b: ring[(i + 1) % ring.length] }))
      .sort((p, q) => distanceToSegment(gatePoint, p.a, p.b) - distanceToSegment(gatePoint, q.a, q.b))[0],
    length = Math.hypot(side.b[0] - side.a[0], side.b[1] - side.a[1]) || 1,
    along: Point = [(side.b[0] - side.a[0]) / length, (side.b[1] - side.a[1]) / length],
    flankers = plan.towers.filter(
      t => !corner(t.point) && !t.polygon && Math.hypot(t.point[0] - gatePoint[0], t.point[1] - gatePoint[1]) < 10
    );
  for (const tower of flankers) {
    const r = tower.radius ?? 3.5,
      sign = (tower.point[0] - gatePoint[0]) * along[0] + (tower.point[1] - gatePoint[1]) * along[1] >= 0 ? 1 : -1,
      reach = GATE_WIDTH_METERS / 2 + r + 0.3;
    tower.point = [gatePoint[0] + along[0] * reach * sign, gatePoint[1] + along[1] * reach * sign];
  }
  plan.towers = plan.towers.filter(
    t =>
      !flankers.includes(t) ||
      !plan.towers.some(
        o =>
          o !== t &&
          corner(o.point) &&
          Math.hypot(o.point[0] - t.point[0], o.point[1] - t.point[1]) < (o.radius ?? 3.5) + (t.radius ?? 3.5)
      )
  );
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    d = dx * dx + dy * dy,
    t = d ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d)) : 0;
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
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
    move = (p: Point): Point => [to[0] + (p[0] - c[0]) * scale, to[1] + (p[1] - c[1]) * scale];
  moveMotte(plan, c, radius, move);
}

/** Moves the motte about `c` with all that stands on it: its summit palisade, cross palisade, tower and ramp. */
function moveMotte(plan: FortressPlan, c: Point, radius: number, move: (p: Point) => Point) {
  const mound = plan.ramparts.find(r => r.kind === "motte_slope"),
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
