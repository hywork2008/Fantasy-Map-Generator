/** Choosing and reserving the ground of a castle. */

import { pointInPolygon, segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { CASTLE_SITE_ID } from "./castleIds";
import { resolveCastleSiteTerrain } from "./castlePlacementMode";
import {
  CASTLE_SIZES,
  type CastleSize,
  castleCurtainInset,
  castleStyleOf,
  garrisonCastleSize,
  TARGET_AREA,
  vectorCastleProfile
} from "./castleProfile";
import { roundedOffsetRing, square } from "./castleRings";
import { castleTiersFromEarthworks } from "./castleTiers";
import { FORT_APPROACH_SPECS, resolveFortApproachMode } from "./fortApproach";
import { buildFortCurtainPolygon, fortAreaFallbackSequence, resolveFortCurtainPlan } from "./fortCurtain";
import { joinedLand } from "./joinedLand";

/**
 * Irregular cliff-top or ridge-hugging castle precinct (Guaita / Hohenwerfen / Hohenzollern / Bamburgh style):
 * - `ridge`: elongated 6-sided rocky spur/ridge polygon.
 * - `crown`: irregular 5-to-7-sided hilltop crown polygon.
 * - `contour`: 7-sided polygon sampled along an existing natural hill's contour.
 * Scaled so its area matches `targetArea` and kept convex/simple so `offsetRing` and `fitVectorCastlePlan` fit cleanly.
 */
export function terrainCastlePolygon(
  center: Point,
  targetArea: number,
  angle: number,
  seed: string,
  kind: "ridge" | "crown" | "contour",
  height?: (p: Point) => number
): VectorPolygon {
  const rng = makeRng(`${seed}:castle:shape`);
  const baseRadius = Math.sqrt(targetArea / Math.PI);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  let local: Point[];
  if (kind === "ridge") {
    const aspect = 1.55 + rng() * 0.45;
    const rx = baseRadius * Math.sqrt(aspect),
      ry = baseRadius / Math.sqrt(aspect);
    const jitter = () => 0.92 + rng() * 0.16;
    // 6-sided spindle/spur outline: long flanks along the ridge, tapered prow and stern.
    local = [
      [rx * jitter(), 0],
      [rx * 0.45 * jitter(), ry * 0.95 * jitter()],
      [-rx * 0.45 * jitter(), ry * 0.92 * jitter()],
      [-rx * jitter(), 0],
      [-rx * 0.45 * jitter(), -ry * 0.92 * jitter()],
      [rx * 0.45 * jitter(), -ry * 0.95 * jitter()]
    ];
  } else if (kind === "contour" && height) {
    const n = 7;
    const summit = height(center);
    const drop = 4.5;
    local = Array.from({ length: n }, (_, i) => {
      const a = (i * Math.PI * 2) / n;
      let r = baseRadius * 0.7;
      for (let probe = baseRadius * 0.7; probe <= baseRadius * 1.45; probe += 5) {
        const wx = center[0] + Math.cos(angle + a) * probe,
          wy = center[1] + Math.sin(angle + a) * probe;
        if (summit - height([wx, wy]) > drop) break;
        r = probe;
      }
      return [Math.cos(a) * r, Math.sin(a) * r] as Point;
    });
  } else {
    const n = 5 + Math.floor(rng() * 3); // 5, 6, or 7 sides
    local = Array.from({ length: n }, (_, i) => {
      const a = (i * Math.PI * 2) / n + (rng() - 0.5) * 0.16;
      const r = baseRadius * (0.86 + rng() * 0.28);
      return [Math.cos(a) * r, Math.sin(a) * r] as Point;
    });
  }
  const rawArea = Math.abs(regionArea({ outer: local, holes: [] }));
  const scale = rawArea > 1e-3 ? Math.sqrt(targetArea / rawArea) : 1;
  const outer = local.map(
    ([x, y]) => [center[0] + (x * c - y * s) * scale, center[1] + (x * s + y * c) * scale] as Point
  );
  return { outer, holes: [] };
}

/** How far beyond its own half side a castle beside a settlement's centre stands from the centre, at most. */
const BESIDE_REACH_METERS = 100;

/**
 * Reserve the castle precinct before the streets are routed, by the mesh editor's siting rules on the site
 * instead of its cells: size by the town radius (small at 120 m or less, else standard, stepping down when it
 * does not fit), position on the edge in 85% of towns and central otherwise, backed away from the approach roads
 * (the land front), inside the town wall and clear of water, roads, walls and the civic precinct. A detached
 * castle outside the town is not sited: the meshless site holds the town alone.
 */
export function reserveVectorCastle(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  /** Sites an earlier pass found cutting an approach off from the centre (`generateVectorSkeleton`). */
  avoid: VectorPolygon[] = [],
  /** `dryRun` only rates the best site on relief (`score`), reserving nothing: a castle apart is weighed against it. */
  options: {
    dryRun?: boolean;
    score?: (score: number) => void;
    why?: (reason: string) => void;
    preferInterior?: boolean;
    /** The town's edge first, for a town whose main roads and centre come before its castle. */
    preferEdge?: boolean;
    /** Receives the ground round a fort's precinct the streets laid later keep off: its gate's approach reserve. */
    approachKeepOut?: (keepOut: VectorPolygon) => void;
  } = {}
): boolean {
  const castle = settings.castle;
  if (!castle || !doc.site) return false;
  const sited = castleSiting(doc, settings),
    { hub, radius, sizes, angles } = sited,
    positions = options.preferInterior
      ? ["central", "edge"]
      : options.preferEdge
        ? ["edge", "central"]
        : sited.positions;
  const roads = Object.values(doc.paths).filter(p => p.role === "road"),
    walls = Object.values(doc.paths).filter(p => p.role === "wall"),
    outerWall = walls
      .map(w => samplePath(w).map(s => s.point))
      .sort((a, b) => Math.abs(regionArea({ outer: b, holes: [] })) - Math.abs(regionArea({ outer: a, holes: [] })))[0],
    blocked = [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...walls.map(pathSurface),
      ...roads.map(pathSurface),
      ...Object.values(doc.regions).filter(r => r.kind === "reservation")
    ];
  const fits = (site: VectorPolygon) =>
    !site.outer.some(p => !containsRegion(doc.site!.domain, p)) &&
    !(outerWall && site.outer.some(p => !pointInPolygon(p, outerWall))) &&
    !regionsOverlap([site], blocked, 1e-5) &&
    !regionsOverlap([site], avoid, 1e-5);
  const candidates = (position: string, sz: CastleSize) => {
    const side = Math.sqrt(TARGET_AREA[sz]),
      reaches =
        position === "edge"
          ? Array.from({ length: 12 }, (_, i) => radius - side * 0.75 - i * radius * 0.04)
          : Array.from({ length: 6 }, (_, i) => side * 0.6 + i * radius * 0.04);
    return reaches.flatMap(reach =>
      reach < side * 0.5
        ? []
        : angles.map(angle => ({
            side,
            site: square([hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach], side, angle)
          }))
    );
  };
  const fitsLandform = (site: VectorPolygon, footClearance: number) => {
    let footRing = roundedOffsetRing(site.outer, footClearance);
    if (footRing.length < 3 || !simpleContour(footRing, true)) {
      try {
        footRing = offsetRing(site.outer, footClearance);
      } catch {
        return false;
      }
    }
    const footPoly: VectorPolygon = { outer: footRing, holes: [] };
    if (regionsOverlap([footPoly], blocked, 1e-5) || regionsOverlap([footPoly], avoid, 1e-5)) return false;
    const hubMargin = footClearance + settings.roadWidthMeters / 2 + settings.clearanceMeters + 4;
    let hubRing = roundedOffsetRing(site.outer, hubMargin);
    if (hubRing.length < 3 || !simpleContour(hubRing, true)) {
      try {
        hubRing = offsetRing(site.outer, hubMargin);
      } catch {
        return false;
      }
    }
    return !pointInPolygon(hub, hubRing);
  };
  const plannedTerrain = resolveCastleSiteTerrain(doc, settings, "interior", {
    isMotte: castleStyleOf(castle.style, doc).style === "motte-bailey",
    hasExistingProminentHill: false
  });
  const water = allVectorWater(doc);
  const hasBridges = Object.keys(doc.connections.bridges).length > 0;
  const sameBankAsHub = (pt: Point) => {
    if (!water.length || hasBridges) return true;
    if (containsRegion(water, pt)) return false;
    return !water.some(w =>
      [w.outer, ...w.holes].some(r => r.some((a, i) => segmentsIntersect(hub, pt, a, r[(i + 1) % r.length])))
    );
  };
  if (settings.settlement === "fort") {
    const castleStyle = vectorCastleProfile(doc, settings, false).profile.style;
    const motte = castleStyle === "motte-bailey";
    const nonRiverWater = (doc.site.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons);
    const height = doc.environment?.relief ? vectorTerrain(doc).heightAt : undefined;
    const targetAreas =
      castle.size !== "auto"
        ? [TARGET_AREA[castle.size]]
        : fortAreaFallbackSequence(
            resolveFortCurtainPlan({
              seed: settings.seed,
              garrison: castle.garrison ?? 100,
              terrain: plannedTerrain,
              historicalPeriod: doc.context.historicalPeriod,
              castleStyle,
              moat: !!castle.moat,
              hasExistingRelief: !!doc.environment?.relief
            }).targetPrecinctAreaM2
          );
    const fortPlan = resolveFortCurtainPlan({
      seed: settings.seed,
      garrison: castle.garrison ?? 100,
      terrain: plannedTerrain,
      historicalPeriod: doc.context.historicalPeriod,
      castleStyle,
      moat: !!castle.moat,
      hasExistingRelief: !!doc.environment?.relief,
      explicitPrecinctAreaM2: castle.size !== "auto" ? TARGET_AREA[castle.size] : undefined
    });
    const clearOfNonRiverWater = (site: VectorPolygon, clearanceMeters = 2) => {
      if (!nonRiverWater.length) return true;
      const expanded = roundedOffsetRing(site.outer, clearanceMeters);
      const ring = expanded.length >= 3 && simpleContour(expanded, true) ? expanded : site.outer;
      return !regionsOverlap([{ outer: ring, holes: [] }], nonRiverWater, 1e-5);
    };
    const makeFortSite = (center: Point, areaM2: number, angle: number) =>
      buildFortCurtainPolygon(center, areaM2, angle, settings.seed, fortPlan.shapeKind, {
        insetMeters: castleCurtainInset(doc, settings, false, square(center, Math.sqrt(areaM2), angle).outer),
        bastioned: castleStyle === "bastion-citadel",
        height,
        hugTerrain: fortPlan.mode === "terrain-hugging"
      });
    const hubClearOf = (site: VectorPolygon, margin: number) => {
      let ring = roundedOffsetRing(site.outer, margin);
      if (ring.length < 3 || !simpleContour(ring, true)) {
        try {
          ring = offsetRing(site.outer, margin);
        } catch {
          return !pointInPolygon(hub, site.outer);
        }
      }
      return !pointInPolygon(hub, ring);
    };
    const commitFort = (site: VectorPolygon, scoreValue: number | undefined, roadGap: number) => {
      if (!options.dryRun) {
        doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...site };
        // The streets laid after the castle keep off its approach ground too, as the roads it was sited by do.
        const keepOut = roadGap > 0 ? keepOutRing(site, roadGap - 1) : undefined;
        if (keepOut) options.approachKeepOut?.({ outer: keepOut, holes: [] });
      }
      if (scoreValue !== undefined) options.score?.(scoreValue);
      return true;
    };
    /** The best of the sites found, each rated once. */
    const bestScored = (matches: { side: number; site: VectorPolygon }[], at: (p: Point) => number) =>
      matches
        .map(m => ({ site: m.site, score: siteScore(m.site.outer, m.side, at, motte, at(hub)) }))
        .reduce((a, b) => (b.score > a.score ? b : a));
    // The gate's approach takes its own ground before the gate (design doc 1 §4.1.1): the roads keep off the precinct
    // by the approach reserve's depth, so the ditch, bridge and barbican its mode calls for find room. A fort's site has
    // room to spare; only where no site keeps that far is the reserve given up.
    const plannedApproach = resolveFortApproachMode({
      explicit: castle.approachMode,
      terrain: plannedTerrain,
      isFort: true,
      isMotte: motte,
      hasMoat: !!castle.moat,
      seed: settings.seed
    });
    const approachGap = plannedApproach ? FORT_APPROACH_SPECS[plannedApproach].reserveDepthMeters + 2 : 0;
    const roadGaps = approachGap > 0 ? [approachGap, 0] : [0];
    const roadSegments = roads.flatMap(road => {
      const pts = samplePath(road).map(q => q.point),
        halfWidth = Math.max(road.width.leftMeters, road.width.rightMeters);
      return pts.slice(1).map((b, k) => ({ a: pts[k], b, halfWidth }));
    });
    const keepOutRing = (site: VectorPolygon, meters: number) => {
      const rounded = roundedOffsetRing(site.outer, meters);
      if (rounded.length >= 3 && simpleContour(rounded, true)) return rounded;
      try {
        return offsetRing(site.outer, meters);
      } catch {
        return undefined;
      }
    };
    const roadGapOk = (site: VectorPolygon, gap: number) => {
      if (gap <= 0) return true;
      // The meeting of the roads stays outside the approach ground, or the streets could not reach it.
      const hubRing = keepOutRing(site, gap + settings.roadWidthMeters / 2 + settings.clearanceMeters);
      if (!hubRing || pointInPolygon(hub, hubRing)) return false;
      const ring = site.outer,
        xs = ring.map(p => p[0]),
        ys = ring.map(p => p[1]),
        x0 = Math.min(...xs),
        x1 = Math.max(...xs),
        y0 = Math.min(...ys),
        y1 = Math.max(...ys);
      for (const { a, b, halfWidth } of roadSegments) {
        const reach = gap + halfWidth;
        if (
          Math.max(a[0], b[0]) < x0 - reach ||
          Math.min(a[0], b[0]) > x1 + reach ||
          Math.max(a[1], b[1]) < y0 - reach ||
          Math.min(a[1], b[1]) > y1 + reach
        )
          continue;
        if (pointInPolygon(a, ring) || ring.some(p => pointSegmentDistance(p, a, b) < reach)) return false;
        for (let i = 0; i < ring.length; i++) {
          const c = ring[i],
            d = ring[(i + 1) % ring.length];
          if (
            segmentsIntersect(a, b, c, d) ||
            pointSegmentDistance(a, c, d) < reach ||
            pointSegmentDistance(b, c, d) < reach
          )
            return false;
        }
      }
      return true;
    };

    const hubMargin = settings.roadWidthMeters / 2 + settings.clearanceMeters + 2;
    // Try full target area across radial domain/outer sweep before shrinking `areaM2`.
    for (const areaM2 of targetAreas) {
      const side = Math.sqrt(areaM2);
      for (const minRoadGap of roadGaps) {
        if (plannedTerrain !== "natural") {
          for (const footClearance of [30, 22, 14]) {
            const minR = side * 0.5 + footClearance + 8;
            const maxR = radius - side * 0.45;
            if (maxR >= minR) {
              const domainMatches: { side: number; site: VectorPolygon }[] = [];
              for (let reach = minR; reach <= maxR + 1e-6; reach += 12) {
                for (const angle of angles) {
                  const site = makeFortSite(
                    [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach],
                    areaM2,
                    angle
                  );
                  if (
                    fits(site) &&
                    clearOfNonRiverWater(site) &&
                    fitsLandform(site, footClearance) &&
                    roadGapOk(site, minRoadGap)
                  ) {
                    if (!height) return commitFort(site, undefined, minRoadGap);
                    domainMatches.push({ side, site });
                  }
                }
              }
              if (domainMatches.length && height) {
                const best = bestScored(domainMatches, height);
                return commitFort(best.site, best.score, minRoadGap);
              }
            }

            if (!walls.length) {
              const mapHalf = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2 - footClearance - 16;
              const outerMinReach = side * 0.5 + footClearance + 10;
              const outerMaxReach = Math.min(mapHalf - side * 0.6, Math.max(radius, side) + footClearance + 140);
              if (outerMaxReach >= outerMinReach) {
                let bestOuter: { site: VectorPolygon; score: number } | undefined;
                for (let reach = outerMinReach; reach <= outerMaxReach + 1e-6; reach += 12) {
                  for (const angle of angles) {
                    const center: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach];
                    const site = makeFortSite(center, areaM2, angle);
                    if (site.outer.some(p => Math.abs(p[0]) > mapHalf || Math.abs(p[1]) > mapHalf)) continue;
                    if (!sameBankAsHub(center) || !clearOfNonRiverWater(site)) continue;
                    if (!fitsLandform(site, footClearance) || !roadGapOk(site, minRoadGap)) continue;
                    if (!height) return commitFort(site, undefined, minRoadGap);
                    const score =
                      siteScore(site.outer, side, height, motte, height(hub)) - (reach - outerMinReach) * 0.05;
                    if (!bestOuter || score > bestOuter.score) bestOuter = { site, score };
                  }
                }
                if (bestOuter) return commitFort(bestOuter.site, bestOuter.score, minRoadGap);
              }
            }
          }
        } else {
          const reaches = [
            ...Array.from({ length: 12 }, (_, i) => radius - side * 0.75 - i * radius * 0.04),
            ...Array.from({ length: 6 }, (_, i) => side * 0.6 + i * radius * 0.04)
          ].filter((r, i, arr) => r >= side * 0.5 && arr.indexOf(r) === i);
          const domainMatches: { side: number; site: VectorPolygon }[] = [];
          for (const reach of reaches) {
            for (const angle of angles) {
              const site = makeFortSite(
                [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach],
                areaM2,
                angle
              );
              if (
                fits(site) &&
                clearOfNonRiverWater(site) &&
                hubClearOf(site, hubMargin) &&
                roadGapOk(site, minRoadGap)
              ) {
                if (!height) return commitFort(site, undefined, minRoadGap);
                domainMatches.push({ side, site });
              }
            }
          }
          if (domainMatches.length && height) {
            const best = bestScored(domainMatches, height);
            return commitFort(best.site, best.score, minRoadGap);
          }

          if (!walls.length) {
            const mapHalf = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2 - 20;
            const minReach = side * 0.55;
            const maxReach = Math.min(mapHalf - side * 0.6, Math.max(radius, side) + 140);
            if (maxReach >= minReach) {
              let bestOuter: { site: VectorPolygon; score: number } | undefined;
              for (let reach = minReach; reach <= maxReach + 1e-6; reach += 12) {
                for (const angle of angles) {
                  const center: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach];
                  const site = makeFortSite(center, areaM2, angle);
                  if (site.outer.some(p => Math.abs(p[0]) > mapHalf || Math.abs(p[1]) > mapHalf)) continue;
                  if (!sameBankAsHub(center) || !clearOfNonRiverWater(site) || !hubClearOf(site, hubMargin)) continue;
                  if (regionsOverlap([site], blocked, 1e-5) || regionsOverlap([site], avoid, 1e-5)) continue;
                  if (!roadGapOk(site, minRoadGap)) continue;
                  if (!height) return commitFort(site, undefined, minRoadGap);
                  const score = siteScore(site.outer, side, height, motte, height(hub)) - (reach - minReach) * 0.05;
                  if (!bestOuter || score > bestOuter.score) bestOuter = { site, score };
                }
              }
              if (bestOuter) return commitFort(bestOuter.site, bestOuter.score, minRoadGap);
            }
          }
        }
      }
    }
  }
  if (plannedTerrain !== "natural") {
    const height = doc.environment?.relief ? vectorTerrain(doc).heightAt : undefined;
    const motte = castleStyleOf(castle.style, doc).style === "motte-bailey";
    for (const footClearance of [30, 22, 14]) {
      // Try inside the site domain first, with enough clearance from hub and approach roads for the hill foot.
      const domainPositions = !walls.length ? ["edge", "central"] : [...new Set(positions)];
      for (const sz of sizes) {
        const side = Math.sqrt(TARGET_AREA[sz]);
        const domainCandidates: { side: number; site: VectorPolygon }[] = [];
        for (const position of domainPositions) {
          domainCandidates.push(...candidates(position, sz));
          if (!walls.length) {
            const minR = side * 0.5 + footClearance + 8;
            const maxR = Math.max(radius - side * 0.55, minR);
            for (let reach = minR; reach <= maxR + 1e-6; reach += 12) {
              for (const angle of angles) {
                domainCandidates.push({
                  side,
                  site: square([hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach], side, angle)
                });
              }
            }
          }
        }
        const matching = domainCandidates.filter(c => fits(c.site) && fitsLandform(c.site, footClearance));
        if (matching.length) {
          const picked = height
            ? matching.sort(
                (a, b) =>
                  siteScore(b.site.outer, b.side, height, motte, height(hub)) -
                  siteScore(a.site.outer, a.side, height, motte, height(hub))
              )[0]
            : matching[0];
          if (!options.dryRun)
            doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...picked.site };
          if (height) options.score?.(siteScore(picked.site.outer, picked.side, height, motte, height(hub)));
          return true;
        }
      }
      // For unwalled settlements (e.g. small forts where the site disc is smaller than hill + camp),
      // place the castle + hill foot on clear open land outside the site centre within the map frame.
      if (!walls.length) {
        const mapHalf = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2 - footClearance - 16;
        for (const sz of sizes) {
          const side = Math.sqrt(TARGET_AREA[sz]);
          const minReach = side * 0.5 + footClearance + 10;
          const maxReach = Math.min(mapHalf - side * 0.6, Math.max(radius, side) + footClearance + 140);
          if (maxReach < minReach) continue;
          let bestOuter: { site: VectorPolygon; score: number } | undefined;
          for (let reach = minReach; reach <= maxReach + 1e-6; reach += 12) {
            for (const angle of angles) {
              const center: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach];
              const site = square(center, side, angle);
              if (site.outer.some(p => Math.abs(p[0]) > mapHalf || Math.abs(p[1]) > mapHalf)) continue;
              if (!sameBankAsHub(center)) continue;
              if (!fitsLandform(site, footClearance)) continue;
              if (!height) {
                if (!options.dryRun) doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...site };
                return true;
              }
              const score = siteScore(site.outer, side, height, motte, height(hub)) - (reach - minReach) * 0.05;
              if (!bestOuter || score > bestOuter.score) bestOuter = { site, score };
            }
          }
          if (bestOuter) {
            if (!options.dryRun)
              doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...bestOuter.site };
            options.score?.(bestOuter.score);
            return true;
          }
        }
      }
    }
  }
  const bestReliefSite = () => {
    const height = vectorTerrain(doc).heightAt,
      hubElev = height(hub),
      motte = castleStyleOf(castle.style, doc).style === "motte-bailey";
    let overallBest: { side: number; site: VectorPolygon; score: number; meanElev: number } | undefined;
    for (const sz of sizes) {
      const scored = [...new Set(positions)]
        .flatMap(position => candidates(position, sz))
        .map(c => ({ ...c, score: siteScore(c.site.outer, c.side, height, motte, hubElev) }))
        .sort((a, b) => b.score - a.score);
      const best = scored.find(c => fits(c.site));
      if (!best) continue;
      const meanElev = siteMeanElevation(best.site.outer, height);
      const inverted = motte ? meanElev < hubElev - 2 : meanElev < hubElev;
      if (!inverted) return best;
      if (!overallBest || best.score > overallBest.score) overallBest = { ...best, meanElev };
    }
    return overallBest;
  };
  // On natural relief the castle reads the ground (docs/plan/ce-meshless-natural-relief.md §6.4): a stone castle
  // takes the most prominent site, a motte the low ground; both keep off ground too steep to build its court on.
  /**
   * An unwalled settlement whose own land holds no castle (a roadside village whose roads cross its small centre:
   * docs/analytics/ce-meshless-fmg-20261205.md E, 2026-12-05): the castle stands beside its centre on the open
   * ground between the roads, the land front last, touching the settlement's land, which grows to take it. The
   * smallest castle first, as a village holds; a walled town's castle stays inside its wall.
   */
  const besideSite = () => {
    if (walls.length) return undefined;
    const half = doc.frame.extentMeters / 2;
    for (const sz of [...sizes].reverse()) {
      const side = Math.sqrt(TARGET_AREA[sz]);
      for (let reach = side * 0.6; reach <= side * 0.6 + BESIDE_REACH_METERS; reach += 4)
        for (const angle of angles) {
          const site = square([hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach], side, angle);
          if (site.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10)) continue;
          if (!regionsOverlap([site], doc.site!.domain, 1)) continue;
          if (regionsOverlap([site], blocked, 1e-5) || regionsOverlap([site], avoid, 1e-5)) continue;
          return site;
        }
    }
    return undefined;
  };
  const standBeside = () => {
    const site = besideSite();
    if (!site) return false;
    doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...site };
    doc.site = { ...doc.site!, domain: joinedLand(regionBoolean(doc.site!.domain, [site], "union")) };
    return true;
  };
  if (doc.environment?.relief) {
    const best = bestReliefSite();
    if (!best) {
      if (!options.dryRun && standBeside()) return true;
      options.why?.(misfitReason());
      return false;
    }
    if (!options.dryRun) doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...best.site };
    options.score?.(best.score);
    return true;
  }
  for (const position of positions)
    for (const sz of sizes)
      for (const { site } of candidates(position, sz)) {
        if (!fits(site)) continue;
        doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...site };
        return true;
      }
  if (standBeside()) return true;
  options.why?.(misfitReason());
  return false;

  /**
   * Why no site fitted (docs/analytics/ce-meshless-fmg-20261205.md E): the check that refused the most candidates, each
   * taken in the order `fits` makes them. Run only when none fitted.
   */
  function misfitReason(): string {
    const kinds: [string, VectorPolygon[]][] = [
        ["water", allVectorWater(doc)],
        [
          "reserved",
          [
            ...featureReservations(doc),
            ...vectorOccupiedSites(doc, "reserved"),
            ...Object.values(doc.regions).filter(r => r.kind === "reservation")
          ]
        ],
        ["wall", walls.map(pathSurface)],
        ["road", roads.map(pathSurface)],
        ["avoid", avoid]
      ],
      tally = new Map<string, number>();
    for (const position of [...new Set(positions)])
      for (const sz of sizes)
        for (const { site } of candidates(position, sz)) {
          const reason = site.outer.some(p => !containsRegion(doc.site!.domain, p))
            ? "outside-site"
            : outerWall && site.outer.some(p => !pointInPolygon(p, outerWall))
              ? "outside-wall"
              : (kinds.find(([, regions]) => regionsOverlap([site], regions, 1e-5))?.[0] ?? "other");
          tally.set(reason, (tally.get(reason) ?? 0) + 1);
        }
    return [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "no-candidate";
  }
}

