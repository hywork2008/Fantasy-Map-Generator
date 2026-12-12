import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { CityDocument, EdgeRef, Id, Point } from "@/city-editor/types/document";
import { BRIDGE_BANK_SEAT, riverRibbons } from "./bridgeDeck";
import { featureGroupVertices } from "./features";
import {
  angleBetween,
  CLEAN_JUNCTION_DEGREES,
  exteriorDirection,
  frameRoadApproachBend
} from "./generation/routing/frameRoadConnection";
import { pointInPolygon, segmentSegmentHit, segmentsIntersect } from "./geom";
import {
  createVertexMovePreflight,
  createVertexMoveSession,
  edgeBetween,
  edgePoints,
  edgeRefFor,
  facePoints,
  faceVertices,
  incidentEdges,
  incidentFaces,
  insertEdgeVertex,
  moveVertices,
  splitFace
} from "./mesh";
import { explainGeneratedCrossingFailures, gateRoadDeviationDegrees, onFixedCrossingApproach } from "./passages";

/** Crossing-failure count per document. A trial compares its moved copy against the working
 * document, which stays the same object until a trial is accepted, so count that one once.
 * Documents are never mutated in place here (`moveVertices` returns a clone). */
const failureCounts = new WeakMap<CityDocument, number>();
function crossingFailureCount(document: CityDocument): number {
  return probed("crossingFailureCount", () => crossingFailureCountUnprobed(document));
}

function crossingFailureCountUnprobed(document: CityDocument): number {
  let count = failureCounts.get(document);
  if (count === undefined) {
    count = explainGeneratedCrossingFailures(document).length;
    failureCounts.set(document, count);
  }
  return count;
}

import { hasStraightBridgeLead } from "./frameRoads";
import { probed } from "./meshOpProbe";
import { defaultRoadWidthMeters, townExtentMeters } from "./settlementExtent";
import { lineHitsDocumentWater } from "./waterGeometry";

/** How far the anchor is slid toward the exterior road's axis, tried in order (0 = not at all). */
const SLIDE_FRACTIONS = [1, 0.9, 0.8, 0.7, 0.6, 0.45, 0.3, 0];
/** How many street vertices back from the perimeter may be re-routed. */
const REROUTE_DEPTH = 4;
/** How far back along the street a free exterior start may be reattached, in blocks. */
const REATTACH_BLOCKS = 1.5;
const REATTACH_DEGREES_PER_BLOCK = 10;
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];

/** Make each exterior road leave its town street in one straight line.
 *
 * `alignFrameRoadEndpoints` / `snapFrameRoadTerminals` only slide a perimeter
 * vertex. When the street ends a block or more from the exterior road's start,
 * or meets it at an angle, the renderer links them with a sideways stub (L, N,
 * V). Here the exterior start is made a real perimeter vertex (edge split), the
 * street is re-routed from the best of its last few vertices to that vertex
 * (cell split), and that vertex is slid onto the exterior road's axis. Every
 * step is validated by the mesh operations and skipped when it cannot be;
 * locked geometry, gates and walls are never touched. */
export function straightenFrameRoadJunctions(document: CityDocument, descriptor?: BurgSiteDescriptor): void {
  const legs = document.frameRoads;
  if (!legs?.length) return;
  let work = document;
  const leaders: { target: Point; groupId: Id }[] = [];
  for (let i = 0; i < legs.length; i++) {
    const target = work.frameRoads![i].pieces[0]?.points[0];
    if (!target) continue;
    // A second FMG route leaving through the same start (two roads over one
    // bridge) joins the first one's straightened tail instead of cutting a
    // parallel street of its own.
    const leader = leaders.find(l => distance(l.target, target) < 1);
    const next = leader ? followLeader(work, i, leader.groupId) : straightenLeg(work, i, descriptor);
    if (next) work = next;
    const street = streetFor(work, work.frameRoads![i]);
    if (!leader && street) leaders.push({ target, groupId: street.id });
  }
  if (work !== document) Object.assign(document, work);
}

interface Street {
  id: Id;
  /** Vertices ordered so the end nearest the exterior start is last. */
  ids: Id[];
  reversed: boolean;
  gap: number;
}

/** The leg's imported street whose end is nearest the exterior road start. */
function streetFor(document: CityDocument, leg: NonNullable<CityDocument["frameRoads"]>[number]): Street | null {
  const target = leg.pieces[0]?.points[0];
  if (!target) return null;
  let best: Street | null = null;
  for (const group of document.featureGroups) {
    if (group.kind !== "road" || group.locked || group.sourceRoad?.index !== leg.sourceIndex) continue;
    const ids = featureGroupVertices(document, group);
    if (ids.length < 2) continue;
    const first = distance(document.mesh.vertices[ids[0]].point, target);
    const last = distance(document.mesh.vertices[ids.at(-1)!].point, target);
    const reversed = first < last;
    const gap = Math.min(first, last);
    if (!best || gap < best.gap) best = { id: group.id, ids: reversed ? [...ids].reverse() : ids, reversed, gap };
  }
  return best;
}

