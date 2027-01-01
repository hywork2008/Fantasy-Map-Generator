/** The buildings, towers and quarters inside the curtain, laid when the castle is built and read back from the document. */

import { layoutCastleOnRing } from "@/city-editor/generators/castleLayout";
import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { MOTTE_SUMMIT_SHARE } from "./castleAssembly";
import { fitVectorCastlePlan } from "./castleCourt";
import { facilitiesOnGround } from "./castleFooting";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { laidCastleSiteTerrain } from "./castleLandform";
import { castleCourt, castleCurtainBaseLevel, footingGround, standsOnGround } from "./castleLevels";
import { isCastleOutpostId } from "./castleOutposts";
import {
  CASTLE_CURTAIN_INSET_METERS,
  CASTLE_PLATFORM_ID,
  CASTLE_WALL_METERS,
  GATE_PASSAGE_CLEAR_METERS,
  vectorCastleProfile
} from "./castleProfile";
import { nearestPointOnSegment, square } from "./castleRings";
import { STEPPED_CORNERS, settleTownCastle } from "./castleStep";
import { castleTierLevelAt, castleTierWorks, placeCastleComponents, tierStairFootprint } from "./castleTierPlan";
import { type CastleTier, castleTiersFromEarthworks, isCastleTierId } from "./castleTiers";
import { buildFortMultiWardPlan, type FortMultiWardPlan, supportsFortMultiWard } from "./fortCurtain";
import {
  buildFortWardInputs,
  FORT_FACILITY_CATALOG,
  type FortFacilityLayoutResult,
  layoutFortFacilities
} from "./fortFacilities";
import { hillCastleFacilities, hillCastleFortressPlan, isHillCastle, layHillCastle } from "./hillCastleWorks";

/**
 * The castle's plan on its curtain ring (C4): the style builder's works fitted to its court. A classic castle lays the
 * mesh editor's classic buildings instead (P9h-2): a keep and bailey or a range round a court, by the castle's form.
 * `motteAt` seats a motte-and-bailey's motte (`motteSeat`, or where the generation seated it).
 */