/**
 * The siting the castle's rules share (P4e): the castle's position (edge in 85% of towns when left to the generator),
 * its sizes by the site's radius (stepping down when one does not fit), and the bearings from the centre, those
 * away from the approach roads (the land front) first.
 */
export function castleSiting(doc: VectorCityDocument, settings: VectorGenerationSettings) {
  const castle = settings.castle!,
    hub = doc.site!.center,
    radius = Math.max(...doc.site!.domain.flatMap(d => d.outer.map(p => distance(p, hub)))),
    rng = makeRng(`${settings.seed}:castle:placement`),
    // A castle asked for on the town wall stands on its edge (the mesh editor: never central and integrated).
    drawn = rng() < 0.85 ? "edge" : "central",
    preferred = castle.position !== "auto" ? castle.position : castle.relationship === "integrated" ? "edge" : drawn,
    positions = castle.position === "auto" ? [preferred, preferred === "edge" ? "central" : "edge"] : [preferred],
    size: CastleSize =
      castle.size !== "auto"
        ? castle.size
        : castle.garrison !== undefined
          ? garrisonCastleSize(castle.garrison)
          : radius <= 120
            ? "small"
            : "standard",
    sizes: CastleSize[] = castle.size !== "auto" ? [size] : CASTLE_SIZES.slice(CASTLE_SIZES.indexOf(size));
  // The land front: the mean bearing of the approach roads' outer ends.
  const front = Object.values(doc.paths)
    .filter(p => p.role === "road")
    .reduce<Point>(
      (sum, road) => {
        const points = samplePath(road).map(s => s.point),
          far = distance(points[0], hub) > distance(points.at(-1)!, hub) ? points[0] : points.at(-1)!,
          d = distance(far, hub) || 1;
        return [sum[0] + (far[0] - hub[0]) / d, sum[1] + (far[1] - hub[1]) / d];
      },
      [0, 0]
    );
  const angles = Array.from({ length: 32 }, (_, i) => (i * Math.PI) / 16).sort(
    (a, b) => Math.cos(a) * front[0] + Math.sin(a) * front[1] - (Math.cos(b) * front[0] + Math.sin(b) * front[1])
  );
  return { hub, radius, preferred, positions, sizes, angles };
}