/** Re-route the leg's street onto the leader street from their last shared vertex on. */
function followLeader(document: CityDocument, legIndex: number, leaderId: Id): CityDocument | null {
  const leg = document.frameRoads![legIndex];
  const street = streetFor(document, leg);
  const leaderGroup = document.featureGroups.find(g => g.id === leaderId);
  if (!street || street.id === leaderId || !leaderGroup) return null;
  const target = leg.pieces[0].points[0];
  let leader = featureGroupVertices(document, leaderGroup);
  if (
    distance(document.mesh.vertices[leader[0]].point, target) <
    distance(document.mesh.vertices[leader.at(-1)!].point, target)
  )
    leader = [...leader].reverse();
  if (distance(document.mesh.vertices[leader.at(-1)!].point, target) > 1e-6) return null;
  const onLeader = new Set(leader);
  let join = -1;
  for (let i = street.ids.length - 2; i >= 1; i--)
    if (onLeader.has(street.ids[i])) {
      join = i;
      break;
    }
  if (join < 1) return null;
  const path = [...street.ids.slice(0, join), ...leader.slice(leader.indexOf(street.ids[join]))];
  if (new Set(path).size !== path.length) return null;
  const next = structuredClone(document);
  if (!setStreetPath(next, street.id, street.reversed ? [...path].reverse() : path)) return null;
  next.frameRoads![legIndex].pieces[0].points[0] = next.mesh.vertices[leader.at(-1)!].point;
  return next;
}

/** Replace a road group's segments with the edges along `ordered`. */
function setStreetPath(document: CityDocument, groupId: Id, ordered: Id[]): boolean {
  const group = document.featureGroups.find(g => g.id === groupId);
  if (!group || group.kind === "river") return false;
  const segments: EdgeRef[] = [];
  for (let i = 1; i < ordered.length; i++) {
    const edge = edgeBetween(document.mesh, ordered[i - 1], ordered[i]);
    const ref = edge && edgeRefFor(document.mesh, edge.id, ordered[i - 1]);
    if (!ref) return false;
    segments.push(ref);
  }
  group.segments = segments;
  return true;
}

function straightenLeg(document: CityDocument, legIndex: number, descriptor?: BurgSiteDescriptor): CityDocument | null {
  const leg = document.frameRoads![legIndex];
  const before = frameRoadApproachBend(document, document.frameRoads![legIndex], descriptor);
  if (before <= CLEAN_JUNCTION_DEGREES) return null;
  const target = leg.pieces.flatMap(piece => piece.points)[0];
  const outward = exteriorDirection(leg, descriptor);
  if (!target || !outward) return null;

  const best = streetFor(document, leg);
  if (!best || best.gap > document.frame.blockSizeMeters * 3) return null;
  const { ids, reversed } = best;
  // Only the tail is re-routed; the first vertex (often the town gate) stays.
  const tail = ids.slice(Math.max(1, ids.length - REROUTE_DEPTH));
  if (document.gates.some(g => tail.includes(g.vertexId)) || tail.some(id => document.mesh.vertices[id].locked))
    return null;

  // A vertex on the start when one can be had; otherwise the start lies inside a
  // cell and each attempt cuts through that cell to it.
  const goal = goalVertexAt(document, target, best.id, ids.at(-1)!);
  const work = goal?.document ?? document;

  const found: { best: { document: CityDocument; score: number } | null } = { best: null };
  let penalty = 0;
  const consider = (tried: CityDocument) => {
    const score = frameRoadApproachBend(tried, tried.frameRoads![legIndex], descriptor) + penalty;
    if (!found.best || score < found.best.score) found.best = { document: tried, score };
    return score <= CLEAN_JUNCTION_DEGREES;
  };
  const free =
    leg.pieces[0].kind === "road" &&
    leg.pieces[0].points.length >= 2 &&
    !fixedStart(document, target) &&
    !hasStraightBridgeLead(leg);
  if (rerouteTo(work, legIndex, best.id, ids, reversed, goal?.vertexId ?? target, outward, consider, free))
    return found.best!.document;

  // A free exterior start (not a bridge or landing) may instead be reattached
  // to one of the street's last vertices: the shift is a few metres at FMG
  // scale, and dropping a sideways last edge removes an N (Karllisvik v122/v123).
  for (let k = 1; free && k < REROUTE_DEPTH && ids.length - k >= 2; k++) {
    const id = ids[ids.length - 1 - k];
    if (distance(document.mesh.vertices[id].point, target) > document.frame.blockSizeMeters * REATTACH_BLOCKS) break;
    if (document.gates.some(g => g.vertexId === id)) break;
    const moved = structuredClone(document);
    const keep = ids.slice(0, ids.length - k);
    if (!setStreetPath(moved, best.id, reversed ? [...keep].reverse() : keep)) continue;
    moved.frameRoads![legIndex].pieces[0].points[0] = moved.mesh.vertices[id].point;
    // Moving the start is the last resort: each block of shift costs as much as 10° of bend.
    penalty =
      (distance(document.mesh.vertices[id].point, target) / document.frame.blockSizeMeters) *
      REATTACH_DEGREES_PER_BLOCK;
    const axis = exteriorDirection(moved.frameRoads![legIndex], descriptor);
    if (!axis) continue;
    if (rerouteTo(moved, legIndex, best.id, keep, reversed, id, axis, consider, true)) return found.best!.document;
  }
  return found.best && found.best.score < before - 2 ? found.best.document : null;
}

/** Whether `target` is a registered bridge or landing approach, which never moves. */
function fixedStart(document: CityDocument, target: Point): boolean {
  return (document.importedFixedCrossings?.crossings ?? []).some(
    c =>
      distance([c.approachA[0], c.approachA[1]], target) < 1 || distance([c.approachB[0], c.approachB[1]], target) < 1
  );
}

/** Try the street's last few vertices as the point the straight run starts
 * from, each with the slide fractions. Reports every result to `consider`;
 * true as soon as one is clean. */
