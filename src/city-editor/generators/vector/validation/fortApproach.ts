/**
 * Checks on a fort's gate approach (docs/plan/ce-meshless-fort-approach-consistency.md §10): the site terrain and
 * approach mode go together (§5.1), the gate faces the approach sector (§6), the bridge meets the gate and the ground
 * (H1–H5, §7) and the barbican closes the way in, is passed through by the road and stands on its own ground (B1–B7,
 * §8); the 2D view draws what the 3D view raises (§9).
 *
 * `checkFortApproach` reads plain geometry, so the rules can be tested on their own; `fortApproachGeometry` reads it
 * from a generated document.
 */
import { nearestOnPolyline, pointInPolygon, segmentSegmentHit, segmentsIntersect } from "@/city-editor/generators/geom";
import { vectorFortApproachPlan } from "@/city-editor/generators/vector/generation/castleApproach";
import { CASTLE_FEATURE_ID, FORT_GATE_BRIDGE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { vectorCastleAssembly } from "@/city-editor/generators/vector/generation/castleKitAssembly";
import { laidCastleSiteTerrain } from "@/city-editor/generators/vector/generation/castleLandform";
import { fortApproachCompatible } from "@/city-editor/generators/vector/generation/fortApproach";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { ResolvedCastleSiteTerrain, ResolvedFortApproachMode } from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

export type FortApproachViolationCode =
  | "approach-incompatible-combination"
  | "approach-gate-off-sector"
  | "approach-bridge-end-level"
  | "approach-bridge-grade"
  | "approach-bridge-pier-shallow"
  | "approach-entry-step"
  | "approach-barbican-gap"
  | "approach-barbican-bypass"
  | "approach-road-misses-passage"
  | "approach-barbican-road-overlap"
  | "approach-barbican-raised"
  | "approach-barbican-skew"
  | "approach-road-along-curtain"
  | "approach-2d3d-mismatch";

export interface FortApproachViolation {
  code: FortApproachViolationCode;
  /** The rule of the design doc: H1–H5, B1–B7, R1, §5.1, §6, §9. */
  rule: string;
  /** The structure it is found on: `bridge`, `barbican:<i>`, `gate`. */
  subject: string;
  at?: Point;
  measured?: number;
  limit?: number;
  detail?: string;
}

/** The thresholds of §6–§9. */
export const FORT_APPROACH_LIMITS = {
  gateSectorDegrees: 20,
  gateSillMeters: 0.1,
  bridgeEndMeters: 0.5,
  bridgeGrade: 0.08,
  pierPenetrationMeters: 2.0,
  entryStepMeters: 0.5,
  barbicanGapMeters: 0.3,
  bypassMarginMeters: 2,
  passageMeters: 0.5,
  exitStraightMeters: 6,
  exitDegrees: 15,
  footRangeMeters: 1.5,
  skirtMeters: 2.5,
  axisDegrees: 10,
  /** R1: the stretch of the approach road from the gate that passes through the gatehouse and along nothing else. */
  gateReachMeters: 8,
  /** R1: the road's edge keeps at least this off the curtain's face; a longer run within it is a road along the wall. */
  curtainClearMeters: 0.5,
  curtainRunMeters: 1,
  drawnShare: 0.6
} as const;

/** §5.1 lives with the generation that keeps to it; the check reads the same table. */
export { fortApproachCompatible };

export interface FortApproachBarbicanInput {
  /** `plan`: the approach plan's outer barbican; `style`: the castle style's barbican before the gate. */
  source: "plan" | "style";
  outline: Point[];
  /** The inner passage first, then the outer. */
  passages: [Point, Point];
  widthMeters: number;
  /** Its floor, in absolute metres. */
  baseMeters: number;
  skirtMeters: number;
}

export interface FortApproachGeometry {
  terrain: ResolvedCastleSiteTerrain;
  mode: ResolvedFortApproachMode;
  hasWetMoat: boolean;
  gatePoint: Point;
  outward: Point;
  /** The gate's sill: the castle court's level. */
  gateLevelMeters: number;
  /** The direction a `cliff-crag` landform's climbable side faces (radians), when it has one. */
  landformApproachRadians?: number;
  groundAt: (point: Point) => number;
  /** What the barbican of a bridge stands against: the ditch or the wet moat, as its centre line and half width. */
  obstacle?: { line: Point[]; halfWidthMeters: number };
  curtain: { line: Point[]; halfWidthMeters: number };
  /** The approach bridge, gate to outer end: its outer end and deck there, and its deck at the gate. */
  bridge?: {
    outer: Point;
    outerMeters: number;
    gateMeters: number;
    widthMeters: number;
    pierFloorMeters: number;
    /** The lowest ground under the span. */
    lowestGroundMeters: number;
  };
  barbicans: FortApproachBarbicanInput[];
  /** The castle's approach road, from the gate outward, and its width. */
  approach: { line: Point[]; widthMeters: number };
  otherRoads: { line: Point[]; widthMeters: number }[];
  /** What the 3D view raises before the gate: outwork outlines and bridge spans. */
  raised3d: { outworks: Point[][]; bridges: { from: Point; to: Point }[] };
  /** What the 2D view draws for the castle (absent: the 2D check is skipped). */
  drawn2d?: VectorPolygon[];
}

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const len = (v: Point) => Math.hypot(v[0], v[1]);
const dist = (a: Point, b: Point) => len(sub(a, b));
const unit = (v: Point): Point => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l];
};
const angleBetween = (a: Point, b: Point) => {
  const ua = unit(a),
    ub = unit(b);
  return (Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1]))) * 180) / Math.PI;
};
const closedRing = (ring: Point[]) => (ring.length && dist(ring[0], ring.at(-1)!) > 1e-9 ? [...ring, ring[0]] : ring);