/** The precinct side whose outward normal is nearest `radians`: where a fort's landform faces its gate (§6). */
/** The way up a stronghold's rock (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §8): the course of its ramps. */
/**
 * The ground a castle that blocked the town's streets leaves for the next pass (`CastleBlockedError`): its precinct,
 * or for a stepped castle its tiers below the summit alone (stepped castle §3.2), so the next pass may still stand
 * the castle on its rock's summit, flat.
 */
export function castleSiteToAvoid(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  site: VectorPolygon
): VectorPolygon {
  const tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []);
  if (tiers.length < 2) return site;
  try {
    const summit = roundedOffsetRing(tiers[0].outline, castleCurtainInset(doc, settings, false, tiers[0].outline) + 2),
      below = regionBoolean(
        [site],
        [{ outer: summit.length >= 3 ? summit : tiers[0].outline, holes: [] }],
        "difference"
      );
    return below.reduce((a, b) => (regionArea(b) > regionArea(a) ? b : a), below[0] ?? site);
  } catch {
    return site;
  }
}

/** Above this fall across its court, a castle site is penalised: its bailey or ward would stand on a slope. */
export const CASTLE_SITE_FALL = 0.15;

/** Weight applied to elevation above the town centre when scoring castle sites. */
export const CASTLE_RISE_WEIGHT = 1.2;

