import { pointInPolygon } from "@/city-editor/generators/geom";
import { setWallCircuit } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { ringDistance } from "@/city-editor/generators/vector/geometry/rings";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { ResolvedCastlePlacementMode } from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { CASTLE_SITE_ID } from "./castleIds";
import { integratedVectorCastleSite } from "./castleIntegratedSite";
import { isWallIntegratedPlacement } from "./castlePlacementMode";
import { castleCurtainInset } from "./castleProfile";
import { spreadApproaches, squareWallCrossings } from "./gateApproaches";
import { type DeferredInnerWall, layInnerWall } from "./innerWall";
import {
  addTownDitch,
  addTownMoat,
  MOAT_BERM_METERS,
  TOWN_DITCH_ID,
  TOWN_MOAT_WIDTH_METERS,
  townMoatHoldsWater
} from "./townMoat";
import { TOWN_MOAT_ID } from "./townMoatIds";
import {
  INNER_WALL_ID,
  TOWN_WALL_ID,
  type TownWallFrame,
  type TownWallOutlines,
  townWallFrame,
  townWallOutlines,
  type WallTurn
} from "./townWallOutlines";
import { extendApproachesThroughWall, gateWall } from "./wallCrossings";
import { isVectorWallShape, vectorUnitWallRing } from "./wallShape";

/** The castle a town wall is asked to take on its line. */
export interface WallCastleRequest {
  preferred: ResolvedCastlePlacementMode | undefined;
  order: readonly ResolvedCastlePlacementMode[];
  avoid: VectorPolygon[] | undefined;
  unplaced: boolean | undefined;
}
export interface PlacedTownWall {
  document: VectorCityDocument;
  /** A bastioned wall's bastions, as many as its size needs (`vectorBastionCount`). */
  sides: number | undefined;
  /** The old-town wall to cut into the streets once they are laid. */
  deferredInner: DeferredInnerWall | undefined;
  castlePlacement: ResolvedCastlePlacementMode | undefined;
  /** A wall holding a share of the town (P9h-3): the line it would take round the whole town. */
  wallTown: Point[] | undefined;
}
/**
 * The town wall with its gates, moat, castle and old-town wall: the first outline that takes them all stands. Each try
 * works on a copy; `extended` gains the roads continued through the wall that stands. Throws where no outline fits.
 */
export function placeTownWall(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  extended: Set<string>,
  castleRequest: WallCastleRequest,
  diagnostics: VectorGeneration["diagnostics"]
): PlacedTownWall {
  const frame = townWallFrame(doc, settings),
    { center, half, halfY, wallScale, sides, openCoast, inner, innerScale } = frame,
    id = TOWN_WALL_ID,
    innerId = INNER_WALL_ID,
    shape = settings.wall;
  let deferredInner: DeferredInnerWall | undefined,
    resolvedCastlePlacement: ResolvedCastlePlacementMode | undefined,
    wallTown: Point[] | undefined;
  // Approaches that would gate the wall close together join outside it, so the gates spread round the wall (U1).
  {
    const reach = Math.max(half, halfY);
    for (const m of spreadApproaches(doc, center, reach, reach + Math.max(30, reach * 0.3))) extended.add(m.roadId);
  }
  const plan = townWallOutlines(doc, settings, frame, extended),
    { attempts, resized, holdsCivic, wallPath, ringAt, outerSource, preset } = plan;
  const start = doc;
  let failure: unknown,
    /** The wall that stands took a dry ditch: its ground slopes too much for a moat. */
    dryDitch = false;
  // A town moat that no rotation can bridge squarely gives way to the wall alone, as the mesh editor's
  // fallback drops a moat it cannot fit.
  if (openCoast && settings.innerWall)
    diagnostics.push({ code: "inner-wall-unplaced", entityId: innerId, severity: "warning" });
  if (openCoast && settings.townMoat)
    diagnostics.push({ code: "town-moat-unplaced", entityId: TOWN_MOAT_ID, severity: "warning" });
  for (const withMoat of settings.townMoat && !openCoast ? [true, false] : [false]) {
    failure = undefined;
    if (!withMoat && settings.townMoat && !openCoast)
      diagnostics.push({ code: "town-moat-unplaced", entityId: TOWN_MOAT_ID, severity: "warning" });
    // A bastioned town's roads enter through its curtains where any turn allows it; otherwise through a bastion,
    // whose ground then stays open (`reserveVectorBastions`).
    function* outlines() {
      yield* attempts;
      if (!withMoat) yield* resized();
    }
    function* tries() {
      for (const curtainGates of shape === "bastioned" ? [true, false] : [false])
        for (const a of outlines()) yield { ...a, curtainGates };
    }
    for (const { rotation, scale: outerScale, curtainGates } of tries()) {
      try {
        const tried = new Set(extended);
        let next = structuredClone(start);
        if (isVectorWallShape(shape)) {
          next.paths[id] = wallPath(outerSource(rotation, outerScale));
          if (inner)
            next.paths[innerId] = wallPath(
              curveSource(ringAt(rotation, innerScale * outerScale), "polyline", true),
              innerId
            );
        } else {
          next.paths[id] = preset(id, outerScale);
          if (inner) next.paths[innerId] = preset(innerId, innerScale * outerScale);
        }
        if (!holdsCivic(next.paths[id])) throw new Error("wall-share-civic");
        const wallCastlePlacement = standCastleOnWall(next, settings, castleRequest, plan, {
          rotation,
          scale: outerScale
        });
        const outerClosed = pathIsClosed(next.paths[id]);
        if (outerClosed) next = setWallCircuit(next, id);
        if (isVectorWallShape(shape) || inner) extendApproachesThroughWall(next, id, center, settings, tried);
        // With a moat the straight run reaches past it, so its bridge stands on one straight piece of road.
        squareWallCrossings(next, id, withMoat ? MOAT_BERM_METERS + TOWN_MOAT_WIDTH_METERS + 10 : undefined);
        next = gateWall(next, id, settings);
        assertGatesApart(next, id);
        if (wallCastlePlacement && next.regions[CASTLE_SITE_ID]) {
          const castleSite = next.regions[CASTLE_SITE_ID];
          let curtainRing: Point[];
          try {
            curtainRing = offsetRing(castleSite.outer, -castleCurtainInset(next, settings, true, castleSite.outer));
          } catch {
            curtainRing = castleSite.outer;
          }
          const castleCourt: VectorPolygon = { outer: curtainRing, holes: [] };
          if (
            Object.values(next.paths).some(
              p => p.role === "road" && regionsOverlap([pathSurface(p)], [castleCourt], 1e-5)
            )
          )
            throw new Error("road-crosses-castle");
        }
        if (curtainGates) assertCurtainGates(next, id, settings, frame, { rotation, scale: outerScale });
        dryDitch = false;
        if (withMoat) {
          dryDitch = !townMoatHoldsWater(next, id);
          next = dryDitch ? addTownDitch(next, id) : addTownMoat(next, id, settings);
          assertVectorDocument(next);
        }
        deferredInner = undefined;
        if (inner) {
          const laid = layInnerWall(
            next,
            settings,
            inner,
            innerScale,
            center,
            plan,
            { rotation, scale: outerScale },
            tried
          );
          next = laid.document;
          deferredInner = laid.deferred;
        }
        doc = next;
        resolvedCastlePlacement = wallCastlePlacement;
        for (const road of tried) extended.add(road);
        // The line the wall would take round the whole town bounds its residential outskirts (P9h-3).
        if (wallScale < 1)
          wallTown = isVectorWallShape(shape)
            ? ringAt(rotation, 1 / wallScale)
            : samplePath(preset("wall-town", 1 / wallScale)).map(q => q.point);
        failure = undefined;
        break;
      } catch (error) {
        failure ??= error;
      }
    }
    if (!failure) break;
  }
  if (failure) throw failure;
  if (dryDitch) diagnostics.push({ code: "town-moat-dry", entityId: TOWN_DITCH_ID, severity: "warning" });
  return { document: doc, sides, deferredInner, castlePlacement: resolvedCastlePlacement, wallTown };
}
/** A castle integrated with the town wall (ce-meshless-castle-placement-variants.md §4.2):
 * tries `inner-wall` (4), `outer-wall` (2), or `straddling` (3) in the resolved order before gates are made. */