/** Distance from `p` to the polygon `ring`: 0 inside. */
function pointPolygonDistance(p: Point, ring: Point[]): number {
  if (pointInPolygon(p, ring)) return 0;
  return nearestOnPolyline(p, closedRing(ring)).dist;
}

/** Distance between the polygon `ring` and the polyline `line`: 0 where they touch or cross. */
function polygonPolylineDistance(ring: Point[], line: Point[]): number {
  const edges = closedRing(ring);
  if (line.some(p => pointInPolygon(p, ring))) return 0;
  for (let i = 1; i < line.length; i++)
    for (let j = 1; j < edges.length; j++)
      if (segmentsIntersect(line[i - 1], line[i], edges[j - 1], edges[j])) return 0;
  let best = Infinity;
  for (const p of line) best = Math.min(best, nearestOnPolyline(p, edges).dist);
  for (const p of edges) best = Math.min(best, nearestOnPolyline(p, line).dist);
  return best;
}

/** Points on a lattice of `step` metres inside `ring`. */
function latticeIn(ring: Point[], step: number): Point[] {
  const xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    out: Point[] = [];
  for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step)
    for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step)
      if (pointInPolygon([x, y], ring)) out.push([x, y]);
  return out;
}

/** Station (metres from the line's start) of the point of `line` nearest `p`. */
function stationOf(line: Point[], p: Point): { station: number; dist: number } {
  const hit = nearestOnPolyline(p, line);
  let station = 0;
  for (let i = 1; i <= hit.segIndex; i++) station += dist(line[i - 1], line[i]);
  return {
    station: station + dist(line[hit.segIndex], line[hit.segIndex + 1] ?? line[hit.segIndex]) * hit.t,
    dist: hit.dist
  };
}

