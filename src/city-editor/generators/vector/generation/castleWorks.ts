/** Building the works of a castle on its curtain, and rebuilding them in another style. */

import { pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { plainDefensePieces } from "@/city-editor/generators/vector/featureBuild";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionsExceed } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { invalidateVectorTerrain, vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFeature } from "@/city-editor/types/vector/environment";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import {
  approachReserves,
  castleApproachExclusion,
  castleApproachLineFromGate,
  vectorFortApproachPlan
} from "./castleApproach";
import { gradeCastleApproach, rampCastleGateTier } from "./castleApproachGrading";
import { MOTTE_BRIDGE_METERS, motteBridge } from "./castleAssembly";
import { motteSeat, raiseCastleDitches, raiseCastlePlatform, raiseMotte } from "./castleEarthworks";
import { castleCourtEarthwork } from "./castleFooting";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { castleCourt, castleCurtainBaseLevel, footingGround, standsOnGround } from "./castleLevels";
import {
  CASTLE_OUTPOST_LIMITS,
  type CastleOutpostSearchInput,
  castleOutpostFloorHolds,
  planCastleOutposts,
  renumberCastleOutposts,
  withCastleOutpostEarthworks
} from "./castleOutposts";
import { recordedCurtainInset, vectorCastlePlan } from "./castlePlan";
import { BUILDING_HEIGHT, CASTLE_WALL_METERS, TOWER_HEIGHT, vectorCastleProfile } from "./castleProfile";
import { strip } from "./castleRings";
import { approachFromGate, layCastleScarp, layWallFootScarp } from "./castleScarp";
import { squareTurret } from "./castleStep";
import { isCastleTierId } from "./castleTiers";
import { layFortGateBridge, removeFortGateBridge } from "./fortGateBridge";
import { gradeNaturalApproach } from "./fortRoads";
import { isHillDitchId } from "./hillCastlePlan";
import { isHillCastle } from "./hillCastleWorks";

/**
 * The style's works inside the castle's curtain (P4e, castle overhaul C4): the mesh editor's style builder on the
 * curtain ring, fitted to its court, as the castle's pieces, with the motte and ditches its style digs. `fullCurtain`
 * is the whole ring of a castle on the town wall, whose own curtain is its town side alone. The pieces and the castle's
 * earthworks are laid anew, so a restyle (P9h-1) calls this on the castle as it stands.
 */
