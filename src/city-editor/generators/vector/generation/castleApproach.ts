/** The approach before the castle gate and the levels it joins. */

import { polygonArea } from "@/city-editor/generators/geom";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { laidCastleSiteTerrain } from "./castleLandform";
import { castleCurtainBaseLevel } from "./castleLevels";
import { APPROACH_DITCH_ID, vectorCastleProfile } from "./castleProfile";
import { buildFortApproachPlan, type FortApproachPlan, resolveFortApproachMode } from "./fortApproach";

/** Direction and straight reach of the castle's approach road leaving `gatePoint`, so the barbican aligns with the
 * road's initial leg and ends before the road turns. */
export function castleApproachLeg(
  approach: VectorPath | undefined,
  gatePoint: Point
): { towards: Point; straightMeters: number } | undefined {
  if (!approach) return undefined;
  if (approach.source.kind === "curve" && approach.source.segments.length > 0) {
    const segs = approach.source.segments;
    const first = segs[0],
      last = segs[segs.length - 1];
    const fromStart = distance(first.from, gatePoint) <= distance(last.to, gatePoint);
    const ordered = fromStart
      ? segs.map(s => ({ kind: s.kind, from: s.from, to: s.to }))
      : [...segs].reverse().map(s => ({ kind: s.kind, from: s.to, to: s.from }));
    if (ordered[0].kind === "line") {
      const dx = ordered[0].to[0] - ordered[0].from[0],
        dy = ordered[0].to[1] - ordered[0].from[1],
        len0 = Math.hypot(dx, dy);
      if (len0 > 1e-6) {
        const ux = dx / len0,
          uy = dy / len0;
        let straightMeters = len0;
        for (let i = 1; i < ordered.length && ordered[i].kind === "line"; i++) {
          const sx = ordered[i].to[0] - ordered[i].from[0],
            sy = ordered[i].to[1] - ordered[i].from[1],
            sl = Math.hypot(sx, sy);
          if (sl <= 1e-6) continue;
          if ((sx * ux + sy * uy) / sl < 0.995) break;
          // Straight as the sampled course below counts it: within 0.25 m of the first segment's line, so a barbican
          // laid square along it still has the road through both its passages (B3).
          const across = (q: Point) => Math.abs((q[0] - ordered[0].from[0]) * -uy + (q[1] - ordered[0].from[1]) * ux),
            a0 = across(ordered[i].from),
            a1 = across(ordered[i].to);
          if (a1 > 0.25) {
            if (a1 > a0) straightMeters += (sl * Math.max(0, 0.25 - a0)) / (a1 - a0);
            break;
          }
          straightMeters += sl;
        }
        return { towards: [gatePoint[0] + ux * 10, gatePoint[1] + uy * 10], straightMeters };
      }
    }
  }
  const pts = samplePath(approach).map(s => s.point);
  if (pts.length < 2) return undefined;
  if (distance(pts[pts.length - 1], gatePoint) < distance(pts[0], gatePoint)) pts.reverse();
  const first = pts.find(p => distance(p, gatePoint) >= 0.5);
  if (!first) return undefined;
  const dx = first[0] - gatePoint[0],
    dy = first[1] - gatePoint[1],
    l = Math.hypot(dx, dy);
  if (l <= 1e-6) return undefined;
  const ux = dx / l,
    uy = dy / l;
  let straightMeters = l;
  for (const p of pts) {
    const px = p[0] - gatePoint[0],
      py = p[1] - gatePoint[1],
      along = px * ux + py * uy,
      across = Math.abs(px * -uy + py * ux);
    if (along < 0) continue;
    if (across > 0.25) break;
    if (along > straightMeters) straightMeters = along;
  }
  return { towards: [gatePoint[0] + ux * 10, gatePoint[1] + uy * 10], straightMeters };
}

/** The castle's approach road as points from its gate outward. */
export function castleApproachLineFromGate(approach: VectorPath | undefined, gatePoint: Point): Point[] | undefined {
  if (!approach) return undefined;
  const points = samplePath(approach).map(s => s.point);
  return points.length > 1 && distance(points.at(-1)!, gatePoint) < distance(points[0], gatePoint)
    ? points.reverse()
    : points;
}

/**
 * Plan the fort/castle gate approach corridor, gorge/moat ditch, Corvin-style viaduct + drawbridge, and outer
 * barbican consistently across generation, glacis reservation, road rendering, forest clearing, and 3D assembly
 * (Phase F3, design doc 1 §4.1–§4.3).
 */