/** The segments of `line` between stations `from` and `to`, each with its start station. */
function segmentsBetween(line: Point[], from: number, to: number): { a: Point; b: Point; s: number }[] {
  const out: { a: Point; b: Point; s: number }[] = [];
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const l = dist(line[i - 1], line[i]);
    // A repeated sample has no heading of its own; a segment meeting the range at its end only is not in it.
    if (l > 1e-6 && s + l > from + 0.05 && s < to - 0.05) out.push({ a: line[i - 1], b: line[i], s });
    s += l;
  }
  return out;
}

function segmentPolygonDistance(a: Point, b: Point, ring: Point[]): number {
  return polygonPolylineDistance(ring, [a, b]);
}

export function checkFortApproach(g: FortApproachGeometry): FortApproachViolation[] {
  const L = FORT_APPROACH_LIMITS,
    out: FortApproachViolation[] = [];

  // §5.1
  if (!fortApproachCompatible(g.terrain, g.mode, g.hasWetMoat))
    out.push({
      code: "approach-incompatible-combination",
      rule: "§5.1",
      subject: "gate",
      detail: `${g.terrain} × ${g.mode}${g.hasWetMoat ? " (wet moat)" : ""}`
    });

  // §6: a crag's climbable side and the gate face the same way.
  if (g.landformApproachRadians !== undefined) {
    const off = angleBetween(g.outward, [Math.cos(g.landformApproachRadians), Math.sin(g.landformApproachRadians)]);
    if (off > L.gateSectorDegrees)
      out.push({
        code: "approach-gate-off-sector",
        rule: "§6",
        subject: "gate",
        at: g.gatePoint,
        measured: off,
        limit: L.gateSectorDegrees
      });
  }

  const planBarbican = g.barbicans.findIndex(b => b.source === "plan");

  // §7: the bridge.
  if (g.bridge) {
    const b = g.bridge;
    const sill = Math.abs(b.gateMeters - g.gateLevelMeters);
    if (sill > L.gateSillMeters)
      out.push({
        code: "approach-bridge-end-level",
        rule: "H1",
        subject: "bridge",
        at: g.gatePoint,
        measured: sill,
        limit: L.gateSillMeters
      });
    const landing = planBarbican >= 0 && dist(g.barbicans[planBarbican].passages[0], b.outer) <= 0.5;
    const outerGround = landing ? g.barbicans[planBarbican].baseMeters : g.groundAt(b.outer);
    const end = Math.abs(b.outerMeters - outerGround);
    if (end > L.bridgeEndMeters)
      out.push({
        code: "approach-bridge-end-level",
        rule: "H2",
        subject: "bridge",
        at: b.outer,
        measured: end,
        limit: L.bridgeEndMeters,
        detail: landing ? "deck to barbican floor" : "deck to ground"
      });
    const run = dist(b.outer, g.gatePoint);
    const grade = run > 1e-6 ? Math.abs(b.gateMeters - b.outerMeters) / run : 0;
    if (grade > L.bridgeGrade)
      out.push({ code: "approach-bridge-grade", rule: "H3", subject: "bridge", measured: grade, limit: L.bridgeGrade });
    const reach = b.lowestGroundMeters - b.pierFloorMeters;
    if (reach < L.pierPenetrationMeters - 0.05)
      out.push({
        code: "approach-bridge-pier-shallow",
        rule: "H4",
        subject: "bridge",
        measured: reach,
        limit: L.pierPenetrationMeters
      });
  } else if (!g.barbicans.length) {
    // No bridge or barbican: the road meets the gate's sill at the gate.
    const out1: Point = [g.gatePoint[0] + unit(g.outward)[0] * 1.5, g.gatePoint[1] + unit(g.outward)[1] * 1.5];
    const step = Math.abs(g.groundAt(out1) - g.gateLevelMeters);
    if (step > L.entryStepMeters)
      out.push({
        code: "approach-entry-step",
        rule: "H5",
        subject: "gate",
        at: g.gatePoint,
        measured: step,
        limit: L.entryStepMeters
      });
  }

  // §8: the barbicans.
  const approachLine = g.approach.line,
    half = g.approach.widthMeters / 2;
  for (const [i, bar] of g.barbicans.entries()) {
    const subject = `barbican:${i}`,
      [inner, outer] = bar.passages,
      axis = sub(outer, inner);

    // B1: it stands against the ditch's lip (a bridgehead) or the castle's walls.
    const bridgehead = bar.source === "plan" && !!g.bridge && !!g.obstacle;
    const target = bridgehead ? g.obstacle! : g.curtain;
    const gap = Math.max(0, polygonPolylineDistance(bar.outline, target.line) - target.halfWidthMeters);
    if (gap > L.barbicanGapMeters)
      out.push({
        code: "approach-barbican-gap",
        rule: "B1",
        subject,
        at: inner,
        measured: gap,
        limit: L.barbicanGapMeters,
        detail: bridgehead ? "to the ditch's lip" : "to the castle's walls"
      });

    // B2: a bridgehead closes the bridge's outer end: the lip either side of the crossing lies within it.
    if (bridgehead && g.bridge) {
      const hit = nearestOnPolyline(g.bridge.outer, target.line),
        tangent = unit(sub(target.line[hit.segIndex + 1] ?? hit.point, target.line[hit.segIndex])),
        normal: Point = [-tangent[1], tangent[0]],
        side =
          Math.sign((g.bridge.outer[0] - hit.point[0]) * normal[0] + (g.bridge.outer[1] - hit.point[1]) * normal[1]) ||
          1,
        lip: Point = [
          hit.point[0] + normal[0] * side * target.halfWidthMeters,
          hit.point[1] + normal[1] * side * target.halfWidthMeters
        ],
        reach = g.bridge.widthMeters / 2 + L.bypassMarginMeters;
      const open = [1, -1]
        .map(s => pointPolygonDistance([lip[0] + tangent[0] * s * reach, lip[1] + tangent[1] * s * reach], bar.outline))
        .reduce((m, d) => Math.max(m, d), 0);
      if (open > L.barbicanGapMeters)
        out.push({
          code: "approach-barbican-bypass",
          rule: "B2",
          subject,
          at: lip,
          measured: open,
          limit: L.barbicanGapMeters
        });
    }

    // B3: the road passes both passages and crosses the walls only there.
    const misses = bar.passages.map(p => nearestOnPolyline(p, approachLine).dist);
    const crossings: Point[] = [];
    const edges = closedRing(bar.outline);
    for (let k = 1; k < approachLine.length; k++)
      for (let j = 1; j < edges.length; j++) {
        const hit = segmentSegmentHit(approachLine[k - 1], approachLine[k], edges[j - 1], edges[j]);
        if (hit) crossings.push(hit.point);
      }
    const strayCrossing = crossings.find(
      c => Math.min(...bar.passages.map(p => dist(c, p))) > bar.widthMeters / 2 + 0.5
    );
    if (Math.max(...misses) > L.passageMeters || strayCrossing)
      out.push({
        code: "approach-road-misses-passage",
        rule: "B3",
        subject,
        at: strayCrossing ?? (misses[0] > misses[1] ? inner : outer),
        measured: Math.max(...misses),
        limit: L.passageMeters,
        ...(strayCrossing ? { detail: "the road crosses its walls away from the passages" } : {})
      });

    // B4: the road leaves the outer passage straight on before it turns.
    const sOuter = stationOf(approachLine, outer).station,
      ahead = segmentsBetween(approachLine, sOuter, sOuter + L.exitStraightMeters),
      lineLength = segmentsBetween(approachLine, 0, Infinity).reduce((m, s) => m + dist(s.a, s.b), 0),
      worst = ahead.reduce((m, s) => Math.max(m, angleBetween(sub(s.b, s.a), axis)), 0);
    if (worst > L.exitDegrees || lineLength - sOuter < L.exitStraightMeters - 0.5)
      out.push({
        code: "approach-road-misses-passage",
        rule: "B4",
        subject,
        at: outer,
        measured: worst,
        limit: L.exitDegrees,
        ...(lineLength - sOuter < L.exitStraightMeters - 0.5
          ? { detail: "the approach ends at the outer passage" }
          : {})
      });

    // B5: no road's strip lies on it but its own way through.
    const sInner = stationOf(approachLine, inner).station;
    let overlapAt: Point | undefined;
    for (const s of segmentsBetween(approachLine, 0, Infinity)) {
      const segEnd = s.s + dist(s.a, s.b);
      if (segEnd > sInner - 0.5 && s.s < sOuter + half + 0.5) continue;
      if (segmentPolygonDistance(s.a, s.b, bar.outline) < half - 0.25) overlapAt = s.a;
    }
    for (const road of g.otherRoads) {
      if (overlapAt) break;
      for (let k = 1; k < road.line.length && !overlapAt; k++)
        if (segmentPolygonDistance(road.line[k - 1], road.line[k], bar.outline) < road.widthMeters / 2 - 0.25)
          overlapAt = road.line[k];
    }
    if (overlapAt) out.push({ code: "approach-barbican-road-overlap", rule: "B5", subject, at: overlapAt });

    // B6: it stands on its own ground, not raised on a skirt.
    const heights = [...bar.outline, ...latticeIn(bar.outline, 1)].map(g.groundAt).filter(Number.isFinite);
    const range = heights.length ? Math.max(...heights) - Math.min(...heights) : 0,
      step = Math.abs(bar.baseMeters - g.groundAt(outer));
    if (range > L.footRangeMeters || bar.skirtMeters > L.skirtMeters + 1e-6)
      out.push({
        code: "approach-barbican-raised",
        rule: "B6",
        subject,
        at: outer,
        measured: Math.max(range, bar.skirtMeters),
        limit: L.skirtMeters,
        detail: `foot range ${range.toFixed(2)} m, skirt ${bar.skirtMeters.toFixed(2)} m`
      });
    if (step > L.entryStepMeters)
      out.push({
        code: "approach-entry-step",
        rule: "H5",
        subject,
        at: outer,
        measured: step,
        limit: L.entryStepMeters
      });

    // B7: its axis runs with the road through it.
    const through = segmentsBetween(approachLine, Math.min(sInner, sOuter), Math.max(sInner, sOuter));
    const skew = through.reduce(
      (m, s) => Math.max(m, Math.min(angleBetween(sub(s.b, s.a), axis), angleBetween(sub(s.a, s.b), axis))),
      0
    );
    if (skew > L.axisDegrees)
      out.push({ code: "approach-barbican-skew", rule: "B7", subject, measured: skew, limit: L.axisDegrees });
  }

  // R1: the approach road leaves the gate and keeps off the curtain: it does not run along the wall's foot.
  {
    const curtainLine = closedRing(g.curtain.line),
      reach = g.curtain.halfWidthMeters + half + L.curtainClearMeters;
    let station = 0,
      along = 0,
      first: Point | undefined;
    for (let i = 1; i < approachLine.length; i++) {
      const a = approachLine[i - 1],
        b = approachLine[i],
        l = dist(a, b),
        steps = Math.max(1, Math.ceil(l));
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps,
          p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (station + l * t > L.gateReachMeters && nearestOnPolyline(p, curtainLine).dist < reach) {
          along += l / steps;
          first ??= p;
        }
      }
      station += l;
    }
    if (along > L.curtainRunMeters)
      out.push({
        code: "approach-road-along-curtain",
        rule: "R1",
        subject: "road",
        ...(first ? { at: first } : {}),
        measured: along,
        limit: L.curtainRunMeters
      });
  }

  // §9: the 2D view draws what the 3D view raises.
  if (g.drawn2d) {
    const drawn = g.drawn2d;
    const covered = (p: Point) =>
      drawn.some(poly => pointInPolygon(p, poly.outer) && !poly.holes.some(h => pointInPolygon(p, h)));
    const share = (points: Point[]) => (points.length ? points.filter(covered).length / points.length : 1);
    for (const [i, outline] of g.raised3d.outworks.entries()) {
      const s = share(latticeIn(outline, 1));
      if (s < L.drawnShare)
        out.push({
          code: "approach-2d3d-mismatch",
          rule: "§9",
          subject: `outwork:${i}`,
          at: outline[0],
          measured: s,
          limit: L.drawnShare
        });
    }
    for (const [i, span] of g.raised3d.bridges.entries()) {
      const n = Math.max(2, Math.ceil(dist(span.from, span.to)));
      const points = Array.from(
        { length: n + 1 },
        (_, k): Point => [
          span.from[0] + ((span.to[0] - span.from[0]) * k) / n,
          span.from[1] + ((span.to[1] - span.from[1]) * k) / n
        ]
      );
      const s = share(points);
      if (s < L.drawnShare)
        out.push({
          code: "approach-2d3d-mismatch",
          rule: "§9",
          subject: `bridge:${i}`,
          at: span.from,
          measured: s,
          limit: L.drawnShare
        });
    }
  }
  return out;
}

