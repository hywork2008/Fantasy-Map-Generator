import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { buildVectorFeature } from "@/city-editor/generators/vector/featureBuild";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { distance, nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { ResolvedFortApproachMode } from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorReliefCastleLandformPart } from "@/city-editor/types/vector/relief";
import { castleApproachLeg, castleApproachLineFromGate, vectorFortApproachPlan } from "./castleApproach";
import { ascentRoute } from "./castleAscent";
import { resolveFortGateWorks } from "./castleAssembly";
import { facingSide, precinctSideToward, settleCastleFront } from "./castleFront";
import { castleTakesBlock } from "./castleGridSite";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "./castleIds";
import { townSideCurtain, townSideMoat } from "./castleIntegratedSite";
import { laidCastleSiteTerrain } from "./castleLandform";
import { castleCurtainBaseLevel, standsOnGround } from "./castleLevels";
import { BUILDING_HEIGHT, CASTLE_MOAT_METERS, castleCurtainInset, vectorCastleProfile } from "./castleProfile";
import { steppedCurtain } from "./castleStep";
import { layVectorCastleWorks } from "./castleWorks";
import { riverBridgeStructure } from "./ferries";
import {
  approachFallbackChain,
  desiredApproachStraightMeters,
  evaluateFortApproachFeasibility,
  type FeasibilityBarbicanInput,
  FORT_APPROACH_SPECS,
  resolveFortApproachMode
} from "./fortApproach";

/** A castle's curtain, gate and way as natural ground gave them (`findNaturalFortSite`). */
export interface NaturalCastleCourse {
  ring: Point[];
  gate: Point;
  /** From the gate to the road it joins. */
  way: Point[];
}

/**
 * Raise the castle on its reserved precinct once the streets exist (P4e): the curtain, gate, approach and moat
 * by the castle feature, and the works inside by the mesh editor's style builder on that curtain ring
 * (`buildFortressPlanOnRing`, style by period and culture as `resolveCastleStyle`). Its paths stay generated.
 */