export function vectorFortApproachPlan(
  doc: VectorCityDocument,
  settingsOverride?: VectorGenerationSettings
): FortApproachPlan | undefined {
  const settings = settingsOverride ?? doc.generation?.settings;
  const feature = doc.environment?.features[CASTLE_FEATURE_ID];
  const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  const gate = Object.values(doc.connections.gates).find(g => g.wallPathId === curtain?.id);
  if (!settings?.castle || !feature || !curtain || curtain.origin !== "automatic" || !gate || !approach) {
    return undefined;
  }
  const integrated = !pathIsClosed(curtain);
  if (integrated) return undefined;

  const styled = vectorCastleProfile(doc, settings, integrated || settings.castle.placement === "detached");
  const isMotte = styled.profile.style === "motte-bailey";
  const terrain = laidCastleSiteTerrain(doc, settings);
  const hasWetMoat = !!settings.castle.moat || !!doc.paths[`${CASTLE_FEATURE_ID}:moat`];
  const resolved = settings.castle.resolvedApproach;
  if (resolved === "none") return undefined;
  const mode =
    resolved ??
    resolveFortApproachMode({
      explicit: settings.castle.approachMode,
      terrain,
      isFort: settings.settlement === "fort",
      isMotte,
      hasMoat: hasWetMoat,
      seed: settings.seed
    });
  if (!mode) return undefined;

  const gatePoint = evaluateAnchor(curtain, gate.anchor);
  const approachLeg = castleApproachLeg(approach, gatePoint);
  if (!approachLeg) return undefined;
  const outward: Point = [approachLeg.towards[0] - gatePoint[0], approachLeg.towards[1] - gatePoint[1]];
  const approachSamples = samplePath(approach);
  const totalApproachMeters = approachSamples.at(-1)?.distance ?? approachLeg.straightMeters;

  const sampled = samplePath(curtain).map(s => s.point);
  const ring = (distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled).filter(
    (p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6
  );
  if (ring.length < 3) return undefined;

  // Keep approach-platform in `baseRelief` so `groundAt` reads the leveled approach ground, while reading
  // `gateLevelMeters` without approach earthworks so H1 matches `vectorCastleAssembly.baseMeters`.
  const relief = doc.environment?.relief;
  const baseRelief = relief
    ? {
        ...relief,
        earthworks: relief.earthworks.filter(w => w.id !== APPROACH_DITCH_ID)
      }
    : undefined;
  const baseDoc: VectorCityDocument = baseRelief
    ? { ...doc, environment: { ...doc.environment!, relief: baseRelief } }
    : doc;
  const baseTerrain = vectorTerrain(baseDoc);
  const gateLevelMeters = castleCurtainBaseLevel(doc, settings, ring, gatePoint);

  const curtainHalfSpanMeters = Math.sqrt(Math.abs(polygonArea(ring))) / 2 || 25;
  const otherRoadLines = Object.values(doc.paths)
    .filter(p => p.role === "road" && p.id !== `${CASTLE_FEATURE_ID}:approach`)
    .map(p => samplePath(p).map(s => s.point));
  const riverLines = Object.values(doc.paths)
    .filter(p => p.role === "river")
    .map(p => samplePath(p).map(s => s.point));

  return buildFortApproachPlan({
    mode,
    gatePoint,
    outward,
    straightMeters: approachLeg.straightMeters,
    totalApproachMeters,
    gateLevelMeters,
    curtainHalfSpanMeters,
    groundAt: baseTerrain.heightAt,
    hasWetMoat,
    waterPolygons: allVectorWater(doc),
    otherRoadLines,
    approachLine: approachSamples.map(s => s.point),
    riverLines,
    historicalPeriod: doc.context.historicalPeriod,
    seed: settings.seed
  });
}

/** Polygons reserved by the fort gate approach (corridor + gorge/ditch) excluded from forest and settlement. */
export function castleApproachExclusion(doc: VectorCityDocument): VectorPolygon[] {
  return approachReserves(vectorFortApproachPlan(doc));
}

export const approachReserves = (plan: FortApproachPlan | undefined): VectorPolygon[] =>
  plan ? [plan.reserve, ...(plan.ditch ? [plan.ditch.footprint] : [])] : [];

/** Gorge/moat bridge span polygon excluded from ground-draped road ribbons in 3D rendering. */
export function castleApproachBridgeCutout(doc: VectorCityDocument): VectorPolygon | undefined {
  return vectorFortApproachPlan(doc)?.viaduct?.cutout;
}
