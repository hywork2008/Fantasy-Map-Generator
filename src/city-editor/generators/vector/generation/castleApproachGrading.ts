/** Grading the ground of the approach and the gate ramp. */

import { pointInPolygon } from "@/city-editor/generators/geom";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { invalidateVectorTerrain, vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { CASTLE_CURTAIN_INSET_METERS, RAMP_LINE_SPARE_METERS } from "./castleProfile";
import { ringDistance } from "./castleRings";
import { castleTierLevelAt } from "./castleTierPlan";
import { castleTiersFromEarthworks } from "./castleTiers";
import { CART_GRADE } from "./reliefRoutes";

/**
 * The castle's ground (the mesh editor's castle ground, P9h-2): a level platform over the precinct's highest ground
 * and the rise asked for, its edge a cliff (a stone face) or an earth slope of 1.5 times the rise and at least 10 m. The
 * castle's road climbs to its gate on an earth ramp at the cart grade, or as steep as the road's length needs. The
 * mesh editor levels the castle's highest cell the same way; on a level site it raises it 12 m.
 */
/**
 * A stepped castle's road up to its gate (stepped castle §7): the tier the gate opens from falls along the approach to
 * the ground before it, an earth ramp, as a flat castle's platform does (`raiseCastlePlatform`).
 */
/** Maximum length of the earth ramp easing a stepped castle's gate tier down to the natural ground before its gate. */
const MAX_STEPPED_GATE_RAMP_METERS = 20;

export function rampCastleGateTier(doc: VectorCityDocument, gatePoint: Point) {
  const relief = doc.environment?.relief,
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  if (!relief || !approach) return;
  const tiers = castleTiersFromEarthworks(relief.earthworks),
    level = castleTierLevelAt(tiers, gatePoint),
    gateTier = tiers.find(t => pointInPolygon(gatePoint, t.outline)) ?? tiers.find(t => t.levelMeters === level);
  if (!gateTier) return;
  const line = samplePath(approach).map(q => q.point),
    ground = vectorTerrain(doc).heightAt,
    length = line.slice(1).reduce((n, p, i) => n + distance(line[i], p), 0);
  // Only ease the immediate threshold in front of the gate onto the natural slope: carrying a platform ramp down a
  // long switchback road would raise a vertical wall-like embankment across the mountain.
  const localPts: Point[] = [line[0]];
  for (let i = 1, walked = 0; i < line.length && walked < MAX_STEPPED_GATE_RAMP_METERS; i++) {
    walked += distance(line[i - 1], line[i]);
    localPts.push(line[i]);
  }
  const localClimb = Math.max(0, level - Math.min(...localPts.map(ground), level));
  if (localClimb < 0.3) return;
  const run = Math.max(
    8,
    Math.min(MAX_STEPPED_GATE_RAMP_METERS, localClimb / CART_GRADE, length - CASTLE_CURTAIN_INSET_METERS)
  );
  const ramp: Point[] = [line[0]];
  for (let i = 1, walked = 0; i < line.length && walked < run + RAMP_LINE_SPARE_METERS; i++) {
    walked += distance(line[i - 1], line[i]);
    ramp.push(line[i]);
  }
  const coarse = simplifyFreehand(ramp, 1);
  relief.earthworks = relief.earthworks.map(w =>
    w.kind === "platform" && w.id === gateTier.id
      ? { ...w, ramp: coarse.length >= 2 ? coarse : ramp, rampRunMeters: run }
      : w
  );
  invalidateVectorTerrain(doc);
}

/** Maximum number of centreline vertices stored on a `road-grade` earthwork. */
const APPROACH_GRADE_MAX_POINTS = 256;

/** Target spacing (m) between vertices of a `road-grade` earthwork along the confirmed approach road. */
const APPROACH_GRADE_STEP_METERS = 8;

/** Full roadbed width (m) and lateral slope blend width (m) of the post-route approach earthwork (redesign §4.3). */
const APPROACH_GRADE_WIDTH_METERS = 5.5;

const APPROACH_GRADE_BANK_METERS = 6;

/**
 * The road below a castle's gate comes down from its floor at this grade, steeper only where the road below falls so
 * much faster that its bank would pass `APPROACH_GATE_MAX_FILL_METERS`.
 */
const APPROACH_GATE_DESCENT_GRADE = 0.3;

/** How far below the gate the roadbed's line is read finely: where its bank stands. */
const APPROACH_GATE_DESCENT_FINE_METERS = 60;

const APPROACH_GATE_DESCENT_STEP_METERS = 2;

/** The most that road is raised over the slope: a tier's retaining wall's height (`TIER_MAX_FILL_METERS`). */
const APPROACH_GATE_MAX_FILL_METERS = 10;

/**
 * Apply minimal cut/fill roadbed grading along the confirmed `feature:castle:approach` polyline alone (redesign §4.3).
 * Never runs on unconfirmed candidate routes, so unused cuts cannot remain on the mountainside.
 */
export function gradeCastleApproach(
  doc: VectorCityDocument,
  /** Outposts' floors the road crosses (scattered castle §5.2): its roadbed is held at their level over them. */
  pins: readonly { outline: Point[]; levelMeters: number }[] = []
): void {
  const relief = doc.environment?.relief,
    feature = doc.environment?.features[CASTLE_FEATURE_ID],
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  if (!relief || !feature || !approach || !strongholdRock(doc)) return;
  const raw = samplePath(approach);
  if (raw.length < 2) return;
  // Start just outside the castle precinct so the roadbed never disturbs the levelled castle court.
  let startIdx = 0;
  while (startIdx < raw.length - 1 && containsRegion([feature.boundary], raw[startIdx].point)) startIdx++;
  const outside = raw.slice(startIdx);
  if (outside.length < 2) return;
  const totalLen = outside[outside.length - 1].distance - outside[0].distance;
  if (totalLen < 4) return;
  const step = Math.max(APPROACH_GRADE_STEP_METERS, totalLen / (APPROACH_GRADE_MAX_POINTS - 1));
  let course: { point: Point; at: number }[] = [{ point: outside[0].point, at: outside[0].distance }];
  let lastDist = outside[0].distance;
  for (let i = 1; i < outside.length - 1; i++) {
    // Finer over the gate's descent, where the roadbed stands on a bank: a chord cut across a bend there would leave
    // the road's edge off its bank.
    const gateDescent = outside[i].distance - raw[0].distance <= APPROACH_GATE_DESCENT_FINE_METERS;
    if (outside[i].distance - lastDist >= (gateDescent ? APPROACH_GATE_DESCENT_STEP_METERS : step)) {
      course.push({ point: outside[i].point, at: outside[i].distance });
      lastDist = outside[i].distance;
    }
  }
  const end = outside[outside.length - 1];
  if (distance(course[course.length - 1].point, end.point) > 0.5) course.push({ point: end.point, at: end.distance });
  if (course.length < 2) return;
  // Over an outpost's floor and a little beyond it the roadbed is read every metre (scattered castle §5.2), so the road
  // stands level on the floor from one end of it to the other rather than across a chord of it.
  // Held within a metre beyond the floor too: the chord from the floor's last point to the next stays on its level.
  const pinOf = (p: Point) =>
    pins.find(f => pointInPolygon(p, f.outline) || ringDistance(p, f.outline) <= PIN_HOLD_BEYOND_METERS);
  if (pins.length) {
    const pointAt = (at: number): Point => {
        let i = 1;
        while (i < outside.length - 1 && outside[i].distance < at) i++;
        const a = outside[i - 1],
          b = outside[i],
          t = b.distance > a.distance ? Math.max(0, Math.min(1, (at - a.distance) / (b.distance - a.distance))) : 0;
        return [a.point[0] + (b.point[0] - a.point[0]) * t, a.point[1] + (b.point[1] - a.point[1]) * t];
      },
      ranges: [number, number][] = [];
    for (let at = course[0].at, lo = NaN, hi = NaN; at <= end.distance + 1e-6; at += 1) {
      const on = !!pinOf(pointAt(at));
      if (on) {
        if (Number.isNaN(lo)) lo = at;
        hi = at;
      }
      if ((!on || at + 1 > end.distance) && !Number.isNaN(lo)) {
        ranges.push([lo - PIN_MARGIN_METERS, hi + PIN_MARGIN_METERS]);
        lo = hi = NaN;
      }
    }
    const within = (at: number) => ranges.some(([a, b]) => at >= a && at <= b);
    course = [
      ...course.filter((c, i) => i === 0 || i === course.length - 1 || !within(c.at)),
      ...ranges.flatMap(([a, b]) => {
        const out: { point: Point; at: number }[] = [];
        for (let at = Math.max(a, course[0].at + 0.5); at <= Math.min(b, end.distance - 0.5); at += 1)
          out.push({ point: pointAt(at), at });
        return out;
      })
    ].sort((a, b) => a.at - b.at);
  }
  const pts = course.map(c => c.point);

  const ground = vectorTerrain(doc).heightAt,
    rawHeights = pts.map(p => ground(p)),
    // Below the gate the road comes down from the gate's floor no steeper than a walk: where the slope falls away
    // faster (a gate ward on its retaining wall, no gate plateau below it, redesign N2) the roadbed is raised on a bank.
    gateLevel = ground(raw[0].point),
    stations = course.map(c => c.at - raw[0].distance),
    // Steeper where the road itself falls faster: the one grade that keeps the bank under its most everywhere.
    descentGrade = Math.max(
      APPROACH_GATE_DESCENT_GRADE,
      ...stations.map((s, i) =>
        s > 0 ? (gateLevel - rawHeights[i] - APPROACH_GATE_MAX_FILL_METERS) / s : APPROACH_GATE_DESCENT_GRADE
      )
    ),
    floor = stations.map((s, i) =>
      Math.min(rawHeights[i] + APPROACH_GATE_MAX_FILL_METERS, gateLevel - descentGrade * s)
    );
  const held = pts.map(p => pinOf(p)?.levelMeters);
  let heights = rawHeights.map((h, i) => held[i] ?? Math.max(h, floor[i]));
  // Gently smooth local terrain bumps along the roadbed while pinning the ends and clamping deviation from the
  // natural surface to ±1.2 m (over the gate's descent, up to it) so smoothing never carves a deep trench across a
  // ridge or slope.
  for (let pass = 0; pass < 2; pass++) {
    const next = heights.slice();
    for (let i = 1; i < heights.length - 1; i++) {
      const smoothed = 0.25 * heights[i - 1] + 0.5 * heights[i] + 0.25 * heights[i + 1];
      next[i] = held[i] ?? Math.max(rawHeights[i] - 1.2, floor[i], Math.min(rawHeights[i] + 1.2, smoothed));
    }
    heights = next;
  }
  const fill = Math.max(0, ...heights.map((h, i) => h - rawHeights[i])),
    r2 = (v: number) => Math.round(v * 100) / 100;
  relief.earthworks.push({
    kind: "road-grade",
    id: `${CASTLE_FEATURE_ID}:approach-grade`,
    ownerId: CASTLE_FEATURE_ID,
    line: pts,
    elevationsMeters: heights.map(r2),
    widthMeters: APPROACH_GRADE_WIDTH_METERS,
    bankWidthMeters: APPROACH_GRADE_BANK_METERS,
    ...(fill > 1.5 ? { maxFillMeters: Math.ceil(fill * 10) / 10 } : {})
  });
  invalidateVectorTerrain(doc);
}

/** Beyond an outpost's floor the roadbed is read as finely as over it, this far (scattered castle §5.2). */
const PIN_MARGIN_METERS = 2;

/** Beyond an outpost's floor the roadbed is still held at its level this far: a point of the fine reading's step. */
const PIN_HOLD_BEYOND_METERS = 1;