function rerouteTo(
  work: CityDocument,
  legIndex: number,
  groupId: Id,
  ids: Id[],
  reversed: boolean,
  goal: Id | Point,
  outward: Point,
  consider: (tried: CityDocument) => boolean,
  freeStart = false
): boolean {
  const point = (id: Id) => work.mesh.vertices[id].point;
  const goalPoint = typeof goal === "string" ? point(goal) : goal;
  const candidates: { index: number; score: number }[] = [];
  for (let k = 0; k < REROUTE_DEPTH; k++) {
    const index = ids.length - 1 - k;
    if (index < 1) break;
    if (ids[index] === goal) {
      // Already ends on the goal: its present approach is one candidate, deeper anchors are alternatives.
      candidates.push({ index, score: angleBetween(sub(goalPoint, point(ids[index - 1])), outward) });
      continue;
    }
    const p = point(ids[index]);
    const link = sub(goalPoint, p);
    if (Math.hypot(link[0], link[1]) < 0.25) continue;
    const arrive = angleBetween(link, outward);
    const leave = angleBetween(sub(p, point(ids[index - 1])), link);
    candidates.push({ index, score: Math.max(arrive, leave) });
  }
  candidates.sort((a, b) => a.score - b.score);
  for (const { index } of candidates) {
    for (const slide of SLIDE_FRACTIONS) {
      const done = connectAndStraighten(work, groupId, ids.slice(0, index + 1), reversed, goal, outward, slide);
      if (!done) continue;
      const tried = done.document;
      const piece = tried.frameRoads![legIndex].pieces[0];
      if (piece.points.length) piece.points[0] = tried.mesh.vertices[done.goalId].point; // shared, like the other alignment passes
      if (consider(tried)) return true;
    }
  }
  // A free start can itself move: onto the line from the street's previous
  // vertex to the exterior road's next point, so neither of them turns (Ikageid v204).
  const next = work.frameRoads![legIndex].pieces[0].points[1];
  if (freeStart && typeof goal === "string" && ids.at(-1) === goal && ids.length >= 2 && next) {
    const from = point(ids.at(-2)!);
    const at = point(goal);
    const span = distance(from, next);
    if (span > 1e-6) {
      const u: Point = [(next[0] - from[0]) / span, (next[1] - from[1]) / span];
      const t = (at[0] - from[0]) * u[0] + (at[1] - from[1]) * u[1];
      if (t > 1 && t < span - 1) {
        const onLine: Point = [from[0] + u[0] * t, from[1] + u[1] * t];
        for (const fraction of SLIDE_FRACTIONS) {
          if (!fraction) continue;
          const moved = moveVertices(
            work,
            new Map([[goal, [at[0] + (onLine[0] - at[0]) * fraction, at[1] + (onLine[1] - at[1]) * fraction] as Point]])
          );
          if (!moved || work.gates.some(g => g.vertexId === goal)) continue;
          moved.frameRoads![legIndex].pieces[0].points[0] = moved.mesh.vertices[goal].point;
          if (consider(moved)) return true;
        }
      }
    }
  }
  return false;
}

/** An exterior road start this close to the outline / shore is reached by a perimeter vertex. */
const NEAR_PERIMETER_METERS = 6;

/** Where the street should end: on the outline when `target` is on it, otherwise
 * the street's own last vertex, moved onto `target` when that keeps the cells valid. */
function goalVertexAt(
  document: CityDocument,
  target: Point,
  groupId: Id,
  endId: Id
): { document: CityDocument; vertexId: Id } | null {
  const end = document.mesh.vertices[endId];
  // Sliding the street's own end onto the start leaves no extra edge to turn on.
  const slide = () => {
    if (end.locked || document.gates.some(g => g.vertexId === endId)) return null;
    if (
      document.featureGroups.some(
        g =>
          g.id !== groupId &&
          g.kind !== "river" &&
          featureGroupVertices(document, g).includes(endId) &&
          !sharesExteriorStart(document, g, endId, target)
      )
    )
      return null;
    if (distance(end.point, target) < 1e-6) return { document, vertexId: endId };
    const width = defaultRoadWidthMeters(townExtentMeters(document.frame));
    if (wetLink(document, end.point, target, width)) return null;
    const moved = moveVertices(document, new Map([[endId, [target[0], target[1]] as Point]]));
    return moved ? { document: moved, vertexId: endId } : null;
  };
  if (distance(end.point, target) <= document.frame.blockSizeMeters * 1.5) {
    const slid = slide();
    if (slid) return slid;
  }
  return perimeterVertexAt(document, target) ?? slide();
}

/** Another imported road that ends on the same vertex and leaves for the same
 * exterior start (two FMG routes sharing one bridge): moving their common end
 * serves both, so it does not block the move. */
function sharesExteriorStart(
  document: CityDocument,
  group: CityDocument["featureGroups"][number],
  endId: Id,
  target: Point
): boolean {
  if (group.kind !== "road" || !group.sourceRoad || group.locked) return false;
  const ids = featureGroupVertices(document, group);
  if (ids[0] !== endId && ids.at(-1) !== endId) return false;
  return (document.frameRoads ?? []).some(
    leg =>
      leg.sourceIndex === group.sourceRoad!.index &&
      distance(leg.pieces[0]?.points[0] ?? [Infinity, Infinity], target) < 1
  );
}

/** Whether a link to an exterior start crosses water. The start itself often
 * sits on the bank (a bridge or landing approach), so the stroke is stopped one
 * road width short of it: touching the water there is the point of it. */
