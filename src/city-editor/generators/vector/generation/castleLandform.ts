/** The hill or platform a castle stands on. */

import { pointInPolygon, polygonArea, segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { hasFortStrongholdRelief, strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import { resolveFortTerrainArchetype } from "@/city-editor/generators/vector/terrain/fortTerrainArchetypes";
import type { ResolvedCastlePlacementMode, ResolvedCastleSiteTerrain } from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorReliefCastleLandformPart } from "@/city-editor/types/vector/relief";
import { precinctSideFacing } from "./castleFront";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "./castleIds";
import { resolveCastleSiteTerrain } from "./castlePlacementMode";
import {
  BASTIONED_CURTAIN_INSET_SHARE,
  CASTLE_CURTAIN_INSET_METERS,
  CASTLE_MOAT_METERS,
  CASTLE_WALL_METERS,
  castleCurtainInset,
  castleStyleOf,
  vectorCastleProfile
} from "./castleProfile";
import { roundedOffsetRing } from "./castleRings";
import { desiredApproachStraightMeters, FORT_APPROACH_SPECS, resolveFortApproachMode } from "./fortApproach";

/**
 * The castle site's terrain as it was laid: its landform's variant, measured stronghold relief tier, or
 * `natural` on flat ground. Kept exported so `validation/fortApproach.ts` reads the exact same tier.
 */
export function laidCastleSiteTerrain(
  doc: VectorCityDocument,
  settingsOverride?: Pick<VectorGenerationSettings, "castle">
): ResolvedCastleSiteTerrain {
  const part = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  if (part?.kind === "castle-landform") return part.variant;
  if (!hasFortStrongholdRelief(doc) || !doc.environment?.relief) return "natural";

  const explicit = (settingsOverride ?? doc.generation?.settings)?.castle?.siteTerrain;
  if (explicit === "natural") return "natural";

  const ring = doc.environment.features[CASTLE_FEATURE_ID]?.boundary.outer ?? doc.regions[CASTLE_SITE_ID]?.outer;
  if (!ring?.length) return "natural";

  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const natural = naturalHeightFunction(doc.environment.relief);
  const hCenter = natural([cx, cy]);

  let outerSum = 0;
  let outerCount = 0;
  let maxDrop = 0;
  let maxSlope = 0;
  for (let d = 0; d < 16; d++) {
    const a = (d * Math.PI * 2) / 16;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    for (const dist of [45, 80, 120]) {
      const h = natural([cx + ux * dist, cy + uy * dist]);
      const drop = hCenter - h;
      if (drop > maxDrop) maxDrop = drop;
      const slope = drop / dist;
      if (slope > maxSlope) maxSlope = slope;
      if (dist >= 80) {
        outerSum += h;
        outerCount++;
      }
    }
  }
  const prominence = outerCount > 0 ? hCenter - outerSum / outerCount : 0;

  if (explicit && explicit !== "auto" && (maxDrop >= 5 || prominence >= 2.5)) {
    return explicit;
  }
  if (maxDrop < 6 && prominence < 3) return "natural";
  if (prominence >= 15 || maxDrop >= 22 || maxSlope >= 0.32) return "cliff-crag";
  if (prominence >= 8 || maxDrop >= 13 || maxSlope >= 0.22) return "steep-hill";
  return "low-hill";
}

/** Outer foot footprint of a `castle-landform` part (including an optional safety margin), matching `castleLandformHeight`. */
export function castleLandformFootprint(landform: VectorReliefCastleLandformPart, marginMeters = 4): VectorPolygon {
  const footSpan = Math.max(0, landform.baseRadiusMeters - landform.summitRadiusMeters) + marginMeters;
  if (landform.summitPolygon && landform.summitPolygon.length >= 3) {
    const rounded = roundedOffsetRing(landform.summitPolygon, footSpan);
    if (rounded.length >= 3 && simpleContour(rounded, true)) return { outer: rounded, holes: [] };
    try {
      const mitered = offsetRing(landform.summitPolygon, footSpan);
      if (mitered.length >= 3 && simpleContour(mitered, true)) return { outer: mitered, holes: [] };
    } catch {
      // fall back to radial circle below
    }
  }
  const r = (landform.baseRadiusMeters + marginMeters) / Math.cos(Math.PI / 24);
  return {
    outer: Array.from(
      { length: 24 },
      (_, i) =>
        [
          landform.center[0] + Math.cos((i * Math.PI * 2) / 24) * r,
          landform.center[1] + Math.sin((i * Math.PI * 2) / 24) * r
        ] as Point
    ),
    holes: []
  };
}

/**
 * Add a local natural landform (`low-hill`, `steep-hill`, or `cliff-crag`) under the reserved castle precinct when
 * `siteTerrain` resolves to a landform (ce-meshless-castle-placement-variants.md §6.4).
 * Clamps the landform's foot radius clear of water and (for detached castles) the town wall so neither is distorted.
 */
export function applyCastleSiteLandform(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  site: VectorPolygon,
  mode: ResolvedCastlePlacementMode,
  existingHill: boolean
): void {
  if (!settings.castle || !doc.site) return;
  const isFort = settings.settlement === "fort";
  const stronghold = isFort && hasFortStrongholdRelief(doc);
  const isMotte = castleStyleOf(settings.castle.style, doc).style === "motte-bailey";
  const explicitSite = settings.castle.siteTerrain;
  let variant: ResolvedCastleSiteTerrain;
  if (stronghold) {
    // A stronghold's rock is the castle's landform (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §19).
    if (strongholdRock(doc)) return;
    if (isMotte || explicitSite === "natural") return;
    if (explicitSite && explicitSite !== "auto") {
      variant = explicitSite;
    } else {
      const askedApproach = settings.castle.approachMode;
      if (
        settings.castle.moat ||
        askedApproach === "barbican-moat" ||
        askedApproach === "drawbridge-moat" ||
        askedApproach === "stone-bridge-moat" ||
        askedApproach === "barbican-flat"
      ) {
        return;
      }
      if (askedApproach === "crag-viaduct") {
        variant = "cliff-crag";
      } else {
        const hasRivers = Object.values(doc.paths).some(p => p.role === "river");
        const hasCoast = (doc.site.water ?? []).some(w => !w.riverPathId && w.polygons.length > 0);
        const archetype = resolveFortTerrainArchetype({
          seed: settings.seed,
          fortTerrain: settings.fortTerrain,
          hasRivers,
          hasCoast,
          castleStyle: settings.castle.style,
          siteTerrain: explicitSite,
          approachMode: askedApproach
        });
        if (!archetype || archetype === "lowland-moated") return;
        if (
          archetype === "summit-crag" ||
          archetype === "escarpment-edge" ||
          archetype === "coastal-headland" ||
          archetype === "mesa" ||
          archetype === "pinnacle"
        ) {
          variant = "cliff-crag";
        } else if (
          archetype === "spur-fort" ||
          archetype === "ridge-crest" ||
          archetype === "mountain-pass" ||
          archetype === "crag-and-tail" ||
          archetype === "cuesta-crest"
        ) {
          variant = makeRng(`${settings.seed}:castle:stronghold-crown`)() < 0.65 ? "cliff-crag" : "steep-hill";
        } else if (archetype === "river-bend") {
          variant = "steep-hill";
        } else {
          return;
        }
      }
    }
  } else {
    variant = resolveCastleSiteTerrain(doc, settings, mode, {
      isMotte,
      hasExistingProminentHill: existingHill
    });
  }
  if (variant === "natural") return;

  const center: Point = [
    site.outer.reduce((s, p) => s + p[0], 0) / site.outer.length,
    site.outer.reduce((s, p) => s + p[1], 0) / site.outer.length
  ];
  const side = Math.sqrt(Math.abs(regionArea(site)));
  const rng = makeRng(`${settings.seed}:castle:landform`);

  // Match the hill/cliff summit plateau to the castle's outer curtain polygon (for irregular ridge/crown castles too).
  const inset = castleCurtainInset(doc, settings, true, site.outer);
  const summitPolygon = (() => {
    try {
      const shoulder = variant === "low-hill" ? 4 : variant === "steep-hill" ? 2.5 : 1.8;
      const poly = offsetRing(site.outer, -Math.max(0.5, inset - CASTLE_WALL_METERS / 2 - shoulder));
      return poly.length >= 3 && simpleContour(poly, true) ? poly : undefined;
    } catch {
      return undefined;
    }
  })();

  // Summit plateau covers the castle's curtain and court cleanly without eating all foot-slope room.
  const summitRadiusMeters = side * (variant === "low-hill" ? 0.58 : variant === "steep-hill" ? 0.54 : 0.52);
  let footWidth =
    variant === "low-hill" ? 50 + rng() * 20 : variant === "steep-hill" ? 45 + rng() * 15 : 60 + rng() * 20;

  // Measure clearance from the actual summit edge (polygon or radius) so foot slopes never lift water, walls, or roads.
  const summitEdgeDist = (pt: Point) => {
    if (summitPolygon) {
      if (pointInPolygon(pt, summitPolygon)) return 0;
      let best = Infinity;
      for (let i = 0; i < summitPolygon.length; i++)
        best = Math.min(
          best,
          pointSegmentDistance(pt, summitPolygon[i], summitPolygon[(i + 1) % summitPolygon.length])
        );
      return best;
    }
    return Math.max(0, distance(pt, center) - summitRadiusMeters);
  };
  const clearanceToPolys = (polys: readonly VectorPolygon[]) => {
    let best = Infinity;
    for (const poly of polys) {
      const ring = poly.outer;
      for (const p of ring) best = Math.min(best, summitEdgeDist(p));
      if (summitPolygon)
        for (const s of summitPolygon)
          for (let i = 0; i < ring.length; i++)
            best = Math.min(best, pointSegmentDistance(s, ring[i], ring[(i + 1) % ring.length]));
    }
    return best;
  };
  const waterClear = clearanceToPolys(allVectorWater(doc));
  if (Number.isFinite(waterClear)) footWidth = Math.min(footWidth, waterClear - 4);

  // A fort's hill is sized against its surroundings (docs/plan/ce-meshless-fort-structure-and-relief.md §4.3, F0); a
  // town's castle keeps its own rules: only a detached castle keeps roads off its foot, and one in or on the town wall
  // keeps a gentle 16–32 m foot.
  // Keep non-castle roads (suburban approaches and town streets) strictly outside the castle's hill/cliff foot.
  let roadClear = Infinity;
  if (isFort || mode === "detached")
    for (const road of Object.values(doc.paths)) {
      if (road.role !== "road" || road.id.startsWith(`${CASTLE_FEATURE_ID}:`)) continue;
      const halfWidth = Math.max(road.width.leftMeters, road.width.rightMeters);
      const pts = samplePath(road).map(s => s.point);
      for (const p of pts) roadClear = Math.min(roadClear, summitEdgeDist(p) - halfWidth);
      if (summitPolygon) {
        for (let i = 1; i < pts.length; i++) {
          for (let k = 0; k < summitPolygon.length; k++) {
            const sa = summitPolygon[k],
              sb = summitPolygon[(k + 1) % summitPolygon.length];
            if (segmentsIntersect(pts[i - 1], pts[i], sa, sb)) roadClear = Math.min(roadClear, -halfWidth);
          }
          for (const s of summitPolygon)
            roadClear = Math.min(roadClear, pointSegmentDistance(s, pts[i - 1], pts[i]) - halfWidth);
        }
      } else {
        for (let i = 1; i < pts.length; i++)
          roadClear = Math.min(
            roadClear,
            pointSegmentDistance(center, pts[i - 1], pts[i]) - summitRadiusMeters - halfWidth
          );
      }
    }
  if (Number.isFinite(roadClear)) footWidth = Math.min(footWidth, roadClear - 4);

  if (isFort) {
    const otherFeatures = Object.values(doc.environment?.features ?? {})
      .filter(f => f.id !== CASTLE_FEATURE_ID)
      .map(f => f.boundary);
    const featureClear = clearanceToPolys(otherFeatures);
    if (Number.isFinite(featureClear)) footWidth = Math.min(footWidth, featureClear - 4);
  }

  if (mode === "detached") {
    const wall = doc.paths["auto-wall"];
    const townPolys: VectorPolygon[] = wall
      ? [{ outer: samplePath(wall).map(s => s.point), holes: [] }]
      : doc.site.domain;
    const townClear = clearanceToPolys(townPolys);
    if (Number.isFinite(townClear)) footWidth = Math.min(footWidth, townClear - 4);
  } else if (isFort && mode === "interior") {
    // A fort's hill stands clear of the meeting of its roads.
    const centerClear = summitEdgeDist(doc.site.center);
    const hubMargin = settings.roadWidthMeters / 2 + settings.clearanceMeters + 6;
    if (Number.isFinite(centerClear)) footWidth = Math.min(footWidth, centerClear - hubMargin);
  } else if (isFort) {
    footWidth = Math.min(footWidth, 32);
  } else {
    // A town castle's low hill in or on the town wall stays gentle so the wall junction does not shear.
    footWidth = Math.max(16, Math.min(footWidth, 32));
  }
  if (footWidth <= 8) return;
  const baseRadiusMeters = summitRadiusMeters + footWidth;

  let riseMeters: number;
  const isWallIntegrated = mode === "inner-wall" || mode === "outer-wall" || mode === "straddling";
  if (stronghold) {
    // Broad stronghold lattices already provide macro hills/valleys; add a sharp local crag/cliff crown beneath the
    // curtain so mountain/cliff forts drop steeply right outside the wall and explicit `cliff-crag` is honored.
    const isExplicit = !!explicitSite && explicitSite !== "auto";
    if (variant === "low-hill") {
      riseMeters = Math.min(7 + rng() * 4, footWidth * 0.3);
    } else if (variant === "steep-hill") {
      riseMeters = Math.min((isExplicit ? 13 : 10) + rng() * 6, footWidth * 0.48);
    } else {
      riseMeters = Math.min((isExplicit ? 18 : 14) + rng() * 8, footWidth * 0.65);
    }
  } else if ((isFort ? isWallIntegrated : mode !== "detached") && variant === "low-hill") {
    // A fort's gentle hill is a wall-integrated one only; a town castle's is any not detached (as before forts).
    riseMeters = 5 + rng() * 3;
    if (isFort) riseMeters = Math.min(riseMeters, footWidth * 0.3);
  } else if (variant === "low-hill") {
    riseMeters = Math.min(9 + rng() * 5, footWidth * 0.3);
  } else if (variant === "steep-hill") {
    riseMeters = Math.min(15 + rng() * 6, footWidth * 0.45);
  } else {
    riseMeters = Math.min(18 + rng() * 8, footWidth * 0.55);
  }
  if (riseMeters < 4) return;

  // Aim the approach ridge toward the nearest road point outside the town wall so the ascent route climbs the ridge.
  const hub = doc.site.center;
  const wall = doc.paths["auto-wall"];
  const wallRing = wall && samplePath(wall).map(s => s.point);
  const nearestRoadPoint = Object.values(doc.paths)
    .filter(p => p.role === "road")
    .flatMap(p => samplePath(p).map(s => s.point))
    .filter(q => !wallRing || !pointInPolygon(q, wallRing))
    .sort((a, b) => distance(a, center) - distance(b, center))[0];
  const approachTarget = nearestRoadPoint ?? hub;
  // A fort's gate opens on the precinct side facing that road (`raiseVectorCastle`): its ridge or level ground runs out
  // square from that side, so the gate faces the way up (fort approach consistency §6).
  const gateSide = isFort && !isWallIntegrated ? precinctSideFacing(site.outer, approachTarget) : undefined;
  const approachRadians = gateSide
    ? Math.atan2(gateSide.normal[1], gateSide.normal[0])
    : Math.atan2(approachTarget[1] - center[1], approachTarget[0] - center[0]);
  // The level ground the gate approach's ditch, bridge and barbican stand on (§6): as long as the road's straight leg
  // from the gate, leaving the rest of the foot to fall to the plain.
  const frontMode = gateSide
    ? resolveFortApproachMode({
        explicit: settings.castle.approachMode,
        terrain: variant,
        isFort,
        isMotte,
        hasMoat: !!settings.castle.moat,
        seed: settings.seed
      })
    : undefined;
  // A ramp climbs the landform's own ridge (§6): its gate takes only the ground its gatehouse's barbican stands on,
  // not a level neck out from the hill, which stood out of the slope as a block the winding road never used.
  const front = !frontMode
    ? undefined
    : frontMode === "graded-ramp"
      ? { ...RAMP_FRONT, origin: gateSide!.mid }
      : {
          lengthMeters: Math.min(
            desiredApproachStraightMeters(frontMode) - FRONT_EXIT_ON_SLOPE_METERS,
            footWidth * FRONT_MAX_FOOT_SHARE
          ),
          halfWidthMeters: FORT_APPROACH_SPECS[frontMode].reserveWidthMeters / 2 + 4,
          origin: gateSide!.mid
        };

  const part = {
    kind: "castle-landform" as const,
    variant,
    center,
    summitRadiusMeters,
    baseRadiusMeters,
    riseMeters,
    approachRadians,
    ...(summitPolygon ? { summitPolygon } : {}),
    ...(front && front.lengthMeters > 4 ? { front } : {})
  };

  if (!doc.environment) doc.environment = { features: {}, hidden: [] };
  if (!doc.environment.relief) {
    let seed = 2166136261;
    for (const ch of `${settings.seed}:castle:relief`) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
    doc.environment.relief = {
      version: 1,
      source: doc.site.kind === "fmg" ? "fmg" : "settings",
      seed: seed >>> 0,
      parts: [{ kind: "offset", meters: 2 }, part],
      earthworks: []
    };
  } else {
    doc.environment.relief = {
      ...doc.environment.relief,
      parts: [...doc.environment.relief.parts.filter(p => p.kind !== "castle-landform"), part]
    };
  }
}

/** A ramp's gate's level ground beyond the precinct's edge (`graded-ramp`, §6): the curtain's inset and this hold the
 * style's barbican before the gate. */
const RAMP_FRONT = { lengthMeters: 10, halfWidthMeters: 8 };

/** The share of a landform's foot its level ground before the gate may take; the rest falls to the plain. */
const FRONT_MAX_FOOT_SHARE = 0.6;

/** How much of the road's straight leg from the gate already runs down the slope beyond the level ground: the last
 * metres of the exit straight beyond a barbican (B8) need no level ground, and the descent gains that length. */
const FRONT_EXIT_ON_SLOPE_METERS = 4;

/**
 * The precinct round a curtain laid on natural ground: as far outside it as its style or moat wants (the reverse of
 * `castleCurtainInset`).
 */
export function precinctAroundCurtain(
  doc: VectorCityDocument,
  settings: Pick<VectorGenerationSettings, "castle" | "settlement">,
  ring: Point[]
): { precinct: Point[] | undefined; meters: number } {
  const bastioned = vectorCastleProfile(doc, settings, false).profile.style === "bastion-citadel",
    side = Math.sqrt(Math.abs(polygonArea(ring))),
    works = bastioned
      ? Math.max(
          CASTLE_CURTAIN_INSET_METERS,
          (side * BASTIONED_CURTAIN_INSET_SHARE) / (1 - 2 * BASTIONED_CURTAIN_INSET_SHARE)
        )
      : CASTLE_CURTAIN_INSET_METERS,
    meters = settings.castle?.moat ? Math.max(works, CASTLE_MOAT_METERS + 6) : works,
    outer = roundedOffsetRing(ring, meters);
  return { precinct: outer.length >= 3 && simpleContour(outer, true) ? outer : undefined, meters };
}