export function raiseVectorCastle(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  /** Receives `castle-bastion-inner` when a bastioned citadel gives way inside the town (§5.1). */
  diagnostics: { code: string; entityId: string; severity: "warning" | "error"; reason?: string }[] = [],
  /** Optional callback receiving the resolved approach when `castle-approach-fallback` overrides the initial mode. */
  onResolvedApproach?: (mode: ResolvedFortApproachMode | "none") => void,
  /** The curtain, gate and way where natural ground gave them (`castle.footing: "ground"`). */
  natural?: NaturalCastleCourse
): VectorCityDocument {
  const site = doc.regions[CASTLE_SITE_ID];
  if (!site || !settings.castle) return doc;
  const boundary: VectorPolygon = { outer: site.outer, holes: site.holes },
    center: Point = [
      site.outer.reduce((n, p) => n + p[0], 0) / site.outer.length,
      site.outer.reduce((n, p) => n + p[1], 0) / site.outer.length
    ],
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({ p, d: Math.min(...samplePath(p).map(s => distance(s.point, center))) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
  // A castle on the town wall (§4.2): the wall runs round its curtain on the field side, so its own curtain is the
  // town side alone, and its moat runs along that side, stopping short of the town wall at both ends.
  const fullCurtain = natural?.ring ?? offsetRing(site.outer, -castleCurtainInset(doc, settings, true, site.outer)),
    townWall = doc.paths["auto-wall"],
    townSide =
      townWall &&
      townSideCurtain(
        fullCurtain,
        samplePath(townWall).map(s => s.point)
      ),
    moat =
      townSide && settings.castle.moat
        ? townSideMoat(
            site.outer,
            fullCurtain,
            townSide,
            samplePath(townWall).map(q => q.point)
          )
        : undefined,
    integrated = townSide ? { curtain: townSide, sharedWallId: townWall.id, ...(moat ? { moat } : {}) } : undefined;
  // A castle apart on a height (C7), or a fort on a hill/crag, is reached by a winding ascent road.
  const detached = settings.castle.placement === "detached";
  const landformPart = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  const hasCastleLandform = landformPart?.kind === "castle-landform";
  const useAscent = detached || (settings.settlement === "fort" && (hasCastleLandform || !!natural));
  // The bearing a fort's landform faces its gate on (§6), where it was raised for the gate approach.
  const landformFront =
    settings.settlement === "fort" && landformPart?.kind === "castle-landform" && landformPart.front
      ? landformPart.approachRadians
      : undefined;
  const baseInset = castleCurtainInset(doc, settings, !!integrated || detached, site.outer);
  if (landformFront !== undefined && !integrated)
    settleCastleFront(landformPart as VectorReliefCastleLandformPart, baseInset);
  const plannedTerrain = laidCastleSiteTerrain(doc, settings);
  const stepped =
    !natural && castleTakesBlock(doc, settings) && settings.castle.placement === "interior"
      ? steppedCurtain(
          offsetRing(site.outer, -Math.max(baseInset, settings.castle.moat ? CASTLE_MOAT_METERS + 6 : 0)),
          doc.site!.center
        )
      : undefined;
  delete doc.regions[CASTLE_SITE_ID];
  const plannedStyle = vectorCastleProfile(doc, settings, !!integrated || detached).profile.style;
  const hasWetMoat = !!settings.castle.moat;
  const initialApproachMode = !integrated
    ? settings.castle.resolvedApproach === "none"
      ? undefined
      : (settings.castle.resolvedApproach ??
        resolveFortApproachMode({
          explicit: settings.castle.approachMode,
          terrain: plannedTerrain,
          isFort: settings.settlement === "fort",
          isMotte: plannedStyle === "motte-bailey",
          hasMoat: hasWetMoat,
          seed: settings.seed
        }))
    : undefined;
  const straightExitRoute = (start: Point, target: Point, outDist: number): Point[] => {
    const centre: Point = [
      site.outer.reduce((n, q) => n + q[0], 0) / site.outer.length,
      site.outer.reduce((n, q) => n + q[1], 0) / site.outer.length
    ];
    const side = site.outer
      .map((a, i) => ({ a, b: site.outer[(i + 1) % site.outer.length] }))
      .sort((a, b) => pointSegmentDistance(start, a.a, a.b) - pointSegmentDistance(start, b.a, b.b))[0];
    const slen = distance(side.a, side.b) || 1;
    let normal: Point = [-(side.b[1] - side.a[1]) / slen, (side.b[0] - side.a[0]) / slen];
    if (normal[0] * (start[0] - centre[0]) + normal[1] * (start[1] - centre[1]) < 0) normal = [-normal[0], -normal[1]];
    const total = distance(start, target);
    const leg = Math.min(outDist, Math.max(baseInset + 4, total * 0.72));
    if (total <= leg + 2) return [start, target];
    return [start, [start[0] + normal[0] * leg, start[1] + normal[1] * leg], target];
  };
  const townRing = townWall && samplePath(townWall).map(s => s.point),
    reachedFrom = center,
    outsideNear = (road: VectorPath): Point | undefined =>
      natural
        ? natural.way.at(-1)
        : samplePath(road)
            .map(s => s.point)
            .filter(q => !townRing || !pointInPolygon(q, townRing))

            .sort((a, b) => distance(a, reachedFrom) - distance(b, reachedFrom))[0],
    tries = useAscent
      ? Object.values(doc.paths)
          .filter(p => p.role === "road")
          .map(p => ({ p, near: outsideNear(p) }))
          .filter(t => t.near)
          .sort((a, b) => distance(a.near!, reachedFrom) - distance(b.near!, reachedFrom))
          .slice(0, 4)
      : roads.map(({ p }) => ({ p, near: undefined as Point | undefined }));

  const buildForMode = (
    baseDoc: VectorCityDocument,
    modeSettings: VectorGenerationSettings,
    modeForRun: ResolvedFortApproachMode | undefined
  ): VectorCityDocument | undefined => {
    const origins = new Map(Object.values(baseDoc.paths).map(p => [p.id, p.origin]));
    const desiredStraight = desiredApproachStraightMeters(modeForRun);
    const civic = Object.values(baseDoc.environment?.features ?? {})
        .filter(f => f.id.startsWith("feature:civic-"))
        .map(f => f.boundary),
      crossesCivic = (candidate: VectorCityDocument) => {
        const approach = candidate.paths[`${CASTLE_FEATURE_ID}:approach`];
        return !!approach && civic.length > 0 && regionsOverlap([pathSurface(approach)], civic, 0.5);
      };
    const needCustomApproach = useAscent || desiredStraight > baseInset + 6;
    let built: VectorCityDocument | undefined;
    let fallback: VectorCityDocument | undefined;
    // The ascent's search does not know which way the straight leg from the gate runs, so its gentlest way may double
    // back on it and lie on no road: once every road's does, each is searched again for a way that lies, before the
    // plain straight approach, whose short leg leaves no straight run beyond a barbican (fort approach consistency B4).
    for (const { p, near, midGate, straightAscent, skipFolded } of [
      ...tries.map(t => ({ ...t, midGate: true, straightAscent: false, skipFolded: false })),
      ...(useAscent && !natural
        ? tries.map(t => ({ ...t, midGate: true, straightAscent: false, skipFolded: true }))
        : []),
      ...(needCustomApproach && !natural
        ? tries.map(t => ({ ...t, midGate: true, straightAscent: true, skipFolded: false }))
        : []),
      ...(useAscent ? [] : tries.map(t => ({ ...t, midGate: false, straightAscent: false, skipFolded: false })))
    ]) {
      if (built) break;
      try {
        built = buildVectorFeature(
          baseDoc,
          {
            kind: "castle",
            boundary,
            roadId: p.id,
            density: 0,
            heightMeters: BUILDING_HEIGHT.main_keep,
            activity: "closed",
            culture: modeSettings.wallMaterial === "wood" ? "timber" : "stone",
            moatWidthMeters:
              modeSettings.castle!.moat && (!integrated || integrated.moat) && !detached ? CASTLE_MOAT_METERS : 0,
            ...(near ? { accessNear: near } : {}),
            ...(midGate
              ? {
                  gateNear: natural
                    ? natural.gate
                    : landformFront && !integrated
                      ? precinctSideToward(site.outer, landformFront)
                      : facingSide(
                          integrated ? integrated.curtain : site.outer,
                          near ?? evaluateAnchor(p, nearestRoadAnchor(p, center)),
                          !!integrated
                        )
                }
              : {}),
            ...(needCustomApproach && !straightAscent
              ? {
                  approachVia: (start: Point, target: Point) => {
                    if (natural) return [start, ...natural.way.slice(1, -1), target];
                    const fullInset = castleCurtainInset(baseDoc, modeSettings, true, site.outer);
                    if (useAscent) {
                      const outDist = Math.max(
                        fullInset + 6,
                        Math.min(
                          desiredStraight || fullInset + 6,
                          Math.max(fullInset + 6, distance(start, target) * 0.72)
                        )
                      );
                      return ascentRoute(
                        baseDoc,
                        start,
                        target,
                        site.outer,
                        fullInset + 6,
                        outDist,
                        modeSettings.settlement === "fort",
                        !!modeForRun && FORT_APPROACH_SPECS[modeForRun].ditchWidthMeters > 0,
                        fullInset,
                        skipFolded
                      );
                    }
                    return straightExitRoute(start, target, desiredStraight);
                  }
                }
              : {}),
            curtainInsetMeters: baseInset,
            ...(natural ? { curtainRing: natural.ring } : stepped ? { curtainRing: stepped } : {}),
            ...(integrated ? { integrated } : {})
          },
          CASTLE_FEATURE_ID
        );
        if (built && crossesCivic(built)) {
          fallback ??= built;
          built = undefined;
        }
      } catch {
        // the next road
      }
    }
    built ??= fallback;
    if (!built) return undefined;
    if (stepped)
      for (const bridge of Object.values(built.connections.bridges))
        if (bridge.roadPathId === `${CASTLE_FEATURE_ID}:approach`) bridge.structure = riverBridgeStructure(built);
    for (const path of Object.values(built.paths))
      if (path.id.startsWith(`${CASTLE_FEATURE_ID}:`)) path.origin = "automatic";
      else if (origins.has(path.id)) path.origin = origins.get(path.id)!;
    return built;
  };

  // An approach mode asked for that the site terrain cannot carry gave way to another, or to none (fort approach
  // consistency §5.3): said, with the terrain, the mode asked for and the one laid (`none` for the style's gate alone).
  const askedApproach = settings.castle.approachMode ?? "auto";
  if (!integrated && askedApproach !== "auto" && askedApproach !== initialApproachMode)
    diagnostics.push({
      code: "castle-approach-incompatible",
      entityId: `${CASTLE_FEATURE_ID}:approach`,
      severity: "warning",
      reason: `${plannedTerrain}/${askedApproach}/${initialApproachMode ?? "none"}`
    });

  let finalBuilt: VectorCityDocument | undefined;
  let finalMode = initialApproachMode;
  let finalSettings = settings;

  const tryFallbackLoop = !!natural && !integrated && initialApproachMode !== undefined;

  if (tryFallbackLoop && initialApproachMode) {
    const chain = approachFallbackChain(initialApproachMode, plannedTerrain, hasWetMoat);
    let firstFailedRules: string[] = [];
    for (let idx = 0; idx < chain.length; idx++) {
      const candidateMode = chain[idx];
      const candidateSettings: VectorGenerationSettings =
        candidateMode === initialApproachMode
          ? settings
          : {
              ...settings,
              castle: { ...settings.castle, resolvedApproach: candidateMode ?? "none" }
            };
      const candidateBase = structuredClone(doc);
      const candidateBuilt = buildForMode(candidateBase, candidateSettings, candidateMode);
      if (!candidateBuilt) {
        if (!firstFailedRules.length) firstFailedRules = ["unbuilt"];
        continue;
      }
      const candidateDiagnostics: { code: string; entityId: string; severity: "warning" | "error"; reason?: string }[] =
        [];
      layVectorCastleWorks(candidateBuilt, candidateSettings, undefined, detached, candidateDiagnostics);

      const approachPlan = candidateMode ? vectorFortApproachPlan(candidateBuilt, candidateSettings) : undefined;
      const curtainPath = candidateBuilt.paths[`${CASTLE_FEATURE_ID}:curtain`];
      const approachPath = candidateBuilt.paths[`${CASTLE_FEATURE_ID}:approach`];
      const gate = Object.values(candidateBuilt.connections.gates).find(g => g.wallPathId === curtainPath?.id);

      let failedRules: string[] = [];
      if (curtainPath && approachPath && gate) {
        const sampledCurtain = samplePath(curtainPath).map(s => s.point);
        const cleanRing = (
          distance(sampledCurtain[0], sampledCurtain.at(-1)!) < 1e-6 ? sampledCurtain.slice(0, -1) : sampledCurtain
        ).filter((p, i, a) => distance(p, a[(i + a.length - 1) % a.length]) > 1e-6);
        const gatePoint = evaluateAnchor(curtainPath, gate.anchor);
        const leg = castleApproachLeg(approachPath, gatePoint);
        const outward: Point = leg ? [leg.towards[0] - gatePoint[0], leg.towards[1] - gatePoint[1]] : [1, 0];
        const gateLevelMeters = castleCurtainBaseLevel(candidateBuilt, candidateSettings, cleanRing, gatePoint);
        const moatPath = candidateBuilt.paths[`${CASTLE_FEATURE_ID}:moat`];
        const moatObstacle = moatPath
          ? {
              line: samplePath(moatPath).map(s => s.point),
              halfWidthMeters: (moatPath.width.leftMeters + moatPath.width.rightMeters) / 2
            }
          : undefined;
        let styleOutworks: FeasibilityBarbicanInput[] | undefined;
        if (!approachPlan?.viaduct && !approachPlan?.outerBarbican) {
          const styled = vectorCastleProfile(candidateBuilt, candidateSettings, detached);
          const styledPlan = buildFortressPlanOnRing(cleanRing, gatePoint, styled.profile);
          const gw = resolveFortGateWorks(styledPlan, cleanRing, gatePoint, {
            ...(leg ? { approachTowards: leg.towards, approachStraightMeters: leg.straightMeters } : {}),
            approachLine: castleApproachLineFromGate(approachPath, gatePoint),
            precinct: boundary.outer
          });
          styleOutworks = gw.outworks
            .filter(w => w.source === "style")
            .map(w => ({
              source: "style" as const,
              outline: w.outline,
              passages: [w.passages[0], w.passages[1] ?? w.passages[0]] as [Point, Point],
              widthMeters: w.widthMeters,
              baseMeters: gateLevelMeters,
              skirtMeters: 0
            }));
        }
        const evalTerrain = vectorTerrain(candidateBuilt);
        failedRules = evaluateFortApproachFeasibility({
          plan: approachPlan,
          styleOutworks,
          moatObstacle,
          gatePoint,
          outward,
          gateLevelMeters,
          groundAt: evalTerrain.heightAt,
          curtain: {
            line: pathIsClosed(curtainPath) ? [...sampledCurtain, sampledCurtain[0]] : sampledCurtain,
            halfWidthMeters: (curtainPath.width.leftMeters + curtainPath.width.rightMeters) / 2
          },
          approachLine: samplePath(approachPath).map(s => s.point),
          approachWidthMeters: approachPath.width.leftMeters + approachPath.width.rightMeters,
          otherRoads: Object.values(candidateBuilt.paths)
            .filter(p => p.role === "road" && p.id !== `${CASTLE_FEATURE_ID}:approach`)
            .map(p => ({
              line: samplePath(p).map(s => s.point),
              widthMeters: p.width.leftMeters + p.width.rightMeters
            }))
        });
      }

      // On natural ground a bridge stands over its ditch: with no room to dig one, the gate takes another approach.
      if (standsOnGround(candidateSettings) && approachPlan?.missing.includes("ditch"))
        failedRules = [...failedRules, "unditched"];

      if (failedRules.length === 0 || idx === chain.length - 1) {
        finalBuilt = candidateBuilt;
        finalMode = candidateMode;
        finalSettings = candidateSettings;
        diagnostics.push(...candidateDiagnostics);
        if (candidateMode !== initialApproachMode) {
          const failedTag = (firstFailedRules.length ? firstFailedRules.join(".") : "unfeasible").replace(
            /[^A-Za-z0-9:._/-]/g,
            "_"
          );
          const reason = `${initialApproachMode}/${candidateMode ?? "none"}/${failedTag}`.slice(0, 128);
          onResolvedApproach?.(candidateMode ?? "none");
          diagnostics.push({
            code: "castle-approach-fallback",
            entityId: `${CASTLE_FEATURE_ID}:approach`,
            severity: "warning",
            reason
          });
        }
        break;
      }
      if (!firstFailedRules.length) firstFailedRules = failedRules;
    }
  } else {
    const built = buildForMode(doc, settings, initialApproachMode);
    if (!built) return doc;
    layVectorCastleWorks(built, settings, integrated ? fullCurtain : undefined, detached, diagnostics);
    finalBuilt = built;
  }

  if (!finalBuilt) return doc;

  // The gate approach the mode calls for (design doc 1 §4.1): a structure that could not be laid is said, not dropped
  // silently. A castle on the town wall takes no approach of its own: a mode asked for there is said too.
  if (finalMode || (integrated && (settings.castle.approachMode ?? "auto") !== "auto")) {
    const approachPlan = vectorFortApproachPlan(finalBuilt, finalSettings),
      entityId = `${CASTLE_FEATURE_ID}:approach`;
    if (!approachPlan) diagnostics.push({ code: "castle-approach-unavailable", entityId, severity: "warning" });
    else
      for (const part of approachPlan.missing)
        diagnostics.push({ code: `castle-approach-${part}-unplaced`, entityId, severity: "warning" });
  }
  return finalBuilt;
}