function wetLink(document: CityDocument, from: Point, to: Point, width: number): boolean {
  const length = distance(from, to);
  if (length <= width) return false;
  const k = (length - width) / length;
  return lineHitsDocumentWater(
    document,
    [from, [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k]],
    width,
    true
  );
}

/** Mesh outline, or the line where land meets water inside it: the places an exterior road can start. */
function isShoreOrPerimeter(document: CityDocument, edge: CityDocument["mesh"]["edges"][string]): boolean {
  if (edge.leftFace === null || edge.rightFace === null) return true;
  const water = (id: Id) => document.mesh.faces[id].properties.water !== "land";
  return water(edge.leftFace) !== water(edge.rightFace);
}

/** A perimeter vertex placed exactly on `target`: the nearest perimeter vertex,
 * or a new one on the nearest perimeter edge, then slid out to `target` (the
 * mesh outline is ragged, so the exterior road can start a few meters beyond it). */
function perimeterVertexAt(document: CityDocument, target: Point): { document: CityDocument; vertexId: Id } | null {
  let hit: { edgeId: Id; t: number; d: number } | null = null;
  for (const edge of Object.values(document.mesh.edges)) {
    if (!isShoreOrPerimeter(document, edge)) continue;
    const a = document.mesh.vertices[edge.a].point,
      b = document.mesh.vertices[edge.b].point;
    const ab = sub(b, a);
    const len2 = ab[0] * ab[0] + ab[1] * ab[1];
    if (len2 < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((target[0] - a[0]) * ab[0] + (target[1] - a[1]) * ab[1]) / len2));
    const d = distance([a[0] + ab[0] * t, a[1] + ab[1] * t], target);
    if (!hit || d < hit.d) hit = { edgeId: edge.id, t, d };
  }
  if (!hit || hit.d > NEAR_PERIMETER_METERS) return null;
  const { edgeId, t } = hit;
  if (document.featureGroups.some(g => g.kind === "wall" && g.segments.some(s => s.edgeId === edgeId))) return null;
  const edge = document.mesh.edges[edgeId];
  const width = defaultRoadWidthMeters(townExtentMeters(document.frame));
  let work = document;
  let vertexId: Id | undefined = [edge.a, edge.b].find(end => distance(document.mesh.vertices[end].point, target) < 1);
  if (vertexId === undefined) {
    const [pa, pb] = edgePoints(document.mesh, edge);
    const span = distance(pa, pb);
    const nearEnd = t * span < 1 ? edge.a : (1 - t) * span < 1 ? edge.b : undefined;
    if (nearEnd !== undefined) vertexId = nearEnd;
    else {
      const inserted = insertEdgeVertex(document, edgeId, t);
      if (!inserted) return null;
      work = inserted.document;
      vertexId = inserted.vertexId;
    }
  }
  const at = work.mesh.vertices[vertexId].point;
  if (distance(at, target) > 1e-6) {
    if (wetLink(work, at, target, width)) return null;
    // A vertex shared with another feature (road, wall, gate) must not move.
    if (
      work.gates.some(g => g.vertexId === vertexId) ||
      work.featureGroups.some(
        g => g.kind !== "river" && featureGroupVertices(work, g).includes(vertexId!) && g.kind !== "road"
      )
    )
      return null;
    const moved = moveVertices(work, new Map([[vertexId, [target[0], target[1]] as Point]]));
    if (!moved) return null;
    work = moved;
  }
  return { document: work, vertexId };
}

/** Re-route `groupId` along `keep` (its first vertices, ending at the anchor),
 * then in a straight cut through the cells to the goal. The anchor is first
 * moved the `slide` fraction of the way onto the exterior road's axis, so the
 * cut runs along it. */
function connectAndStraighten(
  document: CityDocument,
  groupId: Id,
  keep: Id[],
  reversed: boolean,
  goal: Id | Point,
  outward: Point,
  slide: number
): { document: CityDocument; goalId: Id } | null {
  const anchor = keep.at(-1)!;
  let work = document;
  const goalPoint = typeof goal === "string" ? work.mesh.vertices[goal].point : goal;
  // The vertex that is slid onto the axis: the anchor, or, when the street
  // already ends on the goal, the vertex before it (Bouvillesnoy v99, v108).
  const slideId = anchor !== goal ? anchor : keep.at(-2);
  if (slide > 0 && slideId && keep.length > 1 && !work.gates.some(g => g.vertexId === slideId)) {
    const p = work.mesh.vertices[slideId].point;
    const back = (goalPoint[0] - p[0]) * outward[0] + (goalPoint[1] - p[1]) * outward[1];
    if (back > 1) {
      const onAxis: Point = [goalPoint[0] - outward[0] * back, goalPoint[1] - outward[1] * back];
      const axis: Point = [p[0] + (onAxis[0] - p[0]) * slide, p[1] + (onAxis[1] - p[1]) * slide];
      const slid = moveVertices(work, new Map([[slideId, axis]]));
      if (!slid) return null;
      work = slid;
    }
  }
  let path = keep;
  let goalId: Id;
  if (typeof goal === "string") {
    goalId = goal;
    if (anchor !== goal) {
      const cut = cutAlong(work, anchor, goal);
      if (!cut) return null;
      work = cut.document;
      path = [...keep.slice(0, -1), ...cut.path];
    }
  } else {
    const through = cutThrough(work, anchor, goal);
    if (!through) return null;
    work = through.document;
    goalId = through.path.at(-1)!;
    path = [...keep.slice(0, -1), ...through.path];
  }
  if (!setStreetPath(work, groupId, reversed ? [...path].reverse() : path)) return null;
  return { document: work, goalId };
}

