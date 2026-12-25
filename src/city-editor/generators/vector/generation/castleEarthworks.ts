/** The platform, motte and ditches raised and dug for a castle. */

import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, segmentsIntersect } from "@/city-editor/generators/geom";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { invalidateVectorTerrain, vectorGroundNow, vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { hasFortStrongholdRelief } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { castleApproachLeg, castleApproachLineFromGate, vectorFortApproachPlan } from "./castleApproach";
import { MOTTE_SUMMIT_SHARE, resolveFortGateWorks } from "./castleAssembly";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { castleCourt, castleCurtainBaseLevel } from "./castleLevels";
import {
  APPROACH_DITCH_ID,
  APPROACH_PLATFORM_ID,
  CASTLE_CURTAIN_INSET_METERS,
  CASTLE_GLACIS_METERS,
  MOTTE_DITCH_DEPTH_METERS,
  MOTTE_DITCH_METERS,
  MOTTE_MAX_METERS,
  MOTTE_MIN_METERS,
  vectorCastleProfile
} from "./castleProfile";
import { densifyLine, disc, rayExit, splitRun } from "./castleRings";
import { buildFortApproachPlatform } from "./fortApproach";
import { CART_GRADE } from "./reliefRoutes";

/** The motte's own ditch: its lip this far beyond the mound's foot (`raiseMotte`). */
const MOTTE_DITCH_LIP_METERS = 6;

/**
 * Where a motte-and-bailey's motte is seated (natural relief §2.2, P9h-2): at the bailey's edge, the side away from
 * the gate, its centre on the curtain or as near it as the ground beyond allows, so its own ditch and the bailey's
 * join in a figure of eight. Its ditch stays within the castle's open ground and clear of the roads, rivers, works
 * and houses beyond the precinct; its summit, where the keep stands, within the precinct. Where nothing fits it stays
 * where the court fitting put it.
 */
export function motteSeat(doc: VectorCityDocument, ring: Point[], gatePoint: Point, integrated: boolean) {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID];
  if (!feature) return undefined;
  const site = feature.boundary.outer;
  let reach: Point[], own: Point[];
  try {
    reach = offsetRing(site, CASTLE_GLACIS_METERS);
    // The precinct and the wall along its edge (a castle on the town wall) are the castle's own.
    own = offsetRing(site, 3);
  } catch {
    return undefined;
  }
  const approach = `${CASTLE_FEATURE_ID}:approach`,
    blocked = [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...Object.values(doc.paths)
        .filter(p => p.id !== approach && !p.id.startsWith(`${CASTLE_FEATURE_ID}:`) && p.role !== "wall")
        .map(pathSurface),
      ...(integrated
        ? []
        : Object.values(doc.paths)
            .filter(p => p.role === "wall" && !p.id.startsWith(`${CASTLE_FEATURE_ID}:`))
            .map(pathSurface))
    ];
  return ({ centre, radius }: { centre: Point; radius: number }): Point | undefined => {
    const away = distance(centre, gatePoint) || 1,
      u: Point = [(centre[0] - gatePoint[0]) / away, (centre[1] - gatePoint[1]) / away],
      exit = rayExit(ring, centre, u);
    if (exit === undefined) return undefined;
    for (let depth = 0; depth < exit; depth += 2) {
      const at: Point = [centre[0] + u[0] * (exit - depth), centre[1] + u[1] * (exit - depth)],
        lip = disc(at, radius + MOTTE_DITCH_LIP_METERS, 24);
      if (!disc(at, radius * 0.6, 12).every(p => containsRegion([feature.boundary], p))) continue;
      if (!lip.every(p => pointInPolygon(p, reach))) continue;
      let beyond: VectorPolygon[];
      try {
        beyond = regionBoolean([{ outer: lip, holes: [] }], [{ outer: own, holes: [] }], "difference");
      } catch {
        continue;
      }
      if (beyond.length && regionsOverlap(beyond, blocked, 1e-5)) continue;
      return at;
    }
    return undefined;
  };
}

/** The mesh editor's castle platform rise on a level site (`DEFAULT_CASTLE_RISE_METERS`); on relief it is none. */
const CASTLE_RISE_METERS = 12;

