/** The input of the 3D castle kit, read from the document. */

import type { CastleKitInput } from "@/buildings/fortresses/castleKit";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { castleApproachLeg, castleApproachLineFromGate, vectorFortApproachPlan } from "./castleApproach";
import {
  type CastleAssemblyOptions,
  castleAssemblyInput,
  type FortGateWorks,
  resolveFortGateWorks
} from "./castleAssembly";
import { footWall } from "./castleFooting";
import { CASTLE_FEATURE_ID, FORT_GATE_BRIDGE_ID, isCastlePostern } from "./castleIds";
import { CASTLE_MAX_CUT_METERS, castleCourt, footingGround } from "./castleLevels";
import { type CastleGateCourt, layGateCourt } from "./castleMasugata";
import { type LaidPlan, laidCastlePlan } from "./castlePlan";
import { APPROACH_DITCH_ID, APPROACH_PLATFORM_ID, CASTLE_WALL_METERS, MOTTE_DITCH_METERS } from "./castleProfile";
import { ringDistance, ringOutside } from "./castleRings";
import { castleTierLevelAt, castleTierWorks } from "./castleTierPlan";
import { type CastleTier, castleTiersFromEarthworks } from "./castleTiers";
import { computeFoundationSkirtDepth, computeSegmentSkirtDepth } from "./fortApproach";
import { type HillCastleLayout, hillCastleKit } from "./hillCastleWorks";

/**
 * The generated castle as the castle kit's parts (castle overhaul C6, §7.2), for the 3D view: its plan is laid out again
 * from the document as `raiseVectorCastle` laid it (the same curtain, gate, style and fitting), not saved. Absent when
 * the castle is not the generation's own (its curtain edited by hand) or its gate is gone. `baseMeters` is the level of
 * its court; a motte's summit stands on the raised ground, so the mound itself is not drawn.
 */