export function vectorCastlePlan(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  ring: Point[],
  gatePoint: Point,
  apart: boolean,
  motteAt?: (motte: { centre: Point; radius: number }) => Point | undefined
) {
  const styled = vectorCastleProfile(doc, settings, apart),
    styledPlan = buildFortressPlanOnRing(ring, gatePoint, styled.profile),
    // A stepped castle's tiers are its wards (stepped castle §9.2): no inner ward is raised within them.
    tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []),
    onGround = standsOnGround(settings) && !!doc.environment?.relief;
  const hill =
    isHillCastle(settings) && styledPlan.style === "japanese-shiro" ? layHillCastle(doc, gatePoint) : undefined;
  if (hill) {
    const facilities = hillCastleFacilities(hill, gatePoint, settings.castle?.garrison ?? 0),
      plan = hillCastleFortressPlan(styledPlan, hill);
    plan.buildings = facilities.facilities.map(f => ({
      id: f.id,
      kind: FORT_FACILITY_CATALOG[f.fortFacilityId].legacyKind,
      polygon: f.footprint,
      roofStyle: "gable"
    }));
    return { plan, styled, multiWard: undefined, fortFacilities: facilities, hill };
  }
  // A square castle is an older document's, laid with the style's own works.
  if (settings.settlement !== "fort" && styledPlan.style === "japanese-shiro" && ring.length === STEPPED_CORNERS)
    settleTownCastle(styledPlan, ring, gatePoint, doc.context.historicalPeriod);
  if (onGround) {
    // A hill is mound enough: a timber castle on natural ground is a ringwork, without a motte raised in it.
    const motte = styledPlan.ramparts.find(r => r.kind === "motte_slope")?.polygon;
    if (motte) {
      styledPlan.ramparts = styledPlan.ramparts.filter(r => !r.kind.startsWith("motte"));
      styledPlan.towers = styledPlan.towers.filter(t => !pointInPolygon(t.point, motte));
      styledPlan.defensiveGates = styledPlan.defensiveGates.filter(d => d.kind !== "timber_ramp");
    }
  }
  let multiWard: FortMultiWardPlan | undefined;
  if (
    settings.settlement === "fort" &&
    !tiers.length &&
    !onGround &&
    supportsFortMultiWard(styled.profile.style, settings.castle?.garrison ?? 0)
  ) {
    const terrain = laidCastleSiteTerrain(doc, settings);
    multiWard = buildFortMultiWardPlan(ring, gatePoint, {
      seed: settings.seed,
      terrain,
      castleStyle: styled.profile.style,
      wallWidthMeters: styledPlan.wallWidthMeters ?? CASTLE_WALL_METERS,
      ...(doc.environment?.relief ? { heightAt: naturalHeightFunction(doc.environment.relief) } : {})
    });
  }
  const plan = fitVectorCastlePlan(styledPlan, ring, gatePoint, {
    wallWidthMeters: styledPlan.wallWidthMeters ?? CASTLE_WALL_METERS,
    artillery: styled.replaced,
    singleCurtain: tiers.length > 0,
    ...(motteAt ? { motteAt } : {}),
    ...(multiWard ? { fortMultiWard: multiWard } : {})
  });
  let fortFacilities: FortFacilityLayoutResult | undefined;
  if (settings.settlement === "fort") {
    const wallWidthMeters = styledPlan.wallWidthMeters ?? CASTLE_WALL_METERS;
    const motteSlope = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon;
    const motteCentre = motteSlope && polygonCentroid(motteSlope);
    const motteRadius =
      motteSlope && motteCentre ? Math.max(...motteSlope.map(p => distance(p, motteCentre))) * MOTTE_SUMMIT_SHARE : 0;
    const wards = buildFortWardInputs({
      outerRing: ring,
      outerGate: gatePoint,
      wallWidthMeters,
      ...(multiWard ? { multiWard } : {}),
      ...(motteSlope ? { mottePolygon: motteSlope } : {})
    });
    const featureBoundary = doc.environment?.features[CASTLE_FEATURE_ID]?.boundary.outer;
    fortFacilities = layoutFortFacilities({
      wards,
      targetCapacity: settings.castle?.garrison ?? 0,
      seed: settings.seed,
      hasInnerGate: !!multiWard || !!plan.defensiveGates.some(d => d.kind === "simple_gate" && d.innerGate),
      ...(motteCentre
        ? { motteSummitKeep: { center: motteCentre, elevationMeters: 0, radiusMeters: motteRadius } }
        : {}),
      ...(featureBoundary ? { outerBoundary: featureBoundary } : {})
    });
    if (onGround)
      fortFacilities = facilitiesOnGround(
        fortFacilities,
        plan.ramparts.find(r => r.kind === "inner_wall")?.polygon ?? ring,
        plan.defensiveGates.find(d => d.kind === "simple_gate" && d.innerGate)?.innerGate ?? gatePoint,
        castleCourt(doc)?.outline,
        castleCurtainBaseLevel(doc, settings, ring, gatePoint),
        footingGround(doc),
        CASTLE_WALL_METERS / 2 + 0.8
      );
    else if (tiers.length) fortFacilities = facilitiesOnTiers(fortFacilities, tiers, ring, gatePoint);
    plan.buildings = fortFacilities.facilities.map(f => ({
      id: f.id,
      kind: FORT_FACILITY_CATALOG[f.fortFacilityId].legacyKind,
      polygon: f.footprint,
      roofStyle: f.roof === "lean-to" ? "lean_to" : "gable"
    }));
  } else if (styled.profile.style === "classic") {
    const form =
        settings.castle?.form ?? (makeRng(`${settings.seed}:castle:shape`)() < 0.6 ? "keep-bailey" : "courtyard"),
      layout = layoutCastleOnRing(ring, gatePoint, { id: CASTLE_FEATURE_ID, form, parts: [] }, 8);
    if (layout) {
      plan.style = "classic";
      plan.buildings = layout.parts.map(part => ({
        id: `classic-${part.role}`,
        kind: CLASSIC_PART_KIND[part.role],
        polygon: part.footprint,
        roofStyle: part.role === "keep" ? "pyramid" : "gable"
      }));
      plan.courtyards = [{ polygon: layout.court, texture: "earth" }];
    }
  }
  return { plan, styled, multiWard, fortFacilities, hill };
}

/**
 * A stepped castle's buildings (stepped castle §6.1, P3): the facilities the ward layout chose, each set again on its
 * tier's floor within the curtain (`placeCastleComponents`), standing at its tier's level over the gate's. What no tier
 * holds is left out; the ward's ways and training yard, laid for one floor, are not kept.
 */