/** A straight street from vertex `from` to `target`, a point inside a cell: the
 * line is cut on through that cell to its far side, and a vertex is placed on
 * the new edge at `target`. The rest of the cut stays a plain cell edge. */
function cutThrough(document: CityDocument, from: Id, target: Point): { document: CityDocument; path: Id[] } | null {
  const a = document.mesh.vertices[from].point;
  const length = distance(a, target);
  if (length < 1) return null;
  const dir: Point = [(target[0] - a[0]) / length, (target[1] - a[1]) / length];
  const face = Object.values(document.mesh.faces).find(
    f => !f.properties.locked && f.properties.water === "land" && pointInPolygon(target, facePoints(document.mesh, f))
  );
  if (!face) return null;
  const reach = document.frame.blockSizeMeters * 2;
  const far: Point = [target[0] + dir[0] * reach, target[1] + dir[1] * reach];
  let hit: { edgeId: Id; point: Point; t: number } | null = null;
  for (const ref of face.boundary) {
    const edge = document.mesh.edges[ref.edgeId];
    const found = segmentSegmentHit(
      target,
      far,
      document.mesh.vertices[edge.a].point,
      document.mesh.vertices[edge.b].point
    );
    if (found && (!hit || found.t < hit.t)) hit = { edgeId: edge.id, point: found.point, t: found.t };
  }
  if (!hit) return null;
  const { edgeId } = hit;
  if (document.featureGroups.some(g => g.kind === "wall" && g.segments.some(s => s.edgeId === edgeId))) return null;
  let work = document;
  const edge = work.mesh.edges[edgeId];
  let exitId = [edge.a, edge.b].find(v => distance(work.mesh.vertices[v].point, hit!.point) < CUT_SNAP_METERS);
  if (exitId === undefined) {
    const pa = work.mesh.vertices[edge.a].point;
    const inserted = insertEdgeVertex(
      work,
      edgeId,
      distance(pa, hit.point) / distance(pa, work.mesh.vertices[edge.b].point)
    );
    if (!inserted) return null;
    work = inserted.document;
    exitId = inserted.vertexId;
  }
  const cut = cutAlong(work, from, exitId);
  if (!cut) return null;
  work = cut.document;
  const before = cut.path.at(-2)!;
  const p = work.mesh.vertices[before].point;
  const q = work.mesh.vertices[exitId].point;
  const span = distance(p, q);
  const along = ((target[0] - p[0]) * (q[0] - p[0]) + (target[1] - p[1]) * (q[1] - p[1])) / (span * span);
  const onEdge: Point = [p[0] + (q[0] - p[0]) * along, p[1] + (q[1] - p[1]) * along];
  if (along <= 0 || distance(onEdge, target) > CUT_SNAP_METERS) return null;
  if (span * (1 - along) < 1) return { document: work, path: cut.path };
  const last = edgeBetween(work.mesh, before, exitId)!;
  const fraction = work.mesh.vertices[last.a].point === p ? along : 1 - along;
  const inserted = insertEdgeVertex(work, last.id, fraction);
  if (!inserted) return null;
  return { document: inserted.document, path: [...cut.path.slice(0, -1), inserted.vertexId] };
}

const CUT_SNAP_METERS = 1.5;
const MAX_CUT_STEPS = 14;

/** A straight street from vertex `from` to vertex `to`: every cell the line
 * crosses is split along it (new vertices on the crossed edges), so the street
 * runs on mesh edges yet is exactly straight. Null when the line would leave
 * dry unlocked cells, cross a wall, or any split is rejected by the mesh. */
function cutAlong(document: CityDocument, from: Id, to: Id): { document: CityDocument; path: Id[] } | null {
  let work = document;
  const path: Id[] = [from];
  let current = from;
  for (let step = 0; step < MAX_CUT_STEPS; step++) {
    if (edgeBetween(work.mesh, current, to)) {
      path.push(to);
      return { document: work, path };
    }
    const a = work.mesh.vertices[current].point;
    const b = work.mesh.vertices[to].point;
    const length = distance(a, b);
    if (length < 1e-6) return null;
    const probe: Point = [a[0] + ((b[0] - a[0]) / length) * 0.5, a[1] + ((b[1] - a[1]) / length) * 0.5];
    const face = incidentFaces(work.mesh, current).find(f => pointInPolygon(probe, facePoints(work.mesh, f)));
    if (!face || face.properties.locked || face.properties.water !== "land") return null;
    if (faceVertices(work.mesh, face).includes(to)) {
      const split = splitFace(work, face.id, current, to);
      if (!split) return null;
      path.push(to);
      return { document: split, path };
    }
    let hit: { edgeId: Id; point: Point; t: number } | null = null;
    for (const ref of face.boundary) {
      const edge = work.mesh.edges[ref.edgeId];
      if (edge.a === current || edge.b === current) continue;
      const found = segmentSegmentHit(a, b, work.mesh.vertices[edge.a].point, work.mesh.vertices[edge.b].point);
      if (found && found.t > 1e-6 && (!hit || found.t < hit.t))
        hit = { edgeId: edge.id, point: found.point, t: found.t };
    }
    if (!hit) return null;
    const { edgeId } = hit;
    if (work.featureGroups.some(g => g.kind === "wall" && g.segments.some(s => s.edgeId === edgeId))) return null;
    const edge = work.mesh.edges[edgeId];
    let nextId = [edge.a, edge.b].find(v => distance(work.mesh.vertices[v].point, hit!.point) < CUT_SNAP_METERS);
    if (nextId === undefined) {
      const pa = work.mesh.vertices[edge.a].point;
      const pb = work.mesh.vertices[edge.b].point;
      const inserted = insertEdgeVertex(work, edgeId, distance(pa, hit.point) / distance(pa, pb));
      if (!inserted) return null;
      work = inserted.document;
      nextId = inserted.vertexId;
    }
    if (!edgeBetween(work.mesh, current, nextId)) {
      const split = splitFace(work, face.id, current, nextId);
      if (!split) return null;
      work = split;
    }
    path.push(nextId);
    current = nextId;
  }
  return null;
}