export function layVectorCastleWorks(
  built: VectorCityDocument,
  settings: VectorGenerationSettings,
  fullCurtain: Point[] | undefined,
  detached: boolean,
  diagnostics: { code: string; entityId: string; severity: "warning" | "error" }[],
  /** The castle feature's plain keep and corner towers, where its pieces are already the style's (a restyle). */
  plain?: VectorFeature["pieces"]
) {
  if (!settings.castle) return;
  const feature = built.environment!.features[CASTLE_FEATURE_ID],
    curtain = built.paths[`${CASTLE_FEATURE_ID}:curtain`],
    gate = Object.values(built.connections.gates).find(g => g.wallPathId === curtain?.id);
  const styled = vectorCastleProfile(built, settings, !!fullCurtain || detached);
  if (curtain && gate && styled.replaced)
    diagnostics.push({ code: "castle-bastion-inner", entityId: CASTLE_FEATURE_ID, severity: "warning" });
  if (!curtain || !gate) return;
  // The style's works stand on the whole curtain, the town wall's stretch of it included, fitted to its court (C4).
  const sampled = fullCurtain ?? samplePath(curtain).map(s => s.point),
    ring = (distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled).filter(
      (p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6
    ),
    gatePoint = evaluateAnchor(curtain, gate.anchor);
  // The castle's earthworks are laid anew: its platform first, which the motte and the ditches then stand on and cut.
  const relief = built.environment?.relief;
  // A stepped castle's tiers are its ground, not its works (stepped castle §5.4): they stay through a restyle, and the
  // castle stands on them rather than on a platform of its own. Its outposts along the way up are works (scattered
  // castle §6): they go with the rest and are laid again from the way up.
  if (relief)
    relief.earthworks = relief.earthworks.filter(
      w => w.ownerId !== CASTLE_FEATURE_ID || isCastleTierId(w.id) || isHillDitchId(w.id)
    );
  const onGround = standsOnGround(settings) && !!relief;
  if (onGround) {
    removeFortGateBridge(built);
    // Natural ground is levelled for the court alone and cleared at the wall's foot (natural fort terrain §5.2, §5.3).
    invalidateVectorTerrain(built);
    relief.earthworks.push(castleCourtEarthwork(ring, gatePoint, Math.abs(polygonArea(ring)), footingGround(built)));
    invalidateVectorTerrain(built);
    layWallFootScarp(built, {
      ring,
      wallHalfMeters: CASTLE_WALL_METERS / 2,
      approach: approachFromGate(built, gatePoint),
      keep: approachReserves(vectorFortApproachPlan(built, settings)).map(p => p.outer)
    });
    if (!gradeNaturalApproach(built, settings, gatePoint, castleCourt(built)!.levelMeters))
      diagnostics.push({ code: "fort-road-steep", entityId: `${CASTLE_FEATURE_ID}:approach`, severity: "warning" });
  } else if (isHillCastle(settings) && relief) {
    // A hill castle's floors, scarps and ditches are its ground already: only the path up to its gate is graded.
    invalidateVectorTerrain(built);
    if (!gradeNaturalApproach(built, settings, gatePoint, castleCurtainBaseLevel(built, settings, ring, gatePoint)))
      diagnostics.push({ code: "fort-road-steep", entityId: `${CASTLE_FEATURE_ID}:approach`, severity: "warning" });
  } else if (!relief?.earthworks.some(w => isCastleTierId(w.id))) raiseCastlePlatform(built, settings);
  else rampCastleGateTier(built, gatePoint);
  // A fort on its rock: the ground outside the curtain is cut away below its floors (castle scarp §7.8), before the
  // way up is graded across it and its outposts are laid on it.
  if (settings.settlement === "fort" && strongholdRock(built))
    layCastleScarp(
      built,
      {
        ring,
        wallHalfMeters: CASTLE_WALL_METERS / 2,
        approach: approachFromGate(built, gatePoint),
        keep: castleApproachExclusion(built).map(p => p.outer)
      },
      diagnostics
    );
  if (!isHillCastle(settings)) gradeCastleApproach(built);
  const { plan, multiWard, fortFacilities } = vectorCastlePlan(
      built,
      settings,
      ring,
      gatePoint,
      !!fullCurtain || detached,
      settings.castle.moat ? undefined : motteSeat(built, ring, gatePoint, !!fullCurtain)
    ),
    // Wholly within: a stepped castle's precinct has bays a piece's corners alone do not tell.
    inside = (polygon: Point[]) =>
      polygon.every(p => containsRegion([feature.boundary], p)) &&
      !regionsExceed([{ outer: polygon, holes: [] }], [feature.boundary], 1e-5);
  const pieces: VectorFeature["pieces"] = [];
  const piece = (role: VectorFeature["pieces"][number]["role"], polygon: Point[], height: number, color: string) => {
    const ring = polygon.filter((p, i) => distance(p, polygon[(i + polygon.length - 1) % polygon.length]) > 1e-3);
    // Only simple footprints within the precinct are kept, as the document requires of every piece.
    if (ring.length >= 3 && ring.length <= 512 && simpleContour(ring, true) && inside(ring))
      pieces.push({
        id: `${CASTLE_FEATURE_ID}:piece:${pieces.length + 1}`,
        role,
        polygon: { outer: ring, holes: [] },
        heightMeters: height,
        color
      });
  };
  for (const c of plan.courtyards) piece("ground", c.polygon, 0.05, "#cfc3a8");
  if (multiWard) {
    piece("ground", multiWard.innerRing, multiWard.innerWardRiseMeters, "#dfd5bc");
    piece("structure", multiWard.innerRamp.polygon, Math.max(1, multiWard.innerWardRiseMeters * 0.5), "#b8ae96");
    if (multiWard.innerRamp.landing)
      piece("structure", multiWard.innerRamp.landing, multiWard.innerWardRiseMeters, "#b8ae96");
    const inner = multiWard.innerRing;
    const gateHalf = 2.25;
    for (let i = 0; i < inner.length; i++) {
      const a = inner[i];
      const b = inner[(i + 1) % inner.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 0.5) continue;
      if (pointSegmentDistance(multiWard.innerGate, a, b) < 0.5) {
        const s = ((multiWard.innerGate[0] - a[0]) * dx + (multiWard.innerGate[1] - a[1]) * dy) / len;
        const ux = dx / len;
        const uy = dy / len;
        for (const [s0, s1] of [
          [0, s - gateHalf],
          [s + gateHalf, len]
        ]) {
          if (s1 - s0 >= 0.5) {
            piece(
              "structure",
              strip([a[0] + ux * s0, a[1] + uy * s0], [a[0] + ux * s1, a[1] + uy * s1], 3.0),
              12 + multiWard.innerWardRiseMeters,
              "#777167"
            );
          }
        }
      } else {
        piece("structure", strip(a, b, 3.0), 12 + multiWard.innerWardRiseMeters, "#777167");
      }
    }
  }
  let keepKept = false;
  if (fortFacilities) {
    // The ways kept through the wards and the training yard: beaten ground no building stands on.
    for (const way of fortFacilities.circulation)
      for (const strip of way.strips)
        piece("ground", strip, way.wardId === "inner" && multiWard ? multiWard.innerWardRiseMeters : 0.06, "#c9b994");
    if (fortFacilities.trainingYard) piece("ground", fortFacilities.trainingYard, 0.06, "#c4b48c");
    const motteSlope = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon;
    const motteCentre = motteSlope && polygonCentroid(motteSlope);
    for (const f of fortFacilities.facilities) {
      const before = pieces.length;
      const isMotteKeep =
        plan.style === "motte-bailey" &&
        f.fortFacilityId === "fort.keep-tower.small" &&
        !!motteCentre &&
        distance(f.center, motteCentre) < 4;
      const height = Math.max(
        0,
        Math.min(100, isMotteKeep ? 12 : f.heightMeters + (onGround || isHillCastle(settings) ? 0 : f.elevationMeters))
      );
      piece("structure", f.footprint, height, isMotteKeep ? "#7a5f43" : f.bodyColor);
      if (f.fortFacilityId.startsWith("fort.keep-tower.") && pieces.length > before) keepKept = true;
    }
  } else {
    for (const b of plan.buildings) {
      const before = pieces.length;
      // A motte's keep is a timber tower on the mound, not a stone great tower.
      const height = plan.style === "motte-bailey" && b.kind === "main_keep" ? 12 : (BUILDING_HEIGHT[b.kind] ?? 9);
      piece("structure", b.polygon, height, plan.style === "motte-bailey" ? "#7a5f43" : "#8e887e");
      if (b.kind === "main_keep" && pieces.length > before) keepKept = true;
    }
  }
  const beforeTowers = pieces.length;
  const existingStructures = pieces.filter(p => p.role === "structure");
  for (const t of plan.towers) {
    // Skip towers whose centre overlaps an existing structure (e.g. a watchtower sitting on top of a keep).
    if (
      existingStructures.some(
        p => distance(polygonCentroid(p.polygon.outer), t.point) < 1.5 || pointInPolygon(t.point, p.polygon.outer)
      )
    )
      continue;
    piece(
      "structure",
      t.polygon ??
        (t.kind === "yagura_corner" ? squareTurret(ring, t.point, t.radius ?? 3.5) : undefined) ??
        Array.from({ length: 10 }, (_, i) => {
          const a = (i * Math.PI * 2) / 10,
            r = t.radius ?? 3;
          return [t.point[0] + Math.cos(a) * r, t.point[1] + Math.sin(a) * r] as Point;
        }),
      TOWER_HEIGHT[t.kind] ?? 14,
      t.kind === "wood_watchtower" ? "#6f5538" : t.kind === "star_bastion" ? "#8c8670" : "#7f796f"
    );
  }
  const towersKept = pieces.length - beforeTowers;
  // The works before the gate are not pieces: they may stand beyond the precinct, over the ditch, and the 2D view
  // draws them from the same `resolveFortGateWorks` as the 3D kit (`vectorCastleAssembly`'s `gateWorks`).
  // The timber bridge from the bailey up to the motte's summit (natural relief §2.2, P9h-2).
  const bridge = motteBridge(plan);
  if (bridge) piece("structure", strip(bridge.from, bridge.to, MOTTE_BRIDGE_METERS), 1, "#7a5f43");
  // The feature's corner towers stand where the style draws none; its plain keep gives way to the style's.
  const [plainKeep, ...corners] = (plain ?? feature.pieces).filter(p => p.role === "structure");
  if (!towersKept)
    for (const c of corners) pieces.push({ ...c, id: `${CASTLE_FEATURE_ID}:piece:${pieces.length + 1}` });
  // A style with buildings but no keep (a concentric castle's hall and chapel) keeps its court open (C4).
  if (!keepKept && plainKeep && !plan.buildings.length)
    pieces.push({ ...plainKeep, id: `${CASTLE_FEATURE_ID}:piece:${pieces.length + 1}` });
  if (pieces.some(p => p.role === "structure")) feature.pieces = pieces;
  raiseMotte(built, plan.ramparts);
  if (isHillCastle(settings)) return;
  raiseCastleDitches(built, plan.style, detached, !!settings.castle.moat, settings);
  // The ditch before the gate is spanned at the height its road was given (natural fort terrain §7).
  if (onGround) layFortGateBridge(built, vectorFortApproachPlan(built, settings), CASTLE_WALL_METERS / 2);
}

/**
 * The outpost search's input for the castle as it stands (scattered castle §3, §4): its way up from the gate, the
 * ground as it now is (the roadbed graded), the water, what an outpost keeps off and how far the gate's own works reach
 * down the road. Nothing for a castle without a way up or a gate.
 */
export function castleOutpostSearchInput(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings | undefined = doc.generation?.settings
): CastleOutpostSearchInput | undefined {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID],
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`],
    gate = curtain ? Object.values(doc.connections.gates).find(g => g.wallPathId === curtain.id) : undefined;
  if (!feature || !approach || !curtain || !gate) return undefined;
  const route = castleApproachLineFromGate(approach, evaluateAnchor(curtain, gate.anchor));
  if (!route || route.length < 2) return undefined;
  const terrain = vectorTerrain(doc),
    plan = vectorFortApproachPlan(doc, settings),
    works = [
      feature.boundary.outer,
      ...(plan ? [plan.reserve.outer, ...(plan.ditch ? [plan.ditch.footprint.outer] : [])] : [])
    ];
  // The gate's own works reach down the way up as far as its last point within them, near the gate.
  let worksEndMeters = 0,
    walked = 0;
  for (let i = 1; i < route.length && walked <= OUTPOST_WORKS_SEARCH_METERS; i++) {
    walked += distance(route[i - 1], route[i]);
    if (works.some(o => pointInPolygon(route[i], o))) worksEndMeters = walked;
  }
  return {
    route,
    ground: terrain.heightAt,
    blocked: p => terrain.waterAt(p) !== null,
    // What stands when the castle is raised: other features and placements. What is laid after it (the forest, the
    // camp, monasteries) keeps off the outposts (`castleOutpostReserve`), so a castle laid anew gets the same ones.
    obstacles: [
      ...works,
      ...Object.values(doc.environment?.features ?? {})
        .filter(f => f.id !== CASTLE_FEATURE_ID)
        .map(f => f.boundary.outer),
      ...Object.values(doc.placements).map(p => p.site.outer)
    ],
    roads: Object.values(doc.paths)
      .filter(p => p.role === "road" && p.id !== approach.id)
      .map(p => samplePath(p).map(q => q.point)),
    worksEndMeters
  };
}

/** How far down the way up the gate's works are looked for (scattered castle §3.2). */
const OUTPOST_WORKS_SEARCH_METERS = 200;

/**
 * The scattered castle's outposts laid along its way up (scattered castle §3–§5): a fort's stepped castle on its rock,
 * upland or mountain, whose way up comes down the rock's own slope. They are planned on the graded roadbed, their floors
 * raised, and the roadbed graded again to stand level over them. A castle that takes none is left as it was.
 */
function layCastleOutposts(doc: VectorCityDocument, settings: VectorGenerationSettings): void {
  const relief = doc.environment?.relief,
    rock = strongholdRock(doc),
    reliefClass = doc.context.fortStronghold?.reliefClass;
  if (
    !relief ||
    !rock ||
    rock.access?.length ||
    !reliefClass ||
    !CASTLE_OUTPOST_LIMITS[reliefClass].passes ||
    !relief.earthworks.some(w => isCastleTierId(w.id))
  )
    return;
  const input = castleOutpostSearchInput(doc, settings);
  if (!input) return;
  let outposts = planCastleOutposts(input, reliefClass);
  // Laid, the roadbed graded to their floors, and those the finished ground does not keep level (near a coast, which
  // shapes the ground after the earthworks) taken away and the rest laid again.
  for (let pass = 0; pass < OUTPOST_LAY_PASSES && outposts.length; pass++) {
    relief.earthworks = withCastleOutpostEarthworks(
      relief.earthworks.filter(w => w.id !== `${CASTLE_FEATURE_ID}:approach-grade`),
      outposts
    );
    invalidateVectorTerrain(doc);
    gradeCastleApproach(
      doc,
      outposts.filter(o => o.kind !== "tower")
    );
    const ground = vectorTerrain(doc).heightAt,
      kept = outposts.filter(o => castleOutpostFloorHolds(o, input.route, ground));
    if (kept.length === outposts.length) return;
    outposts = renumberCastleOutposts(kept);
  }
  // None kept, or none settled: the roadbed as it was before them.
  relief.earthworks = withCastleOutpostEarthworks(
    relief.earthworks.filter(w => w.id !== `${CASTLE_FEATURE_ID}:approach-grade`),
    []
  );
  invalidateVectorTerrain(doc);
  gradeCastleApproach(doc);
}

/** Outposts laid and checked against the finished ground at most this many times (scattered castle §5.2). */
const OUTPOST_LAY_PASSES = 3;

/**
 * Restyle the generated castle in place (P9h-1), as the mesh editor's castle style applies at once to its procedural
 * castles: the precinct, curtain, gate, approach and moat stay as they stand, and the works inside, the motte and the
 * castle's ditches are laid again in `style` (`auto` by period and culture). The generation's settings keep the style,
 * so the 3D view and a later generation follow it. A castle whose curtain was edited by hand is not the generation's
 * own and keeps its works; then nothing is returned.
 */
export function restyleVectorCastle(doc: VectorCityDocument, style: string): VectorCityDocument | undefined {
  const settings = doc.generation?.settings,
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  if (!settings?.castle || !doc.environment?.features[CASTLE_FEATURE_ID] || curtain?.origin !== "automatic")
    return undefined;
  const next = structuredClone(doc),
    castle = { ...settings.castle };
  if (style === "auto") delete castle.style;
  else castle.style = style;
  const restyled = { ...settings, castle };
  next.generation!.settings = restyled;
  const site = next.environment!.features[CASTLE_FEATURE_ID].boundary.outer,
    integrated = !pathIsClosed(curtain);
  // A motte raised on a level site made the relief for it; without the motte it goes again.
  const relief = next.environment!.relief,
    madeForMotte = !!relief && !relief.parts.length && relief.earthworks.every(w => w.ownerId === CASTLE_FEATURE_ID);
  // A stepped castle's precinct has bays an inset can split (`offset-split`): its curtain is then read on the precinct.
  let inner: Point[];
  try {
    inner = offsetRing(site, -recordedCurtainInset(site, curtain));
  } catch {
    inner = site;
  }
  const feature = next.environment!.features[CASTLE_FEATURE_ID],
    plain = plainDefensePieces(
      feature.boundary,
      inner,
      "castle",
      feature.settings.heightMeters,
      feature.settings.culture
    )
      .filter(p => !regionsExceed([p.polygon], [feature.boundary], 1e-5))
      .map((p, i) => ({ id: `${CASTLE_FEATURE_ID}:plain:${i}`, role: "structure" as const, ...p }));
  next.generation!.diagnostics = next.generation!.diagnostics.filter(d => d.code !== "castle-bastion-inner");
  layVectorCastleWorks(
    next,
    restyled,
    integrated ? inner : undefined,
    castle.placement === "detached",
    next.generation!.diagnostics,
    plain
  );
  // Its outposts are works: laid again from the way up, the same from the same way up and ground (scattered castle §6).
  layCastleOutposts(next, restyled);
  if (madeForMotte && !next.environment!.relief!.earthworks.length) delete next.environment!.relief;
  return next;
}