function facilitiesOnTiers(
  layout: FortFacilityLayoutResult,
  tiers: CastleTier[],
  ring: Point[],
  gatePoint: Point
): FortFacilityLayoutResult {
  const base = castleTierLevelAt(tiers, gatePoint),
    inside = layout.facilities.filter(f => FORT_FACILITY_CATALOG[f.fortFacilityId].category !== "approach"),
    spine = tiers.map(t => polygonCentroid(t.outline)),
    { placed } = placeCastleComponents(
      tiers,
      inside.map(f => ({ id: f.id, kind: f.fortFacilityId, widthMeters: f.widthMeters, depthMeters: f.depthMeters })),
      {
        insetMeters: CASTLE_WALL_METERS / 2 + 0.8,
        gapMeters: 1.0,
        spine: spine.length > 1 ? spine : [spine[0], gatePoint],
        court: ring,
        stepMeters: 2.5,
        // The flights of steps between the tiers, and the passage in from the gate.
        keepClear: [
          ...castleTierWorks(tiers, ring).stairs.map(tierStairFootprint),
          square(gatePoint, GATE_PASSAGE_CLEAR_METERS, 0).outer
        ]
      }
    );
  const facilities = layout.facilities.flatMap(f => {
    if (!inside.includes(f)) return [f];
    const at = placed.find(p => p.id === f.id);
    if (!at) return [];
    const [a, b] = at.footprint,
      centre = polygonCentroid(at.footprint),
      // Its roof rises to the curtain nearest it.
      highSide =
        f.highSide &&
        ring
          .map((p, i) => nearestPointOnSegment(centre, p, ring[(i + 1) % ring.length]))
          .reduce((best, p) => (distance(p, centre) < distance(best, centre) ? p : best));
    return [
      {
        ...f,
        center: centre,
        facingRadians: Math.atan2(b[1] - a[1], b[0] - a[0]),
        footprint: at.footprint,
        elevationMeters: (tiers.find(t => t.n === at.tier)?.levelMeters ?? base) - base,
        ...(highSide ? { highSide } : {})
      }
    ];
  });
  const dropped = inside.filter(f => !placed.some(p => p.id === f.id)),
    unplacedOnTiers = dropped.map(f => f.fortFacilityId),
    // The garrison the dropped buildings would have housed goes to the camp outside (design doc 1 §6.2).
    lost = dropped.reduce((n, f) => n + f.capacity, 0),
    result: FortFacilityLayoutResult = {
      ...layout,
      facilities,
      castleHoused: layout.castleHoused - lost,
      overflowPopulation: layout.overflowPopulation + lost,
      circulation: [],
      ...(unplacedOnTiers.length ? { unplacedOnTiers } : {})
    };
  delete result.trainingYard;
  return result;
}

/** The style builders' building kinds for the classic castle's parts (the mesh editor's keep is 16 m, its wings 7 m). */
const CLASSIC_PART_KIND = {
  keep: "small_keep",
  range: "palace_wing",
  hall: "great_hall",
  service: "service",
  chapel: "chapel"
} as const;

/**
 * How far the castle's curtain stands inside its precinct, as it was laid: the inset depends on the style that laid
 * it (a bastioned citadel's is deeper), so it is read from the curtain rather than from the current style.
 */
export function recordedCurtainInset(site: Point[], curtain: VectorPath): number {
  const gaps = samplePath(curtain)
    .map(q => Math.min(...site.map((a, i) => pointSegmentDistance(q.point, a, site[(i + 1) % site.length]))))
    .sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] ?? CASTLE_CURTAIN_INSET_METERS;
}

function computeLaidCastlePlan(doc: VectorCityDocument) {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID],
    settings = doc.generation?.settings,
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  if (!feature || !settings?.castle || !curtain || curtain.origin !== "automatic") return undefined;
  const gate = Object.values(doc.connections.gates).find(g => g.wallPathId === curtain.id);
  if (!gate) return undefined;
  const integrated = !pathIsClosed(curtain),
    site = feature.boundary.outer,
    sampled = integrated
      ? offsetRing(site, -recordedCurtainInset(site, curtain))
      : samplePath(curtain).map(s => s.point),
    ring = (distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled).filter(
      (p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6
    ),
    gatePoint = evaluateAnchor(curtain, gate.anchor),
    earthworks = doc.environment?.relief?.earthworks ?? [],
    mound = earthworks.find(w => w.kind === "mound" && w.ownerId === CASTLE_FEATURE_ID),
    platform = earthworks.find(w => w.kind === "platform" && w.id === CASTLE_PLATFORM_ID),
    // The motte stands where the generation seated it: its mound's centre.
    { plan, multiWard, fortFacilities, hill } = vectorCastlePlan(
      doc,
      settings,
      ring,
      gatePoint,
      integrated || settings.castle.placement === "detached",
      mound?.kind === "mound" ? () => mound.center : undefined
    );
  return { plan, site, ring, gatePoint, integrated, curtain, mound, platform, multiWard, fortFacilities, hill };
}

type LaidCastlePlanResult = ReturnType<typeof computeLaidCastlePlan>;

export type LaidPlan = NonNullable<LaidCastlePlanResult>["plan"];

const laidCastlePlanCache = new WeakMap<VectorCityDocument, { key: string; value: LaidCastlePlanResult }>();

