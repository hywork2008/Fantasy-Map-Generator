import { pointInPolygon } from "@/city-editor/generators/geom";
import { rebuildRoadGraph, setWallCircuit } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { boulevard } from "./streetRuns";
import { INNER_WALL_ID, TOWN_WALL_ID, type TownWallOutlines, type WallTurn } from "./townWallOutlines";
import { extendApproachesThroughWall, gateWall, wallCrossingsFit } from "./wallCrossings";
import { isVectorWallShape } from "./wallShape";

/** An old-town wall to be cut into the streets once they are laid (outer-first, the mesh editor's historical order). */
export interface DeferredInnerWall {
  make: (scale: number, turn?: number) => VectorPath;
  /** The outer wall's circuit. */
  parent: string;
  scale: number;
  turns: boolean;
}
/** The old-town wall drawn with its outer wall on `next`: razed to a boulevard, gated before the streets, or put off. */
export function layInnerWall(
  next: VectorCityDocument,
  settings: VectorGenerationSettings,
  inner: NonNullable<VectorGenerationSettings["innerWall"]>,
  innerScale: number,
  center: Point,
  { wallPath, ringAt, preset }: Pick<TownWallOutlines, "wallPath" | "ringAt" | "preset">,
  { rotation, scale: outerScale }: WallTurn,
  extended: Set<string>
): { document: VectorCityDocument; deferred?: DeferredInnerWall } {
  const innerId = INNER_WALL_ID,
    shape = settings.wall;
  let deferredInner: DeferredInnerWall | undefined;
  const outerCircuit = Object.values(next.connections.circuits).find(c => c.pathId === TOWN_WALL_ID)!.id;
  if (inner.state === "razed") {
    // A razed old-town wall leaves its line as a boulevard as wide as the main roads (mesh editor §4.3),
    // broken where water runs through it.
    const line = next.paths[innerId];
    delete next.paths[innerId];
    boulevard(next, line, settings, extended);
  } else if (inner.order === "inner-first") {
    // The old town is walled before any street: gates open only where the approaches run in, and the
    // streets reach the old town through them (mesh editor inner-first).
    next = setWallCircuit(next, innerId, outerCircuit);
    extendApproachesThroughWall(next, innerId, center, settings, extended);
    next = gateWall(next, innerId, settings);
  } else {
    // Outer-first, the mesh editor's historical order: the old-town wall is cut into the streets
    // afterwards, with a gate wherever a street crosses it.
    const turned = rotation;
    deferredInner = {
      make: (scale, turn = 0) =>
        isVectorWallShape(shape)
          ? wallPath(curveSource(ringAt(turned + turn, innerScale * outerScale * scale), "polyline", true), innerId)
          : preset(innerId, innerScale * outerScale * scale),
      parent: outerCircuit,
      scale: innerScale,
      turns: isVectorWallShape(shape)
    };
    delete next.paths[innerId];
  }
  return { document: next, deferred: deferredInner };
}
/** The put-off old-town wall cut into the laid streets, or reported where no line takes its gates. */
export function cutInnerWall(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  deferredInner: DeferredInnerWall,
  diagnostics: VectorGeneration["diagnostics"]
): VectorCityDocument {
  // The line is eased in or out a little until every street crosses it steeply, clear of its corners, of the
  // next gate and of protected sites; the streets were laid without it.
  const crossers = Object.values(doc.paths).filter(p => p.role === "road" || p.role === "river"),
    blocked = [...vectorOccupiedSites(doc, "reserved"), ...featureReservations(doc)],
    // The old town takes in the civic centre, so the line may also grow until it clears those sites.
    // A polygonal old town may also turn a little on its own, so that a river or street that meets it at a corner
    // (a meandering river does so more often) crosses a side instead; unturned lines come first.
    turns = deferredInner.turns ? [0, 0.12, -0.12, 0.24, -0.24] : [0],
    candidates = turns.flatMap(turn =>
      [0, ...Array.from({ length: 40 }, (_, i) => (i % 4 === 3 ? -1 : 1) * 0.02 * (1 + (i >> 1)))]
        .filter(d => deferredInner.scale * (1 + d) <= 0.9)
        .map(d => deferredInner.make(1 + d, turn))
    ),
    // A line clear of the civic sites is preferred; one through a precinct too large for the old town comes next.
    // A line whose gates still fail validation gives way to the next one.
    clear = candidates.filter(c => wallCrossingsFit(c, crossers, settings, blocked)),
    // The square and the great church are the old town's own: a line that leaves either outside comes after.
    civic = Object.values(doc.environment?.features ?? {})
      .filter(f => f.id.startsWith("feature:civic-"))
      .flatMap(f => f.boundary.outer),
    holdsCentre = (line: VectorPath) => {
      const ring = samplePath(line).map(s => s.point);
      return civic.every(p => pointInPolygon(p, ring));
    },
    ordered = [
      ...clear.filter(holdsCentre),
      ...clear.filter(c => !holdsCentre(c)),
      ...candidates.filter(c => !clear.includes(c) && wallCrossingsFit(c, crossers, settings, blocked, true))
    ];
  let placed = false;
  for (const path of ordered)
    try {
      let next = structuredClone(doc);
      next.paths[path.id] = path;
      next = setWallCircuit(next, path.id, deferredInner.parent);
      next = gateWall(next, path.id, settings);
      rebuildRoadGraph(next);
      assertVectorDocument(next);
      doc = next;
      placed = true;
      break;
    } catch {
      // the next line
    }
  // As the mesh editor's single-wall fallback: no line through the streets takes gates cleanly, so the town
  // keeps its outer wall alone.
  if (!placed) diagnostics.push({ code: "inner-wall-unplaced", entityId: "auto-inner-wall", severity: "warning" });
  return doc;
}