/** The castle site terrain the generation laid: its landform's variant, measured stronghold relief, else `natural`. */
function laidTerrain(doc: VectorCityDocument): { terrain: ResolvedCastleSiteTerrain; approachRadians?: number } {
  const part = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  if (part?.kind === "castle-landform") {
    return {
      terrain: part.variant,
      ...(part.variant === "cliff-crag" ? { approachRadians: part.approachRadians } : {})
    };
  }
  return { terrain: laidCastleSiteTerrain(doc) };
}

const pathLine = (doc: VectorCityDocument, id: string): Point[] | undefined => {
  const path = doc.paths[id];
  return path ? samplePath(path).map(s => s.point) : undefined;
};

/**
 * The gate approach of a generated fort as `checkFortApproach` reads it. Absent when the castle has no approach plan
 * (no fort, a motte, a castle on the town wall). `drawn2d` is what the 2D view draws for the castle, from the renderer.
 */
export function fortApproachGeometry(
  doc: VectorCityDocument,
  drawn2d?: VectorPolygon[]
): FortApproachGeometry | undefined {
  const plan = vectorFortApproachPlan(doc),
    assembly = vectorCastleAssembly(doc),
    settings = doc.generation?.settings;
  if (!plan || !assembly || !settings?.castle) return undefined;
  const ground = vectorTerrain(doc).heightAt,
    { terrain, approachRadians } = laidTerrain(doc),
    moatId = `${CASTLE_FEATURE_ID}:moat`,
    moat = doc.paths[moatId],
    hasWetMoat = !!settings.castle.moat || !!moat,
    curtainPath = doc.paths[`${CASTLE_FEATURE_ID}:curtain`]!,
    curtain = samplePath(curtainPath).map(s => s.point),
    fromGround = ([x, y]: readonly [number, number]): Point => [x, -y];

  let approach = pathLine(doc, `${CASTLE_FEATURE_ID}:approach`) ?? [];
  if (approach.length > 1 && dist(approach.at(-1)!, plan.gatePoint) < dist(approach[0], plan.gatePoint))
    approach = [...approach].reverse();
  const approachPath = doc.paths[`${CASTLE_FEATURE_ID}:approach`];

  const viaduct = plan.viaduct,
    // The plan's bridge, laid as one of the document's own over the ditch.
    span = vectorTerrain(doc).dryBridges.find(b => b.id === FORT_GATE_BRIDGE_ID);
  let lowest = Infinity;
  if (viaduct)
    for (let k = 0; k <= 12; k++) {
      const p: Point = [
        viaduct.stoneFrom[0] + ((plan.gatePoint[0] - viaduct.stoneFrom[0]) * k) / 12,
        viaduct.stoneFrom[1] + ((plan.gatePoint[1] - viaduct.stoneFrom[1]) * k) / 12
      ];
      lowest = Math.min(lowest, ground(p));
    }

  const obstacle = plan.ditch
    ? { line: plan.ditch.line, halfWidthMeters: plan.ditch.widthMeters / 2 }
    : moat
      ? {
          line: samplePath(moat).map(s => s.point),
          halfWidthMeters: (moat.width.leftMeters + moat.width.rightMeters) / 2
        }
      : undefined;

  const barbicans: FortApproachBarbicanInput[] = [];
  if (plan.outerBarbican) {
    const ob = plan.outerBarbican;
    barbicans.push({
      source: "plan",
      outline: ob.outline,
      passages: ob.passages,
      widthMeters: ob.widthMeters,
      baseMeters: ob.baseMeters,
      skirtMeters: ob.skirtMeters
    });
  } else
    for (const work of assembly.input.outworks)
      barbicans.push({
        source: "style",
        outline: work.outline.map(fromGround),
        passages: [fromGround(work.passages[0]), fromGround(work.passages[1] ?? work.passages[0])],
        widthMeters: work.widthMeters,
        baseMeters: assembly.baseMeters + (work.baseMeters ?? 0),
        skirtMeters: work.skirtMeters ?? 0
      });

  const approachBridgeKinds = new Set(["viaduct", "stone-arch", "drawbridge"]);
  return {
    terrain,
    mode: plan.mode,
    hasWetMoat,
    gatePoint: plan.gatePoint,
    outward: plan.outward,
    gateLevelMeters: assembly.baseMeters,
    ...(approachRadians !== undefined ? { landformApproachRadians: approachRadians } : {}),
    groundAt: ground,
    ...(obstacle ? { obstacle } : {}),
    curtain: {
      line: pathIsClosed(curtainPath) ? closedRing(curtain) : curtain,
      halfWidthMeters: (curtainPath.width.leftMeters + curtainPath.width.rightMeters) / 2
    },
    ...(viaduct
      ? {
          bridge: {
            outer: viaduct.stoneFrom,
            outerMeters: span ? span.deckMeters[0] : viaduct.fromMeters,
            // A drawbridge's leaf lies level from the span to the gate.
            gateMeters: span && !viaduct.drawbridgeFrom ? span.deckMeters[1] : viaduct.toMeters,
            widthMeters: viaduct.widthMeters,
            pierFloorMeters: viaduct.pierFloorMeters,
            lowestGroundMeters: lowest
          }
        }
      : {}),
    barbicans,
    approach: {
      line: approach,
      widthMeters: approachPath ? approachPath.width.leftMeters + approachPath.width.rightMeters : 4
    },
    otherRoads: Object.values(doc.paths)
      .filter(p => p.role === "road" && p.id !== `${CASTLE_FEATURE_ID}:approach`)
      .map(p => ({ line: samplePath(p).map(s => s.point), widthMeters: p.width.leftMeters + p.width.rightMeters })),
    raised3d: {
      outworks: assembly.input.outworks.map(w => w.outline.map(fromGround)),
      bridges: [
        ...(span ? [{ from: span.from, to: span.to }] : []),
        ...(assembly.input.bridges ?? [])
          .filter(b => approachBridgeKinds.has(b.kind ?? ""))
          .map(b => ({ from: fromGround(b.from), to: fromGround(b.to) }))
      ]
    },
    ...(drawn2d ? { drawn2d } : {})
  };
}

/** The checks of §10.1 on a generated fort: empty when it has no gate approach plan. */
export function verifyFortApproach(doc: VectorCityDocument, drawn2d?: VectorPolygon[]): FortApproachViolation[] {
  const geometry = fortApproachGeometry(doc, drawn2d);
  return geometry ? checkFortApproach(geometry) : [];
}