function laidCastlePlanCacheKey(doc: VectorCityDocument): string {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID];
  const settings = doc.generation?.settings;
  const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  const gate = curtain ? Object.values(doc.connections.gates).find(g => g.wallPathId === curtain.id) : undefined;
  const relief = doc.environment?.relief;
  const earthworks = relief?.earthworks ?? [];
  const mound = earthworks.find(w => w.kind === "mound" && w.ownerId === CASTLE_FEATURE_ID);
  const platform = earthworks.find(w => w.kind === "platform" && w.id === CASTLE_PLATFORM_ID);
  const landform = relief?.parts.find(p => p.kind === "castle-landform");
  return [
    doc.revision,
    curtain?.id ?? "",
    curtain?.revision ?? "",
    curtain?.origin ?? "",
    gate?.id ?? "",
    gate?.anchor.segmentId ?? "",
    gate?.anchor.t ?? "",
    feature?.boundary.outer.length ?? 0,
    settings?.seed ?? "",
    settings?.settlement ?? "",
    settings?.castle?.style ?? "",
    settings?.castle?.garrison ?? "",
    settings?.castle?.placement ?? "",
    settings?.castle?.siteTerrain ?? "",
    settings?.castle?.resolvedApproach ?? "",
    settings?.castle?.moat ?? "",
    settings?.castle?.form ?? "",
    landform?.kind === "castle-landform" ? landform.variant : "",
    relief?.parts.length ?? 0,
    earthworks.length,
    mound?.kind === "mound" ? mound.center.join(",") : "",
    platform?.kind === "platform" ? platform.levelMeters : "",
    settings?.castle?.footing ?? "",
    doc.context.historicalPeriod ?? "",
    castleCourt(doc)?.levelMeters ?? "",
    // A stepped castle's tiers (stepped castle §5.4): a tier raised or lowered lays the castle out anew.
    earthworks
      .filter(w => w.kind === "platform" && isCastleTierId(w.id))
      .map(w => `${w.id}@${w.kind === "platform" ? w.levelMeters : ""}`)
      .join(","),
    // The scattered castle's outposts (scattered castle §6): one added, taken away or raised lays the castle anew.
    earthworks
      .filter(w => w.kind === "platform" && isCastleOutpostId(w.id))
      .map(w => `${w.id}@${w.kind === "platform" ? w.levelMeters : ""}`)
      .join(",")
  ].join("|");
}

/** The castle's plan laid out again from the document as `raiseVectorCastle` laid it (C6): the same curtain, gate,
 * style and fitting, not saved. Absent when the castle is not the generation's own (its curtain edited by hand) or its
 * gate is gone. */
export function laidCastlePlan(doc: VectorCityDocument): LaidCastlePlanResult {
  const key = laidCastlePlanCacheKey(doc);
  const hit = laidCastlePlanCache.get(doc);
  if (hit && hit.key === key) return hit.value;
  const value = computeLaidCastlePlan(doc);
  laidCastlePlanCache.set(doc, { key, value });
  return value;
}

/** Planned fort interior facilities layout for housing capacity, 2D plan, and 3D assembly (Phase F4). */
export function vectorFortFacilityLayout(doc: VectorCityDocument): FortFacilityLayoutResult | undefined {
  return laidCastlePlan(doc)?.fortFacilities;
}

/** The buildings of a castle its people sleep in: barracks, service ranges, halls and palace wings, a Japanese
 * castle's long turret too (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (b), step 3). */
const QUARTERS_KINDS = new Set(["barracks", "service", "great_hall", "palace_wing", "tamon_yagura"]);

/**
 * The floor a castle quarters its people on (plan §5.2.1 (b), step 3): the footprints of its quarters as laid out
 * (`laidCastlePlan`), and their storeys — one in a motte-and-bailey's timber halls, two in a stone castle's ranges and a
 * bastioned citadel's barracks. Undefined for a document without the generation's own castle.
 */
export function vectorCastleQuarters(doc: VectorCityDocument): { areaM2: number; storeys: number } | undefined {
  const laid = laidCastlePlan(doc);
  if (!laid) return undefined;
  const site = laid.site,
    areaM2 = laid.plan.buildings
      .filter(b => QUARTERS_KINDS.has(b.kind) && b.polygon.length >= 3)
      // Only the precinct's own ground: a building the fitting left over the curtain counts within it.
      .reduce(
        (n, b) =>
          n +
          regionBoolean([{ outer: b.polygon, holes: [] }], [{ outer: site, holes: [] }], "intersection").reduce(
            (m, p) => m + regionArea(p),
            0
          ),
        0
      );
  return { areaM2, storeys: laid.plan.style === "motte-bailey" ? 1 : 2 };
}