export function vectorCastleAssembly(doc: VectorCityDocument):
  | {
      input: CastleKitInput;
      baseMeters: number;
      terrace?: Point[];
      innerTerrace?: { ring: Point[]; topMeters: number };
      /** The works before the gate in plan coordinates, as the kit raises them (fort approach consistency §9). */
      gateWorks: FortGateWorks;
      /** The walled court inside a Japanese castle's gate, in plan coordinates. */
      gateCourt?: CastleGateCourt;
      /** The curtain round the inner ward and its gate, in plan coordinates, where the castle has two. */
      innerCurtain?: { ring: Point[]; gate?: Point };
      /**
       * The style's outworks as documents saved before 2026-12-13 hold them among the castle's pieces: the 2D view
       * leaves those pieces out and draws `gateWorks` instead.
       */
      legacyOutworkOutlines: Point[][];
      /** A Japanese hill castle's wards, fences, gates and ways, in plan coordinates. */
      hill?: HillCastleLayout;
    }
  | undefined {
  const laid = laidCastlePlan(doc);
  if (!laid) return undefined;
  const { plan, site, ring, gatePoint, integrated, curtain, mound, platform, multiWard, fortFacilities, hill } = laid;
  const terrain = vectorTerrain(doc),
    courtRelief = doc.environment?.relief
      ? {
          ...doc.environment.relief,
          earthworks: doc.environment.relief.earthworks.filter(
            w => w.id !== APPROACH_DITCH_ID && w.id !== APPROACH_PLATFORM_ID
          )
        }
      : undefined,
    courtTerrain = courtRelief
      ? vectorTerrain({ ...doc, environment: { ...doc.environment!, relief: courtRelief } })
      : terrain,
    // Keep the foundation terrace strictly under the castle's outer curtain wall so surrounding ascent roads
    // never clip or bury under an oversized precinct plinth.
    curtainBase = (() => {
      try {
        return offsetRing(ring, CASTLE_WALL_METERS / 2);
      } catch {
        return ring;
      }
    })(),
    range = courtTerrain.relief ? courtTerrain.groundRange(curtainBase) : undefined;
  // A stepped castle stands on its tiers (stepped castle §10.1): its base is the gate's tier, each part at its own.
  const tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []);
  const court = castleCourt(doc),
    footing = court && groundFooting(doc, plan, ring, gatePoint, court.levelMeters);
  let baseMeters = 0;
  if (court) baseMeters = court.levelMeters;
  else if (tiers.length) baseMeters = castleTierLevelAt(tiers, gatePoint);
  else if (platform?.kind === "platform") baseMeters = platform.levelMeters;
  else if (range) {
    if (mound && courtRelief) {
      // A motte's mound rises 5–9 m inside the site: sample the natural ground before earthworks so the bailey stands
      // on its own land rather than floating at the motte's summit.
      const natural = naturalHeightFunction(courtRelief),
        heights = curtainBase.map(natural),
        low = Math.min(...heights),
        high = Math.max(...heights);
      baseMeters = Math.max((low + high) / 2, high - CASTLE_MAX_CUT_METERS);
    } else baseMeters = Math.max((range.low + range.high) / 2, range.high - CASTLE_MAX_CUT_METERS);
  }
  const approachPlan = vectorFortApproachPlan(doc);
  const reliefNow = doc.environment?.relief;
  const hasActiveRelief = !!reliefNow && (reliefNow.parts.length > 0 || reliefNow.earthworks.length > 0);
  const needSkirt = hasActiveRelief || !!approachPlan;
  // Each stretch of curtain reads its own foot and the ground beyond its outer face (design doc 1 §4.3): a ditch dug
  // before one side deepens that side's skirt only.
  const wallSkirtMeters = footing
    ? (a: Point, b: Point) => footing.wallSkirt(a, b, terrain.heightAt)
    : needSkirt
      ? (a: Point, b: Point) => {
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 1e-6) return undefined;
          const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
            normal: Point = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len],
            outward: Point = pointInPolygon([mid[0] + normal[0], mid[1] + normal[1]], ring)
              ? [-normal[0], -normal[1]]
              : normal;
          return computeSegmentSkirtDepth(
            a,
            b,
            outward,
            tiers.length ? castleTierLevelAt(tiers, mid) : baseMeters,
            terrain.heightAt,
            CASTLE_WALL_METERS / 2 + 3
          );
        }
      : undefined;
  const towerSkirtMeters = needSkirt
    ? (point: Point) =>
        computeFoundationSkirtDepth(
          [point],
          footing ? footing.towerLevelAt(point) : tiers.length ? castleTierLevelAt(tiers, point) : baseMeters,
          terrain.heightAt,
          4.0
        )
    : undefined;
  // The road leaving the gate: its outwork lies along the road's initial straight leg and ends before it turns.
  const approachLeg = castleApproachLeg(doc.paths[`${CASTLE_FEATURE_ID}:approach`], gatePoint);
  // A motte at the bailey's edge: the bailey's palisade ends at the motte's ditch, which closes the bailey there.
  const curtainLine =
    mound?.kind === "mound" && plan.style === "motte-bailey"
      ? ringOutside(ring, mound.center, mound.baseRadiusMeters + MOTTE_DITCH_METERS)
      : undefined;
  // Where the town wall meets an integrated castle's outer curtain: the open town-side curtain's two ends.
  const curtainPoints = integrated ? samplePath(curtain).map(s => s.point) : [],
    wallJunctions =
      integrated && curtainPoints.length >= 2 ? [curtainPoints[0], curtainPoints[curtainPoints.length - 1]] : undefined,
    townWallWidthMeters = wallJunctions ? townWallWidthNear(doc, wallJunctions[0]) : undefined;
  const postern = integrated ? Object.values(doc.connections.gates).find(d => isCastlePostern(doc, d)) : undefined,
    posternPoint = postern && evaluateAnchor(doc.paths[postern.wallPathId], postern.anchor);
  const innerTerraceRing = multiWard
    ? (() => {
        try {
          return offsetRing(multiWard.innerRing, CASTLE_WALL_METERS / 2);
        } catch {
          return multiWard.innerRing;
        }
      })()
    : undefined;
  const approachOptions = approachLeg
      ? { approachTowards: approachLeg.towards, approachStraightMeters: approachLeg.straightMeters }
      : {},
    approachLine = castleApproachLineFromGate(doc.paths[`${CASTLE_FEATURE_ID}:approach`], gatePoint),
    spanBuilt = Object.hasOwn(doc.connections.bridges, FORT_GATE_BRIDGE_ID),
    gateWorks = resolveFortGateWorks(plan, ring, gatePoint, {
      ...approachOptions,
      ...(approachLine ? { approachLine } : {}),
      precinct: site,
      ...(approachPlan ? { approachPlan } : {}),
      spanBuilt
    }),
    legacyOutworkOutlines = resolveFortGateWorks(plan, ring, gatePoint, {
      ...approachOptions,
      precinct: site
    }).outworks.map(o => o.outline);
  const innerRing = plan.ramparts.find(r => r.kind === "inner_wall")?.polygon,
    innerGate = plan.defensiveGates.find(d => d.kind === "simple_gate" && d.innerGate)?.innerGate,
    gateCourt =
      plan.style === "japanese-shiro" && !hill
        ? layGateCourt({
            ring,
            gate: gatePoint,
            ...(innerRing && innerGate ? { inner: { ring: innerRing, gate: innerGate } } : {}),
            buildings: fortFacilities
              ? fortFacilities.facilities.map(f => ({
                  polygon: f.footprint,
                  keep: f.fortFacilityId.startsWith("fort.keep-tower.")
                }))
              : plan.buildings.map(b => ({
                  polygon: b.polygon,
                  keep: b.kind === "main_keep" || b.kind === "small_keep"
                })),
            towers: plan.towers
          })
        : undefined;
  const toGround = ([x, y]: Point): [number, number] => [x, -y];
  if (hill)
    return {
      baseMeters,
      gateWorks: { outworks: [], bridges: [] },
      legacyOutworkOutlines: [],
      hill,
      input: hillCastleKit(
        castleAssemblyInput(plan, ring, gatePoint, {
          id: CASTLE_FEATURE_ID,
          toGround,
          baseMeters,
          ...(fortFacilities ? { fortFacilities } : {})
        }),
        hill,
        baseMeters,
        toGround,
        terrain.heightAt
      )
    };
  return {
    baseMeters,
    gateWorks,
    ...(gateCourt ? { gateCourt } : {}),
    ...(innerRing ? { innerCurtain: { ring: innerRing, ...(innerGate ? { gate: innerGate } : {}) } } : {}),
    legacyOutworkOutlines,
    // A cliff-edged platform stands on its stone face; a court on a slope on its terrace (under the outer curtain only).
    // A stepped castle's tiers are the ground's own platforms.
    ...(tiers.length || footing
      ? {}
      : platform?.kind === "platform"
        ? platform.edge === "cliff"
          ? { terrace: curtainBase }
          : {}
        : range && !mound && range.high - range.low > 0.1
          ? { terrace: curtainBase }
          : {}),
    ...(multiWard && innerTerraceRing
      ? { innerTerrace: { ring: innerTerraceRing, topMeters: baseMeters + multiWard.innerWardRiseMeters } }
      : {}),
    input: castleAssemblyInput(plan, ring, gatePoint, {
      id: CASTLE_FEATURE_ID,
      toGround,
      baseMeters,
      ...(wallSkirtMeters ? { wallSkirtMeters } : {}),
      ...(towerSkirtMeters ? { towerSkirtMeters } : {}),
      ...(approachPlan ? { approachPlan } : {}),
      spanBuilt,
      ...(fortFacilities ? { fortFacilities } : {}),
      ...(gateCourt ? { gateCourt } : {}),
      ...(footing
        ? { tiers: footing.kitTiers(terrain.heightAt) }
        : tiers.length
          ? { tiers: castleKitTiers(tiers, ring, baseMeters) }
          : {}),
      ...(mound?.kind === "mound" ? { motteSummitMeters: Math.max(0, mound.summitMeters - baseMeters) } : {}),
      ...(curtainLine ? { curtainLine } : {}),
      ...approachOptions,
      ...(approachLine ? { approachLine } : {}),
      ...(wallJunctions ? { wallJunctions } : {}),
      ...(posternPoint ? { posternPoint } : {}),
      ...(townWallWidthMeters ? { townWallWidthMeters } : {}),
      ...(multiWard
        ? {
            innerWardRiseMeters: multiWard.innerWardRiseMeters,
            innerRamp: {
              from: multiWard.innerRamp.from,
              to: multiWard.innerRamp.to,
              gate: multiWard.innerRamp.gate,
              kind: multiWard.innerRamp.kind,
              widthMeters: multiWard.innerRamp.widthMeters
            }
          }
        : {}),
      // A castle on the town wall draws its whole curtain: the town wall's stretch along its field side gives way to
      // it in the 3D view (`vectorStructures`), so the field side is the castle's own wall, not a second one.
      precinct: site
    })
  };
}