/** Two opposite turns in a row sharper than this read as an N (or Z). */
const ZIGZAG_DEGREES = 25;
/** A gate road within this many degrees of the wall normal counts as square (`straightenGateCrossings`). */
const SQUARE_GATE_DEGREES = 10;

/** The deviation from square of each gate next to the vertices a move would shift. */
function gateDeviationsNear(document: CityDocument, gates: ReadonlySet<Id>, ids: Iterable<Id>): Map<Id, number> {
  const out = new Map<Id, number>();
  for (const id of ids)
    for (const edge of incidentEdges(document.mesh, id)) {
      const other = edge.a === id ? edge.b : edge.a;
      if (gates.has(other) && !out.has(other)) out.set(other, gateRoadDeviationDegrees(document, other) ?? 0);
    }
  return out;
}

/** A street straightened next to a gate must not leave the gate's road oblique to the wall: a gate squared by
 * `straightenGateCrossings` stays square, and an oblique one gets no worse. */
function keepsGatesSquare(after: CityDocument, before: ReadonlyMap<Id, number>): boolean {
  for (const [gate, deviation] of before)
    if ((gateRoadDeviationDegrees(after, gate) ?? 0) > Math.max(SQUARE_GATE_DEGREES, deviation + 0.5)) return false;
  return true;
}

/** Straighten Ns on the streets that carry the FMG roads through the town: a
 * gate street or an imported road turning sharply one way and then straight
 * back (Ikageid v113/v114). The two middle vertices are moved onto the line
 * between their outer neighbours, as far as the cells stay valid. Gates and
 * locked vertices never move. */
export function straightenThroughStreets(document: CityDocument, descriptor?: BurgSiteDescriptor): void {
  const session = createVertexMoveSession(document);
  if (!session) {
    straightenThroughStreetsByCopies(document, descriptor);
    return;
  }
  const gates = new Set(document.gates.map(g => g.vertexId));
  const work = session.document;
  // Never at the cost of a junction already made straight into an exterior road.
  const junctions = () => (work.frameRoads ?? []).map(leg => frameRoadApproachBend(work, leg, descriptor));
  let held = junctions();
  let failures = crossingFailures(work);
  const crossingNear = crossingLocality(work);
  let edited = false;
  for (const groupId of document.featureGroups.map(g => g.id)) {
    for (let pass = 0; pass < 3; pass++) {
      const group = work.featureGroups.find(g => g.id === groupId);
      if (group?.kind !== "road" || group.locked) break;
      const ids = featureGroupVertices(work, group);
      if (!group.sourceRoad && !ids.some(id => gates.has(id))) break;
      let changed = false;
      for (let i = 1; i + 2 < ids.length; i++) {
        const [a, b, c, d] = [ids[i - 1], ids[i], ids[i + 1], ids[i + 2]].map(id => work.mesh.vertices[id].point);
        const t1 = signedTurn(a, b, c),
          t2 = signedTurn(b, c, d);
        if (Math.sign(t1) === Math.sign(t2) || Math.abs(t1) < ZIGZAG_DEGREES || Math.abs(t2) < ZIGZAG_DEGREES) continue;
        const movable = [ids[i], ids[i + 1]].filter(id => !gates.has(id) && !work.mesh.vertices[id].locked);
        if (movable.length < 2) continue;
        const before = Math.max(Math.abs(t1), Math.abs(t2));
        for (const fraction of SLIDE_FRACTIONS) {
          if (!fraction) continue;
          const target = (p: Point): Point => {
            const ad = sub(d, a);
            const len2 = ad[0] * ad[0] + ad[1] * ad[1];
            const t = len2 > 1e-9 ? ((p[0] - a[0]) * ad[0] + (p[1] - a[1]) * ad[1]) / len2 : 0;
            const on: Point = [a[0] + ad[0] * t, a[1] + ad[1] * t];
            return [p[0] + (on[0] - p[0]) * fraction, p[1] + (on[1] - p[1]) * fraction];
          };
          const [nb, nc] = [target(b), target(c)];
          const after = Math.max(Math.abs(signedTurn(a, nb, nc)), Math.abs(signedTurn(nb, nc, d)));
          const outer = Math.max(
            i >= 2 ? Math.abs(signedTurn(work.mesh.vertices[ids[i - 2]].point, a, nb)) : 0,
            i + 3 < ids.length ? Math.abs(signedTurn(nc, d, work.mesh.vertices[ids[i + 3]].point)) : 0
          );
          if (after < before - 5 && outer < before) {
            const targets = new Map([
              [ids[i], nb],
              [ids[i + 1], nc]
            ]);
            const recount = crossingNear(targets);
            const gateDeviations = gateDeviationsNear(work, gates, targets.keys());
            const accepted = session.tryMove(targets, () => {
              const kept = junctions();
              if (kept.some((bend, k) => bend > held[k] + 0.5)) return false;
              if (!keepsGatesSquare(work, gateDeviations)) return false;
              // Nor at the cost of a bridge: its arms must stay square to the river.
              const count = recount ? crossingFailures(work) : failures;
              if (count > failures) return false;
              held = kept;
              failures = count;
              return true;
            });
            if (!accepted) continue;
            changed = edited = true;
            break;
          }
        }
      }
      if (!changed) break;
    }
  }
  if (edited) Object.assign(document, work);
}