function standCastleOnWall(
  next: VectorCityDocument,
  settings: VectorGenerationSettings,
  request: WallCastleRequest,
  { wallPath, outerRing, openLine }: TownWallOutlines,
  { rotation, scale: outerScale }: WallTurn
): ResolvedCastlePlacementMode | undefined {
  const id = TOWN_WALL_ID;
  if (
    settings.castle &&
    request.preferred &&
    isWallIntegratedPlacement(request.preferred) &&
    !request.unplaced &&
    isVectorWallShape(settings.wall)
  ) {
    const wallModes = request.order.filter(isWallIntegratedPlacement);
    for (const mode of wallModes) {
      const castle = integratedVectorCastleSite(
        next,
        settings,
        outerRing(rotation, outerScale),
        request.avoid,
        ring => {
          if (!pathIsClosed(next.paths[id])) {
            const open = openLine(ring, outerScale);
            return open && { wall: open, closed: false };
          }
          return { wall: ring, closed: true };
        },
        mode
      );
      if (castle) {
        next.paths[id] = wallPath(curveSource(castle.wall, "polyline", castle.closed));
        next.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...castle.site };
        return mode;
      }
    }
  }
  return undefined;
}
/** Two gates whose openings overlap (a meander grazing the wall, in and out) fail validation: the next turn. */
function assertGatesApart(next: VectorCityDocument, id: string) {
  const openings = Object.values(next.connections.gates)
    .filter(g => g.wallPathId === id)
    .map(g => ({ at: evaluateAnchor(next.paths[id], g.anchor), width: g.widthMeters }));
  if (openings.some((g, i) => openings.slice(i + 1).some(h => distance(g.at, h.at) < (g.width + h.width) / 2 + 1)))
    throw new Error("gate-overlap");
}
/** A road enters a bastioned town through a curtain: the bastion is the gun platform, and its narrow gorge
 * can leave a road through it no way on to the streets. */
function assertCurtainGates(
  next: VectorCityDocument,
  id: string,
  settings: VectorGenerationSettings,
  { center, half, halfY, sides }: TownWallFrame,
  { rotation, scale: outerScale }: WallTurn
) {
  const unit = vectorUnitWallRing(settings.seed, "bastioned", sides, rotation).map(
      ([x, y]) => [center[0] + x * half * outerScale, center[1] + y * halfY * outerScale] as Point
    ),
    bastions = Array.from({ length: unit.length / 5 }, (_, i) => unit.slice(i * 5, i * 5 + 5));
  for (const gate of Object.values(next.connections.gates))
    if (gate.wallPathId === id && gate.kind === "passage") {
      const at = evaluateAnchor(next.paths[id], gate.anchor);
      if (bastions.some(b => pointInPolygon(at, b) || ringDistance(at, b) < gate.widthMeters / 2))
        throw new Error("gate-in-bastion");
    }
}