/**
 * Where the parts of a castle on natural ground stand (natural fort terrain §5.2, 3): its curtain, and an inner one
 * where its style has it, stepping down the slope in stretches; towers and bastions on the highest ground they touch.
 */
function groundFooting(doc: VectorCityDocument, plan: LaidPlan, ring: Point[], gatePoint: Point, baseMeters: number) {
  const ground = footingGround(doc),
    outer = footWall(ring, [{ point: gatePoint, level: baseMeters }], ground),
    innerRing = plan.ramparts.find(r => r.kind === "inner_wall")?.polygon,
    innerGate = plan.defensiveGates.find(d => d.kind === "simple_gate" && d.innerGate)?.innerGate,
    inner = innerRing && footWall(innerRing, innerGate ? [{ point: innerGate }] : [], ground),
    // The curtain a point stands on: the inner one where it is nearer.
    wallOf = (p: Point) =>
      inner && innerRing && ringDistance(p, innerRing) < ringDistance(p, ring)
        ? { footing: inner, line: innerRing }
        : { footing: outer, line: ring },
    towerLevelAt = (p: Point) => wallOf(p).footing.towerLevelAt(p);
  return {
    towerLevelAt,
    wallSkirt: (a: Point, b: Point, heightAt: (p: Point) => number) => {
      const len = distance(a, b);
      if (len < 1e-6) return undefined;
      const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        { footing, line } = wallOf(mid),
        normal: Point = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len],
        outward: Point = pointInPolygon([mid[0] + normal[0], mid[1] + normal[1]], line)
          ? [-normal[0], -normal[1]]
          : normal;
      return computeSegmentSkirtDepth(a, b, outward, footing.levelAt(mid), heightAt, CASTLE_WALL_METERS / 2 + 3);
    },
    kitTiers: (heightAt: (p: Point) => number): NonNullable<CastleAssemblyOptions["tiers"]> => ({
      levelAt: p => outer.levelAt(p) - baseMeters,
      footing: {
        towerLevelAt: p => towerLevelAt(p) - baseMeters,
        ...(inner ? { innerLevelAt: (p: Point) => inner.levelAt(p) - baseMeters } : {}),
        bastion: outline => {
          const level = Math.max(...outline.map(ground), towerLevelAt(polygonCentroid(outline)));
          return {
            baseMeters: level - baseMeters,
            skirtMeters: computeFoundationSkirtDepth(outline, level, heightAt)
          };
        }
      },
      works: { breastworks: [], stairs: [] }
    })
  };
}

/** A stepped castle's tiers for its kit (stepped castle §6.3, §7): each floor over the base, and where they meet. */
function castleKitTiers(
  tiers: CastleTier[],
  ring: Point[],
  baseMeters: number
): NonNullable<CastleAssemblyOptions["tiers"]> {
  const works = castleTierWorks(tiers, ring);
  return {
    levelAt: p => castleTierLevelAt(tiers, p) - baseMeters,
    works: {
      breastworks: works.breastworks.map(b => ({ ...b, levelMeters: b.levelMeters - baseMeters })),
      stairs: works.stairs.map(st => ({
        ...st,
        fromMeters: st.fromMeters - baseMeters,
        toMeters: st.toMeters - baseMeters
      }))
    }
  };
}

/** The thickness of the town wall that passes nearest `point` (the castle's own paths apart). */
function townWallWidthNear(doc: VectorCityDocument, point: Point): number | undefined {
  let best = Infinity,
    width: number | undefined;
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "wall" || path.id.startsWith(`${CASTLE_FEATURE_ID}:`)) continue;
    for (const s of samplePath(path)) {
      const d = distance(s.point, point);
      if (d < best) {
        best = d;
        width = path.width.leftMeters + path.width.rightMeters;
      }
    }
  }
  return width;
}
