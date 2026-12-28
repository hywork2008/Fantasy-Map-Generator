/** The site of a castle on high ground away from the town. */

import { pointInPolygon, segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionArea, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { resolveCastleSiteTerrain } from "./castlePlacementMode";
import { castleStyleOf, TARGET_AREA, vectorCastleProfile } from "./castleProfile";
import { square } from "./castleRings";
import {
  CASTLE_RISE_WEIGHT,
  CASTLE_SITE_FALL,
  castleSiting,
  reserveVectorCastle,
  siteScore,
  terrainCastlePolygon
} from "./castleSite";

/** A height apart from the town takes the castle when it stands this much over the ground about it (§4.3, C7). */
const DETACHED_MIN_PROMINENCE_METERS = 10;

/** ...and this much over the town's centre. */
const DETACHED_MIN_RISE_METERS = 5;

/** Without a hill of its own, a height this much over the town's centre (a valley side, the upper slope) commands it. */
const DETACHED_COMMANDING_RISE_METERS = 30;

/** The farthest a castle apart from its town stands, in town radii from its centre. */
const DETACHED_MAX_REACH = 2.5;

const DETACHED_RING_STEP_METERS = 20;

/** How much better (in the score's metres) a height apart must rate than the best site in the town. */
const DETACHED_ADVANTAGE = 5;

/**
 * A castle apart from its town on a height (castle overhaul §4.3, C7): on natural relief, a stone castle takes a hill
 * top or a spur's end outside the town when one stands well over the ground about it and over the town, as castles
 * held the heights over the towns at their feet. Candidates ring the town out to 2.5 of its radius, clear of water,
 * roads, walls and reserved ground, wholly outside the town; the most prominent wins. A motte keeps to the low ground
 * and a fort is its castle, so neither stands apart.
 */
export function detachedVectorCastleSite(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  avoid: VectorPolygon[] = [],
  options: { allowAnyLand?: boolean; onExistingHill?: (existing: boolean) => void } = {}
): VectorPolygon | undefined {
  const castle = settings.castle;
  if (!castle || !doc.site || settings.settlement === "fort") return undefined;
  const isMotte = castleStyleOf(castle.style, doc).style === "motte-bailey";
  const isBastioned = vectorCastleProfile(doc, settings, true).profile.style === "bastion-citadel";
  const allowTerrainShape = !isMotte && !isBastioned;
  const { hub, sizes, angles } = castleSiting(doc, settings),
    wall = doc.paths["auto-wall"],
    town = wall
      ? [{ outer: samplePath(wall).map(s => s.point), holes: [] }]
      : doc.site.domain.map(d => ({ outer: d.outer, holes: d.holes })),
    townRadius = Math.max(...town.flatMap(t => t.outer.map(p => distance(p, hub)))),
    half = doc.frame.extentMeters / 2,
    blocked = [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...Object.values(doc.paths)
        .filter(p => p.role === "road" || p.role === "wall")
        .map(pathSurface),
      ...Object.values(doc.regions).filter(r => r.kind === "reservation")
    ];

  // Pass 1: natural prominent hill on existing relief (castle overhaul §4.3, C7).
  if (doc.environment?.relief && !isMotte && castle.position !== "central") {
    const height = vectorTerrain(doc).heightAt;
    let inTown = -Infinity;
    reserveVectorCastle(doc, settings, avoid, { dryRun: true, score: v => (inTown = v) });
    let best: { site: VectorPolygon; score: number } | undefined;
    for (const sz of sizes) {
      const side = Math.sqrt(TARGET_AREA[sz]);
      for (
        let reach = townRadius + side * 0.8;
        reach <= townRadius * DETACHED_MAX_REACH;
        reach += DETACHED_RING_STEP_METERS
      )
        for (const angle of angles) {
          const site = square([hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach], side, angle);
          if (site.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10)) continue;
          if (site.outer.some(p => containsRegion(town, p)) || containsRegion([site], hub)) continue;
          const inside = site.outer.map(height),
            centre: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach],
            around = Array.from({ length: 16 }, (_, k) => {
              const a = (k * Math.PI) / 8,
                r = side * 0.7 + 40;
              return height([centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r]);
            }),
            mean = (v: number[]) => v.reduce((n, x) => n + x, 0) / v.length,
            top = mean([...inside, height(centre)]),
            prominence = top - mean(around),
            fall = (Math.max(...inside) - Math.min(...inside)) / (side * 1.41);
          const rise = top - height(hub);
          if (
            rise < DETACHED_MIN_RISE_METERS ||
            (prominence < DETACHED_MIN_PROMINENCE_METERS && (rise < DETACHED_COMMANDING_RISE_METERS || prominence < 2))
          )
            continue;
          if (fall > CASTLE_SITE_FALL * 2) continue;
          const score =
            prominence +
            rise * CASTLE_RISE_WEIGHT -
            Math.max(0, fall - CASTLE_SITE_FALL) * 100 -
            (reach - townRadius) * 0.02;
          if (best && score <= best.score) continue;
          if (regionsOverlap([site], blocked, 1e-5) || regionsOverlap([site], avoid, 1e-5)) continue;
          best = { site, score };
        }
      if (best && best.score >= inTown + DETACHED_ADVANTAGE) {
        options.onExistingHill?.(true);
        if (allowTerrainShape) {
          const c: Point = [
            best.site.outer.reduce((s, p) => s + p[0], 0) / best.site.outer.length,
            best.site.outer.reduce((s, p) => s + p[1], 0) / best.site.outer.length
          ];
          const area = Math.abs(regionArea(best.site));
          const shaped = terrainCastlePolygon(
            c,
            area,
            Math.atan2(c[1] - hub[1], c[0] - hub[0]),
            settings.seed,
            "contour",
            height
          );
          if (
            simpleContour(shaped.outer, true) &&
            !shaped.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10) &&
            !shaped.outer.some(p => containsRegion(town, p)) &&
            !regionsOverlap([shaped], blocked, 1e-5) &&
            !regionsOverlap([shaped], avoid, 1e-5)
          )
            return shaped;
        }
        return best.site;
      }
    }
  }

  if (!options.allowAnyLand) return undefined;

  // Pass 2: detached castle on clear open land outside the town (ce-meshless-castle-placement-variants.md §4.2, §6).
  // Keep clear of suburban approach roads so the castle's hill/cliff landform never swallows them, while still
  // staying on a side with an unobstructed line to an outside road for the castle's own ascent road.
  const height = doc.environment?.relief ? vectorTerrain(doc).heightAt : undefined;
  const wallRing = wall && samplePath(wall).map(s => s.point);
  const outsideRoads = Object.values(doc.paths)
    .filter(p => p.role === "road" && !p.id.startsWith(`${CASTLE_FEATURE_ID}:`))
    .map(p => samplePath(p).map(s => s.point));
  const outsideRoadPts = outsideRoads.flat().filter(q => !wallRing || !pointInPolygon(q, wallRing));
  const crossesWall = (a: Point, b: Point) =>
    !!wallRing && wallRing.some((p, i) => segmentsIntersect(a, b, p, wallRing[(i + 1) % wallRing.length]));
  const distToRoads = (pt: Point) => {
    let best = Infinity;
    for (const line of outsideRoads)
      for (let i = 1; i < line.length; i++) best = Math.min(best, pointSegmentDistance(pt, line[i - 1], line[i]));
    return best;
  };
  const plannedTerrain = resolveCastleSiteTerrain(doc, settings, "detached", {
    isMotte,
    hasExistingProminentHill: false
  });
  const minRoadMargin = plannedTerrain === "natural" ? 20 : 52;
  for (const sz of sizes) {
    const side = Math.sqrt(TARGET_AREA[sz]);
    const minReach = townRadius + Math.max(55, side * 1.15),
      maxReach = Math.min(half - side * 0.65 - 10, townRadius * DETACHED_MAX_REACH);
    if (maxReach < minReach) continue;
    let best: { site: VectorPolygon; score: number } | undefined;
    for (let reach = minReach; reach <= maxReach; reach += DETACHED_RING_STEP_METERS)
      for (const angle of angles) {
        const centre: Point = [hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach],
          site = square(centre, side, angle);
        if (site.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10)) continue;
        if (site.outer.some(p => containsRegion(town, p)) || containsRegion([site], hub)) continue;
        if (regionsOverlap([site], blocked, 1e-5) || regionsOverlap([site], avoid, 1e-5)) continue;
        const roadGap = Math.min(...site.outer.map(distToRoads), distToRoads(centre) - side * 0.5);
        const nearRoad = outsideRoadPts
          .map(q => ({ q, d: distance(centre, q), clear: !crossesWall(centre, q) }))
          .sort((a, b) => (a.clear === b.clear ? a.d - b.d : a.clear ? -1 : 1))[0];
        // Strongly prefer sites far enough from suburban roads to fit the hill/cliff foot clear of them.
        const clearanceScore = roadGap >= minRoadMargin ? 80 : -200 + roadGap * 2;
        const idealDist = side * 0.6 + minRoadMargin + 30;
        const roadScore = nearRoad ? (nearRoad.clear ? 40 : -50) - Math.abs(nearRoad.d - idealDist) * 0.05 : 0;
        const reliefScore = height ? siteScore(site.outer, side, height, isMotte, height(hub)) : 0;
        const score = reliefScore + clearanceScore + roadScore - (reach - minReach) * 0.03;
        if (!best || score > best.score) best = { site, score };
      }
    if (best) {
      options.onExistingHill?.(false);
      if (allowTerrainShape) {
        const shapeRng = makeRng(`${settings.seed}:castle:shapeKind`);
        const kind: "ridge" | "crown" | undefined =
          plannedTerrain === "steep-hill" || plannedTerrain === "cliff-crag"
            ? shapeRng() < 0.55
              ? "ridge"
              : "crown"
            : plannedTerrain === "low-hill" && shapeRng() < 0.5
              ? "crown"
              : undefined;
        if (kind) {
          const c: Point = [
            best.site.outer.reduce((s, p) => s + p[0], 0) / best.site.outer.length,
            best.site.outer.reduce((s, p) => s + p[1], 0) / best.site.outer.length
          ];
          const area = Math.abs(regionArea(best.site));
          // Align ridge perpendicular or oblique to the town bearing so its long curtain commands the valley.
          const baseAngle = Math.atan2(c[1] - hub[1], c[0] - hub[0]) + (kind === "ridge" ? Math.PI / 2 : 0);
          const shaped = terrainCastlePolygon(c, area, baseAngle, settings.seed, kind);
          if (
            simpleContour(shaped.outer, true) &&
            !shaped.outer.some(p => Math.abs(p[0]) > half - 10 || Math.abs(p[1]) > half - 10) &&
            !shaped.outer.some(p => containsRegion(town, p)) &&
            !regionsOverlap([shaped], blocked, 1e-5) &&
            !regionsOverlap([shaped], avoid, 1e-5) &&
            Math.min(...shaped.outer.map(distToRoads)) >= Math.min(minRoadMargin * 0.65, 24)
          )
            return shaped;
        }
      }
      return best.site;
    }
  }
  return undefined;
}