/** Mean elevation across a site's centroid and outline vertices. */
export function siteMeanElevation(ring: Point[], height: (p: Point) => number): number {
  const center: Point = [
    ring.reduce((n, p) => n + p[0], 0) / ring.length,
    ring.reduce((n, p) => n + p[1], 0) / ring.length
  ];
  return (height(center) + ring.reduce((sum, p) => sum + height(p), 0)) / (ring.length + 1);
}

/**
 * A castle site on relief (§6.4): its prominence over the ground about it (positive for a hill top or a spur's end),
 * for a stone castle, or its lowness for a motte; less for a court on steep ground. Both penalize sites lower than
 * the town centre so castles do not end up commanded by the town they overlook.
 */
export function siteScore(
  ring: Point[],
  side: number,
  height: (p: Point) => number,
  motte: boolean,
  /** The town centre's ground: on an even slope, where no site stands out, a stone castle takes the upper end. */
  town: number
): number {
  const center: Point = [
      ring.reduce((n, p) => n + p[0], 0) / ring.length,
      ring.reduce((n, p) => n + p[1], 0) / ring.length
    ],
    xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    inside: number[] = [height(center)];
  for (let i = 0; i <= 4; i++)
    for (let j = 0; j <= 4; j++) {
      const p: Point = [minX + ((maxX - minX) * i) / 4, minY + ((maxY - minY) * j) / 4];
      if (pointInPolygon(p, ring)) inside.push(height(p));
    }
  const around = Array.from({ length: 16 }, (_, k) => {
      const angle = (k * Math.PI) / 8,
        reach = side * 0.7 + 40;
      return height([center[0] + Math.cos(angle) * reach, center[1] + Math.sin(angle) * reach]);
    }),
    mean = (values: number[]) => values.reduce((n, v) => n + v, 0) / values.length,
    prominence = mean(inside) - mean(around),
    rise = mean(inside) - town,
    fall = (Math.max(...inside) - Math.min(...inside)) / (side * 0.9),
    steep = Math.max(0, fall - CASTLE_SITE_FALL) * 100,
    heightScore = motte
      ? -prominence + Math.min(0, rise + 2) * 1.5
      : prominence + rise * CASTLE_RISE_WEIGHT + Math.min(0, rise) * 2.0;
  return heightScore - steep;
}