/**
 * Whether moving `targets` (not yet applied) can change the crossing failures.
 * The failures read angles at gates, river, wall and bridge vertices (so their
 * neighbours matter too) and road segments near a river (bridge decks); the
 * rest is topology, which a move keeps. A move outside both keeps the count.
 */
function crossingLocality(document: CityDocument) {
  const { mesh } = document;
  const sensitive = new Set<Id>((document.gates ?? []).map(gate => gate.vertexId));
  for (const group of document.featureGroups) {
    if (group.kind === "river") for (const id of group.vertices) sensitive.add(id);
    else if (group.kind === "wall" || group.id.startsWith("gc:bridge-"))
      for (const ref of group.segments) {
        const edge = mesh.edges[ref.edgeId];
        if (edge) sensitive.add(edge.a).add(edge.b);
      }
  }
  const near = new Set(sensitive);
  for (const id of sensitive) for (const edge of incidentEdges(mesh, id)) near.add(edge.a).add(edge.b);
  const roadWidth = Math.max(
    1,
    ...document.featureGroups.filter(g => g.kind === "road").map(g => g.style.widthMeters ?? 1)
  );
  return (targets: ReadonlyMap<Id, Point>): boolean => {
    for (const id of targets.keys()) if (near.has(id)) return true;
    const ribbons = riverRibbons(document);
    if (!ribbons.length) return false;
    const now = (id: Id) => targets.get(id) ?? mesh.vertices[id].point;
    for (const id of targets.keys())
      for (const edge of incidentEdges(mesh, id))
        for (const [p, q] of [
          [mesh.vertices[edge.a].point, mesh.vertices[edge.b].point],
          [now(edge.a), now(edge.b)]
        ])
          for (const ribbon of ribbons) {
            const reach = ribbon.width + roadWidth + 2 * BRIDGE_BANK_SEAT + 10;
            for (let i = 1; i < ribbon.points.length; i++)
              if (segmentDistance(p, q, ribbon.points[i - 1], ribbon.points[i]) < reach) return true;
          }
    return false;
  };
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b));
}

function pointToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

function crossingFailures(document: CityDocument): number {
  return probed("crossingFailureCount", () => explainGeneratedCrossingFailures(document).length);
}

/** `straightenThroughStreets` for documents a move session does not cover. */
function straightenThroughStreetsByCopies(document: CityDocument, descriptor?: BurgSiteDescriptor): void {
  const gates = new Set(document.gates.map(g => g.vertexId));
  const preflight = createVertexMovePreflight(document);
  let work = document;
  // Never at the cost of a junction already made straight into an exterior road.
  const junctions = (doc: CityDocument) =>
    (doc.frameRoads ?? []).map(leg => frameRoadApproachBend(doc, leg, descriptor));
  let held = junctions(work);
  for (const groupId of document.featureGroups.map(g => g.id)) {
    for (let pass = 0; pass < 3; pass++) {
      const group = work.featureGroups.find(g => g.id === groupId);
      if (group?.kind !== "road" || group.locked) break;
      const ids = featureGroupVertices(work, group);
      if (!group.sourceRoad && !ids.some(id => gates.has(id))) break;
      let changed = false;
      for (let i = 1; i + 2 < ids.length; i++) {
        const [a, b, c, d] = [ids[i - 1], ids[i], ids[i + 1], ids[i + 2]].map(id => work.mesh.vertices[id].point);
        const t1 = signedTurn(a, b, c),
          t2 = signedTurn(b, c, d);
        if (Math.sign(t1) === Math.sign(t2) || Math.abs(t1) < ZIGZAG_DEGREES || Math.abs(t2) < ZIGZAG_DEGREES) continue;
        const movable = [ids[i], ids[i + 1]].filter(id => !gates.has(id) && !work.mesh.vertices[id].locked);
        if (movable.length < 2) continue;
        const before = Math.max(Math.abs(t1), Math.abs(t2));
        for (const fraction of SLIDE_FRACTIONS) {
          if (!fraction) continue;
          const target = (p: Point): Point => {
            const ad = sub(d, a);
            const len2 = ad[0] * ad[0] + ad[1] * ad[1];
            const t = len2 > 1e-9 ? ((p[0] - a[0]) * ad[0] + (p[1] - a[1]) * ad[1]) / len2 : 0;
            const on: Point = [a[0] + ad[0] * t, a[1] + ad[1] * t];
            return [p[0] + (on[0] - p[0]) * fraction, p[1] + (on[1] - p[1]) * fraction];
          };
          // The turns depend only on the targets; test them before the
          // document-wide copy and checks of a move.
          const [nb, nc] = [target(b), target(c)];
          const after = Math.max(Math.abs(signedTurn(a, nb, nc)), Math.abs(signedTurn(nb, nc, d)));
          const outer = Math.max(
            i >= 2 ? Math.abs(signedTurn(work.mesh.vertices[ids[i - 2]].point, a, nb)) : 0,
            i + 3 < ids.length ? Math.abs(signedTurn(nc, d, work.mesh.vertices[ids[i + 3]].point)) : 0
          );
          if (after < before - 5 && outer < before) {
            const targets = new Map([
              [ids[i], nb],
              [ids[i + 1], nc]
            ]);
            if (!preflight(work, targets)) continue;
            const moved = moveVertices(work, targets);
            if (!moved) continue;
            const kept = junctions(moved);
            if (kept.some((bend, k) => bend > held[k] + 0.5)) continue;
            if (!keepsGatesSquare(moved, gateDeviationsNear(work, gates, targets.keys()))) continue;
            // Nor at the cost of a bridge: its arms must stay square to the river.
            if (crossingFailureCount(moved) > crossingFailureCount(work)) continue;
            held = kept;
            work = moved;
            changed = true;
            break;
          }
        }
      }
      if (!changed) break;
    }
  }
  if (work !== document) Object.assign(document, work);
}