export function raiseCastlePlatform(doc: VectorCityDocument, settings: VectorGenerationSettings) {
  const ground = settings.castle?.ground,
    feature = doc.environment?.features[CASTLE_FEATURE_ID];
  if (!ground || !feature) return;
  const onRelief = !!doc.environment?.relief?.parts.length,
    rise = settings.castle!.groundRiseMeters ?? (onRelief ? 0 : CASTLE_RISE_METERS);
  if (!(rise > 0) && !onRelief) return;
  const site = feature.boundary.outer,
    top = vectorTerrain(doc).groundRange(site).high;
  let outline: Point[];
  try {
    // A cliff stands just inside the precinct, so its stone face is the precinct's edge.
    outline = offsetRing(site, ground === "cliff" ? -0.5 : 0.5);
  } catch {
    outline = site;
  }
  const run = Math.max(10, rise * 1.5),
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
    ramp = approach ? samplePath(approach).map(q => q.point) : undefined,
    climb = top + rise - Math.min(...(ramp ?? []).map(vectorTerrain(doc).heightAt), top + rise),
    length = ramp ? ramp.slice(1).reduce((n, p, i) => n + distance(ramp[i], p), 0) : 0;
  doc.environment!.relief ??= { version: 1, source: "settings", seed: 0, parts: [], earthworks: [] };
  doc.environment!.relief.earthworks.push({
    kind: "platform",
    id: `${CASTLE_FEATURE_ID}:platform`,
    ownerId: CASTLE_FEATURE_ID,
    outline,
    levelMeters: top + rise,
    edge: ground,
    runMeters: run,
    ...(ramp && ramp.length >= 2
      ? { ramp, rampRunMeters: Math.max(run, Math.min(climb / CART_GRADE, length - CASTLE_CURTAIN_INSET_METERS)) }
      : {})
  });
}

/**
 * The motte of a motte-and-bailey castle as earthworks (docs/plan/ce-meshless-natural-relief.md §2.2, §6.4): a mound
 * with a level summit where the castle plan sets its slope, and its own ditch round its foot. Mottes were mostly under
 * 5 m and rarely over 10 m; this one rises with its size, 5 to 9 m, at the upper end so it reads as a mound. On level ground the relief is made for it.
 */
export function raiseMotte(doc: VectorCityDocument, ramparts: { kind: string; polygon: Point[] }[]) {
  const slope = ramparts.find(r => r.kind === "motte_slope");
  if (!slope || slope.polygon.length < 3) return;
  const center: Point = [
      slope.polygon.reduce((n, p) => n + p[0], 0) / slope.polygon.length,
      slope.polygon.reduce((n, p) => n + p[1], 0) / slope.polygon.length
    ],
    base = Math.min(...slope.polygon.map(p => distance(p, center))),
    summit = base * MOTTE_SUMMIT_SHARE,
    ground = vectorGroundNow(doc),
    ring = (r: number, n: number) =>
      Array.from({ length: n }, (_, i): Point => {
        const a = (i * Math.PI * 2) / n;
        return [center[0] + Math.cos(a) * r, center[1] + Math.sin(a) * r];
      }),
    foot = ring(base, 16).map(ground),
    rise = Math.min(MOTTE_MAX_METERS, Math.max(MOTTE_MIN_METERS, base * 0.5)),
    ditchRadius = base + MOTTE_DITCH_METERS / 2;
  doc.environment ??= { features: {}, hidden: [] };
  doc.environment.relief ??= { version: 1, source: "settings", seed: 0, parts: [], earthworks: [] };
  const relief = doc.environment.relief;
  relief.earthworks = relief.earthworks.filter(w => w.ownerId !== CASTLE_FEATURE_ID);
  relief.earthworks.push(
    {
      kind: "mound",
      id: `${CASTLE_FEATURE_ID}:motte`,
      ownerId: CASTLE_FEATURE_ID,
      center,
      summitRadiusMeters: summit,
      baseRadiusMeters: base,
      summitMeters: Math.max(...foot) + rise
    },
    {
      kind: "ditch",
      id: `${CASTLE_FEATURE_ID}:motte-ditch`,
      ownerId: CASTLE_FEATURE_ID,
      line: ring(ditchRadius, 24),
      closed: true,
      widthMeters: MOTTE_DITCH_METERS,
      floorWidthMeters: 2,
      floorMeters: Math.min(...ring(ditchRadius, 16).map(ground)) - MOTTE_DITCH_DEPTH_METERS
    }
  );
}

/** A bailey's ditch: its line this far inside the precinct's edge, outside the palisade (castle overhaul, 2026-11-27). */
const BAILEY_DITCH = { inset: 4, width: 5, floorWidth: 1.5, depth: 2 };

/** A neck ditch cut across the ridge a castle on a spur is joined by, just outside its precinct. */
const NECK_DITCH = { out: 5, overrun: 6, width: 8, floorWidth: 2, depth: 4 };

/** The approach crosses a ditch on a causeway this wide: the ditch is not dug there. */
const CAUSEWAY_METERS = 5;

/**
 * Ditches cut into the ground about a castle (castle overhaul, 2026-11-27; natural relief §6.4): a motte-and-bailey's
 * bailey ditch outside its palisade, joined to the motte's own; and the neck ditch that cuts a castle apart on a spur
 * from the ridge it stands at the end of, on the side where the ground runs on level or higher. Each leaves a causeway
 * where the castle's road crosses it; a neck ditch that another road would cross is not dug.
 */