/** Make the road from an FMG bridge landing to a town gate one straight run
 * (Chalbianos v261→v266→v63: the road left the deck straight on for 120 m,
 * then turned 100° back to the gate). The vertices between the landing and
 * the gate are spaced evenly on the line between them (one vertex: the
 * midpoint), or slid part way when the cells or the water do not allow it.
 * Only vertices carrying nothing but this road move; the deck landing and
 * the gate stay put, so the bridge stays square to the river. The road may
 * then bend at the landing, on the bank: the move must lower the sharpest
 * turn from the deck to the gate, that bend included. */
export function straightenBridgeGateLinks(document: CityDocument, descriptor?: BurgSiteDescriptor): void {
  const gates = new Set(document.gates.map(g => g.vertexId));
  let work = document;
  const junctions = (doc: CityDocument) =>
    (doc.frameRoads ?? []).map(leg => frameRoadApproachBend(doc, leg, descriptor));
  let held = junctions(work);
  for (const groupId of document.featureGroups.map(g => g.id)) {
    const group = work.featureGroups.find(g => g.id === groupId);
    if (group?.kind !== "road" || group.locked) continue;
    const ids = featureGroupVertices(work, group);
    const others = new Set(
      work.featureGroups.filter(g => g.id !== groupId).flatMap(g => featureGroupVertices(work, g))
    );
    for (let from = 0; from < ids.length; from++) {
      if (!onFixedCrossingApproach(work, work.mesh.vertices[ids[from]].point)) continue;
      for (const step of [1, -1]) {
        // The nearest gate along the road, with only free road vertices between.
        let to = from + step;
        while (to >= 0 && to < ids.length && !gates.has(ids[to])) {
          const vertex = work.mesh.vertices[ids[to]];
          if (vertex.locked || others.has(ids[to]) || onFixedCrossingApproach(work, vertex.point)) break;
          to += step;
        }
        if (to < 0 || to >= ids.length || !gates.has(ids[to]) || Math.abs(to - from) < 2) continue;
        const run = Array.from({ length: Math.abs(to - from) + 1 }, (_, k) => ids[from + k * step]);
        const points = (doc: CityDocument) => run.map(id => doc.mesh.vertices[id].point);
        const sharpest = (pts: Point[]) =>
          Math.max(...pts.slice(1, -1).map((p, k) => Math.abs(signedTurn(pts[k], p, pts[k + 2]))));
        const start = points(work);
        const [landing, gate] = [start[0], start.at(-1)!];
        // Legs whose exterior road comes over this deck: their bend is this run's first turn.
        const own = (work.frameRoads ?? []).map(leg => {
          const target = leg.pieces[0]?.points[0];
          return !!target && distance(target, landing) < 1;
        });
        const turns = (pts: Point[], bends: number[]) => Math.max(sharpest(pts), ...bends.filter((_, k) => own[k]));
        if (sharpest(start) < ZIGZAG_DEGREES) continue;
        const before = turns(start, held);
        const width = group.style.widthMeters;
        for (const fraction of SLIDE_FRACTIONS) {
          if (!fraction) continue;
          const targets = new Map(
            run.slice(1, -1).map((id, k): [Id, Point] => {
              const t = (k + 1) / (run.length - 1);
              const on: Point = [landing[0] + (gate[0] - landing[0]) * t, landing[1] + (gate[1] - landing[1]) * t];
              const p = start[k + 1];
              return [id, [p[0] + (on[0] - p[0]) * fraction, p[1] + (on[1] - p[1]) * fraction]];
            })
          );
          const moved = moveVertices(work, targets);
          if (!moved) continue;
          const after = points(moved);
          const kept = junctions(moved);
          if (turns(after, kept) > before - 5) continue;
          if (kept.some((bend, k) => !own[k] && bend > held[k] + 0.5)) continue;
          // A dry road stays dry.
          if (!lineHitsDocumentWater(work, start, width, true) && lineHitsDocumentWater(moved, after, width, true))
            continue;
          if (crossingFailureCount(moved) > crossingFailureCount(work)) continue;
          held = kept;
          work = moved;
          break;
        }
      }
    }
  }
  if (work !== document) Object.assign(document, work);
}

/** Signed turn at b along a→b→c, in degrees (left positive). */
function signedTurn(a: Point, b: Point, c: Point): number {
  const u = sub(b, a),
    v = sub(c, b);
  return (Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) * 180) / Math.PI;
}