export function raiseCastleDitches(
  doc: VectorCityDocument,
  style: string,
  detached: boolean,
  moat: boolean,
  settings?: VectorGenerationSettings
) {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID];
  if (!feature) return;
  let approachPlan = vectorFortApproachPlan(doc, settings);
  if (!doc.environment?.relief && !approachPlan?.ditch) return;
  if (approachPlan?.ditch && !doc.environment?.relief) {
    doc.environment ??= { features: {}, hidden: [] };
    doc.environment.relief = { version: 1, source: "settings", seed: 0, parts: [], earthworks: [] };
  }
  const relief = doc.environment?.relief;
  if (!relief) return;
  const works = relief.earthworks;
  const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  const gate = Object.values(doc.connections.gates).find(g => g.wallPathId === curtain?.id);
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];

  // Add gate-front grading platform on broad stronghold relief (even when combined with a local crag crown,
  // since the underlying broad lattice is sloped beneath `castle-landform.front`).
  if (
    settings?.settlement === "fort" &&
    curtain &&
    pathIsClosed(curtain) &&
    gate &&
    approach &&
    (!relief.parts.some(p => p.kind === "castle-landform") || hasFortStrongholdRelief(doc)) &&
    relief.parts.length > 0
  ) {
    const gatePoint = evaluateAnchor(curtain, gate.anchor);
    const leg = castleApproachLeg(approach, gatePoint);
    if (leg) {
      const outwardRaw: Point = [leg.towards[0] - gatePoint[0], leg.towards[1] - gatePoint[1]];
      const oLen = Math.hypot(outwardRaw[0], outwardRaw[1]) || 1;
      const outward: Point = [outwardRaw[0] / oLen, outwardRaw[1] / oLen];
      const across: Point = [-outward[1], outward[0]];
      const sampledCurtain = samplePath(curtain).map(s => s.point);
      const ring = (
        distance(sampledCurtain[0], sampledCurtain.at(-1)!) < 1e-6 ? sampledCurtain.slice(0, -1) : sampledCurtain
      ).filter((p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6);
      const gateLevelMeters = castleCurtainBaseLevel(doc, settings, ring, gatePoint);

      let styleReach = 0;
      let styleHalfW = 0;
      if (!approachPlan?.viaduct && !approachPlan?.outerBarbican) {
        const styled = vectorCastleProfile(doc, settings, detached);
        const styledPlan = buildFortressPlanOnRing(ring, gatePoint, styled.profile);
        const gw = resolveFortGateWorks(styledPlan, ring, gatePoint, {
          approachTowards: leg.towards,
          approachStraightMeters: leg.straightMeters,
          approachLine: castleApproachLineFromGate(approach, gatePoint),
          precinct: feature.boundary.outer
        });
        const sw = gw.outworks.find(w => w.source === "style");
        if (sw) {
          styleReach = Math.max(
            ...sw.outline.map(p => (p[0] - gatePoint[0]) * outward[0] + (p[1] - gatePoint[1]) * outward[1])
          );
          styleHalfW = Math.max(
            ...sw.outline.map(p => Math.abs((p[0] - gatePoint[0]) * across[0] + (p[1] - gatePoint[1]) * across[1]))
          );
        }
      }
      const otherRoadLines = Object.values(doc.paths)
        .filter(p => p.role === "road" && p.id !== `${CASTLE_FEATURE_ID}:approach`)
        .map(p => samplePath(p).map(s => s.point));
      // A castle on natural ground has its court carried out through the gate: only works beyond it want a floor.
      const wantsFloor =
        !castleCourt(doc) || !!approachPlan?.viaduct || !!approachPlan?.outerBarbican || styleReach > 0;
      const appPlatform =
        wantsFloor &&
        buildFortApproachPlatform({
          id: APPROACH_PLATFORM_ID,
          ownerId: CASTLE_FEATURE_ID,
          gatePoint,
          outward,
          gateLevelMeters,
          plan: approachPlan,
          styleOutworkReachMeters: styleReach,
          styleOutworkHalfWidthMeters: styleHalfW,
          otherRoadLines,
          waterPolygons: allVectorWater(doc),
          groundAt: vectorGroundNow(doc)
        });
      if (appPlatform) {
        works.push(appPlatform);
        invalidateVectorTerrain(doc);
        approachPlan = vectorFortApproachPlan(doc, settings);
      }
    }
  }

  const site = feature.boundary.outer,
    ground = vectorGroundNow(doc),
    course = approach ? samplePath(approach).map(q => q.point) : [],
    /** The line with a causeway left where the castle's road crosses it. */
    causeway = (line: Point[], closed: boolean): Point[][] => {
      const dense = densifyLine(closed ? [...line, line[0]] : line, 2),
        cut = dense.map(p => course.slice(1).some((b, i) => pointSegmentDistance(p, course[i], b) < CAUSEWAY_METERS));
      const runs: Point[][] = [];
      let run: Point[] = [];
      for (let i = 0; i < dense.length; i++) {
        if (cut[i]) {
          if (run.length >= 2) runs.push(run);
          run = [];
        } else run.push(dense[i]);
      }
      if (run.length >= 2) runs.push(run);
      // A closed ring cut once runs on through its seam.
      if (closed && runs.length >= 2 && !cut[0] && !cut.at(-1)) runs[0] = [...runs.pop()!, ...runs[0].slice(1)];
      return runs;
    };
  if (approachPlan?.ditch) {
    works.push({
      kind: "ditch",
      id: APPROACH_DITCH_ID,
      ownerId: CASTLE_FEATURE_ID,
      line: approachPlan.ditch.line,
      closed: false,
      widthMeters: approachPlan.ditch.widthMeters,
      floorWidthMeters: approachPlan.ditch.floorWidthMeters,
      floorMeters: approachPlan.ditch.floorMeters
    });
    invalidateVectorTerrain(doc);
  }
  // A bailey ditch keeps one floor along its run: round a castle on a slope it would be a trench down the hill.
  if (style === "motte-bailey" && !moat && !castleCourt(doc)) {
    let line: Point[];
    try {
      line = offsetRing(site, -BAILEY_DITCH.inset);
    } catch {
      return;
    }
    // A motte at the bailey's edge: its own ditch closes the bailey's there, the two joined in a figure of eight.
    const mound = works.find(w => w.kind === "mound" && w.ownerId === CASTLE_FEATURE_ID),
      motteDitch = mound?.kind === "mound" ? mound.baseRadiusMeters + MOTTE_DITCH_METERS / 2 : 0,
      outsideMotte = (run: Point[]) =>
        mound?.kind === "mound" ? splitRun(run, p => distance(p, mound.center) < motteDitch) : [run];
    causeway(line, true)
      .flatMap(outsideMotte)
      .forEach((run, k) => {
        works.push({
          kind: "ditch",
          id: `${CASTLE_FEATURE_ID}:bailey-ditch:${k}`,
          ownerId: CASTLE_FEATURE_ID,
          line: run,
          closed: false,
          widthMeters: BAILEY_DITCH.width,
          floorWidthMeters: BAILEY_DITCH.floorWidth,
          floorMeters: Math.min(...run.map(ground)) - BAILEY_DITCH.depth
        });
      });
  }
  if (detached && style !== "motte-bailey") {
    const centre: Point = [
        site.reduce((n, p) => n + p[0], 0) / site.length,
        site.reduce((n, p) => n + p[1], 0) / site.length
      ],
      castleGround = Math.max(...site.map(ground)),
      sides = site.map((a, i) => {
        const b = site[(i + 1) % site.length],
          mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          d = distance(mid, centre) || 1,
          out: Point = [(mid[0] - centre[0]) / d, (mid[1] - centre[1]) / d];
        return { a, b, out, beyond: ground([mid[0] + out[0] * 25, mid[1] + out[1] * 25]) };
      }),
      neck = sides.reduce((x, y) => (y.beyond > x.beyond ? y : x));
    // An isolated hill falls away on every side: nothing to cut it from.
    if (neck.beyond < castleGround - 3) return;
    if (approachPlan?.ditch && neck.out[0] * approachPlan.outward[0] + neck.out[1] * approachPlan.outward[1] > 0.5) {
      return;
    }
    const along: Point = [neck.b[0] - neck.a[0], neck.b[1] - neck.a[1]],
      length = Math.hypot(...along) || 1,
      u: Point = [along[0] / length, along[1] / length],
      at = (p: Point, s: number): Point => [
        p[0] + neck.out[0] * NECK_DITCH.out + u[0] * s,
        p[1] + neck.out[1] * NECK_DITCH.out + u[1] * s
      ],
      line = [at(neck.a, -NECK_DITCH.overrun), at(neck.b, NECK_DITCH.overrun)],
      others = Object.values(doc.paths)
        .filter(p => p.role === "road" && p.id !== approach?.id)
        .map(p => samplePath(p).map(q => q.point));
    if (others.some(r => r.slice(1).some((q, i) => segmentsIntersect(line[0], line[1], r[i], q)))) return;
    causeway(line, false).forEach((run, k) => {
      works.push({
        kind: "ditch",
        id: `${CASTLE_FEATURE_ID}:neck-ditch:${k}`,
        ownerId: CASTLE_FEATURE_ID,
        line: run,
        closed: false,
        widthMeters: NECK_DITCH.width,
        floorWidthMeters: NECK_DITCH.floorWidth,
        floorMeters: Math.min(...run.map(ground)) - NECK_DITCH.depth
      });
    });
  }
}
