import { featureGroupVertices } from "@/city-editor/generators/features";
import { wallRunsOutsideGates } from "@/city-editor/generators/fortifications";
import { hasStraightBridgeLead } from "@/city-editor/generators/frameRoads";
import { isSimplePolygon, polygonArea, segmentSegmentHit } from "@/city-editor/generators/geom";
import { facePoints } from "@/city-editor/generators/mesh";
import { defaultRoadWidthMeters, townExtentMeters } from "@/city-editor/generators/settlementExtent";
import {
  type DocumentWaterTest,
  documentWaterTest,
  lineHitsDocumentWater
} from "@/city-editor/generators/waterGeometry";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { CityDocument, Point } from "@/city-editor/types/document";
import { FIXED_SITE_CROSSING_BUDGETS, validFixedBurgCrossings } from "@/services/fixedBurgCrossingContract";

type Leg = NonNullable<CityDocument["frameRoads"]>[number];
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function dryStreetVertices(
  document: CityDocument,
  sourceIndex: number,
  water = documentWaterTest(document)
): { id: string; point: Point }[] {
  return document.featureGroups.flatMap(group => {
    if (group.kind !== "road" || group.sourceRoad?.index !== sourceIndex) return [];
    const ids = featureGroupVertices(document, group);
    if (ids.length < 2) return [];
    return ids.flatMap((id, index) => {
      const point = document.mesh.vertices[id].point;
      const dry = [ids[index - 1], ids[index + 1]].some(
        inner =>
          inner &&
          !lineHitsDocumentWater(
            document,
            [point, document.mesh.vertices[inner].point],
            group.style.widthMeters,
            true,
            water
          )
      );
      return dry ? [{ id, point }] : [];
    });
  });
}

/** The renderer and audit use the same full-width, dry attachment to a source street. */
export function frameRoadTownConnection(
  document: CityDocument,
  leg: Leg,
  water = documentWaterTest(document)
): [Point, Point] | null {
  const target = leg.pieces[0]?.points[0];
  if (!target) return null;
  const width = defaultRoadWidthMeters(townExtentMeters(document.frame));
  const points = dryStreetVertices(document, leg.sourceIndex, water)
    .map(item => item.point)
    .sort((a, b) => distance(a, target) - distance(b, target));
  const curtains = document.featureGroups.flatMap(group =>
    group.kind === "wall"
      ? wallRunsOutsideGates(
          document,
          featureGroupVertices(document, group).map(id => document.mesh.vertices[id].point)
        )
      : []
  );
  for (const point of points) {
    if (distance(point, target) > Math.max(40, document.frame.blockSizeMeters * 3)) break;
    if (curtains.some(run => run.slice(1).some((end, index) => segmentSegmentHit(point, target, run[index], end))))
      continue;
    if (!lineHitsDocumentWater(document, [point, target], width, true, water)) return [point, target];
  }
  return null;
}

/** Whether the rendered town street and the first dry FMG arm meet. The arm's
 * later bridge or ferry is validated separately. */
export function frameRoadAttachedToTown(document: CityDocument, leg: Leg, water?: DocumentWaterTest): boolean {
  const piece = leg.pieces[0];
  return piece?.kind === "road" && !!frameRoadTownConnection(document, leg, water);
}

/** Check actual continuity through dry arms and certified fixed E→E spans.
 * Merely having a far-away rendered endpoint is not a connected road. */
export function frameRoadConnectedToTown(document: CityDocument, leg: Leg): boolean {
  const water = documentWaterTest(document);
  const connection = frameRoadTownConnection(document, leg, water);
  const width = defaultRoadWidthMeters(townExtentMeters(document.frame));
  const fixed = document.importedFixedCrossings;
  const streets = document.featureGroups.flatMap(group => {
    if (group.kind !== "road" || group.sourceRoad?.index !== leg.sourceIndex) return [];
    const points = featureGroupVertices(document, group).map(id => document.mesh.vertices[id].point);
    return points.length >= 2 && !lineHitsDocumentWater(document, points, group.style.widthMeters, true, water)
      ? [points]
      : [];
  });
  const terminals = dryStreetVertices(document, leg.sourceIndex, water).map(item => item.point);
  if (!streets.length && !terminals.length) return false;
  const lines: Point[][] = connection ? [connection] : [];
  for (const piece of leg.pieces) {
    if (!piece.points.length) continue;
    if (piece.kind === "bridge") return false; // An unregistered CE guess is not a certified crossing.
    if (piece.points.length >= 2 && lineHitsDocumentWater(document, piece.points, width, true, water)) return false;
    lines.push(piece.points);
  }
  if (fixed && validFixedBurgCrossings(fixed, FIXED_SITE_CROSSING_BUDGETS))
    for (const c of fixed.crossings) lines.push([c.approachA, c.deckA, c.deckB, c.approachB].map(p => [p[0], p[1]]));
  const reached: Point[] = [...streets.flat(), ...terminals];
  const pending = [...lines];
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = pending.length - 1; i >= 0; i--) {
      const line = pending[i];
      if (!line.some(p => reached.some(q => distance(p, q) < 1e-5))) continue;
      reached.push(...line);
      pending.splice(i, 1);
      changed = true;
    }
  }
  const end = leg.pieces.at(-1)?.points.at(-1);
  return !!end && reached.some(p => distance(p, end) < 1e-5);
}

/** Extend a short, stranded FMG frame arm over dry mesh edges to its own town
 * street. The existing surveyed arm and any registered bridge stay untouched. */
export function repairFrameRoadTownConnections(document: CityDocument): number {
  const water = documentWaterTest(document);
  const adjacency = new Map<string, { id: string; length: number }[]>();
  for (const edge of Object.values(document.mesh.edges)) {
    const a = document.mesh.vertices[edge.a]?.point;
    const b = document.mesh.vertices[edge.b]?.point;
    if (!a || !b) continue;
    const length = distance(a, b);
    for (const [from, to] of [
      [edge.a, edge.b],
      [edge.b, edge.a]
    ]) {
      const links = adjacency.get(from) ?? [];
      links.push({ id: to, length });
      adjacency.set(from, links);
    }
  }
  const curtains = document.featureGroups.flatMap(group =>
    group.kind === "wall"
      ? wallRunsOutsideGates(
          document,
          featureGroupVertices(document, group).map(id => document.mesh.vertices[id].point)
        )
      : []
  );
  const width = defaultRoadWidthMeters(townExtentMeters(document.frame));
  const clear = (a: Point, b: Point) =>
    !lineHitsDocumentWater(document, [a, b], width, true, water) &&
    !curtains.some(run => run.slice(1).some((end, index) => segmentSegmentHit(a, b, run[index], end)));
  let repaired = 0;
  for (const leg of document.frameRoads ?? []) {
    const piece = leg.pieces[0];
    const target = piece?.points[0];
    if (piece?.kind !== "road" || !target || frameRoadAttachedToTown(document, leg, water)) continue;
    const groups = document.featureGroups.filter(
      group => group.kind === "road" && group.sourceRoad?.index === leg.sourceIndex && !group.locked
    );
    const maxDistance = Math.min(750, Math.max(40, document.frame.extentMeters));
    const finalGap = Math.max(40, document.frame.blockSizeMeters * 3);
    // The surveyed arm may graze a river at its town end even though a later
    // point on the same arm is dry (Ablos route 21). Replace only that short
    // lead-in when a full-width connector from its own street is dry.
    const directLimit = Math.max(160, document.frame.blockSizeMeters * 5);
    let trimmed = 0;
    for (let index = 0; index < piece.points.length; index++) {
      if (index > 0) trimmed += distance(piece.points[index - 1], piece.points[index]);
      if (trimmed > directLimit) break;
      const join = piece.points[index];
      const street = dryStreetVertices(document, leg.sourceIndex, water)
        .filter(item => distance(item.point, join) <= directLimit && clear(item.point, join))
        .sort((a, b) => distance(a.point, join) - distance(b.point, join))[0];
      if (!street) continue;
      const original = piece.points;
      piece.points = [street.point, ...original.slice(index)];
      if (frameRoadAttachedToTown(document, leg, water)) {
        repaired++;
        break;
      }
      piece.points = original;
    }
    if (frameRoadAttachedToTown(document, leg, water)) continue;
    for (const group of groups) {
      if (group.kind !== "road" || group.sourceRoad?.terminal === "riverLanding") continue;
      const vertices = featureGroupVertices(document, group);
      if (vertices.length < 2) continue;
      const starts = vertices.filter((id, index) => {
        const point = document.mesh.vertices[id].point;
        if (distance(point, target) > maxDistance) return false;
        return [vertices[index - 1], vertices[index + 1]].some(
          neighbor => neighbor && clear(point, document.mesh.vertices[neighbor].point)
        );
      });
      if (!starts.length) continue;
      const paths = new Map<string, { cost: number; ids: string[] }>();
      const pending: string[] = [];
      for (const id of starts) {
        paths.set(id, { cost: 0, ids: [id] });
        pending.push(id);
      }
      let best: { cost: number; ids: string[] } | null = null;
      while (pending.length && paths.size <= 2000) {
        pending.sort((a, b) => paths.get(a)!.cost - paths.get(b)!.cost);
        const id = pending.shift()!;
        const path = paths.get(id)!;
        const point = document.mesh.vertices[id].point;
        if (distance(point, target) <= finalGap && clear(point, target)) {
          const cost = path.cost + distance(point, target);
          if (cost <= maxDistance && (!best || cost < best.cost)) best = { cost, ids: path.ids };
        }
        if (path.cost >= maxDistance || (best && path.cost >= best.cost)) continue;
        for (const link of adjacency.get(id) ?? []) {
          const next = document.mesh.vertices[link.id].point;
          const cost = path.cost + link.length;
          if (cost > maxDistance || !clear(point, next) || cost >= (paths.get(link.id)?.cost ?? Infinity)) continue;
          paths.set(link.id, { cost, ids: [...path.ids, link.id] });
          pending.push(link.id);
        }
      }
      if (!best) continue;
      const original = piece.points;
      piece.points = [...best.ids.map(id => document.mesh.vertices[id].point), ...original];
      if (frameRoadAttachedToTown(document, leg, water)) {
        repaired++;
        break;
      }
      piece.points = original;
    }
  }
  return repaired;
}

/** A town street meets its exterior road within this many degrees of straight. */
export const CLEAN_JUNCTION_DEGREES = 8;

export type FrameRoadJunctionIssue = "straight" | "bent" | "stub" | "water-between" | "unlinked";

/** Why a leg's junction is or is not clean. `water-between` is not a mesh
 * defect: the street ends on the other side of water from the road, which only
 * a registered crossing (or ferry) can serve. */
export function frameRoadJunctionIssue(
  document: CityDocument,
  leg: Leg,
  descriptor?: BurgSiteDescriptor
): FrameRoadJunctionIssue {
  const junction = frameRoadJunction(document, leg, descriptor);
  if (junction) {
    if (junction.stubLength > 0.5) return "stub";
    return frameRoadApproachBend(document, leg, descriptor) > CLEAN_JUNCTION_DEGREES ? "bent" : "straight";
  }
  const target = leg.pieces[0]?.points[0];
  if (!target) return "unlinked";
  const width = defaultRoadWidthMeters(townExtentMeters(document.frame));
  let nearest: Point | null = null;
  for (const group of document.featureGroups) {
    if (group.kind !== "road" || group.sourceRoad?.index !== leg.sourceIndex) continue;
    for (const id of featureGroupVertices(document, group)) {
      const p = document.mesh.vertices[id].point;
      if (!nearest || distance(p, target) < distance(nearest, target)) nearest = p;
    }
  }
  if (!nearest) return "unlinked";
  return lineHitsDocumentWater(document, [nearest, target], width, true) ? "water-between" : "unlinked";
}

/** Unit direction in which the exterior road leaves its start. A leg that is
 * only its start point takes the heading from the FMG road it was cut from. */
export function exteriorDirection(leg: Leg, descriptor?: BurgSiteDescriptor): Point | null {
  const flat = leg.pieces
    .flatMap(piece => piece.points)
    .filter((p, i, all) => i === 0 || distance(p, all[i - 1]) > 1e-6);
  const start = flat[0];
  if (!start) return null;
  let toward: Point | undefined = flat[1];
  if (!toward && descriptor) {
    const road = descriptor.roads[leg.sourceIndex];
    const path = (road?.sharedBranches?.[leg.branchIndex ?? 0]?.path ?? road?.path) as Point[] | undefined;
    if (path?.length) {
      let at = 0;
      path.forEach((p, i) => {
        if (distance(p, start) < distance(path[at], start)) at = i;
      });
      toward = path.slice(at + 1).find(p => distance(p, start) >= 30);
    }
  }
  if (!toward) return null;
  const length = distance(toward, start);
  return length < 1e-6 ? null : [(toward[0] - start[0]) / length, (toward[1] - start[1]) / length];
}

/** Sharpest turn along a street polyline, in degrees. */
export function streetTurn(document: CityDocument, ids: readonly string[]): number {
  let worst = 0;
  for (let i = 2; i < ids.length; i++) {
    const [a, b, c] = [ids[i - 2], ids[i - 1], ids[i]].map(id => document.mesh.vertices[id].point);
    worst = Math.max(worst, angleBetween([b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]]));
  }
  return worst;
}

/** The one number for "does this read as a straight road": the larger of the
 * last street edge's turn into the exterior road (a sideways link counts as
 * 90° or worse) and the heading of the street's last block-length against the
 * exterior road, which is what makes an L, N or V visible. */
export function frameRoadApproachBend(document: CityDocument, leg: Leg, descriptor?: BurgSiteDescriptor): number {
  const junction = frameRoadJunction(document, leg, descriptor);
  const outward = exteriorDirection(leg, descriptor);
  if (!junction || !outward) return Infinity;
  const bend = junction.stubLength > 0.5 ? Math.max(junction.bendDegrees, 90) : junction.bendDegrees;
  const target = leg.pieces[0]?.points[0];
  if (!target) return bend;
  let nearest = Infinity;
  let heading = 0;
  for (const group of document.featureGroups) {
    if (group.kind !== "road" || group.sourceRoad?.index !== leg.sourceIndex) continue;
    const ids = featureGroupVertices(document, group);
    if (ids.length < 2) continue;
    const first = distance(document.mesh.vertices[ids[0]].point, target);
    const last = distance(document.mesh.vertices[ids.at(-1)!].point, target);
    if (Math.min(first, last) >= nearest) continue;
    nearest = Math.min(first, last);
    const path = (first < last ? [...ids].reverse() : ids).map(id => document.mesh.vertices[id].point);
    const end = path.at(-1)!;
    let back = path[0];
    let walked = 0;
    for (let i = path.length - 1; i > 0; i--) {
      walked += distance(path[i], path[i - 1]);
      back = path[i - 1];
      if (walked >= document.frame.blockSizeMeters) break;
    }
    heading = angleBetween([end[0] - back[0], end[1] - back[1]], outward);
  }
  return Math.max(bend, heading);
}

export interface FrameRoadJunction {
  /** Length of the sideways link between the street's last vertex and the exterior road start. */
  stubLength: number;
  /** Largest turn (degrees) along street → link → exterior road. 0 is dead straight. */
  bendDegrees: number;
}

export const angleBetween = (a: Point, b: Point) => {
  const la = Math.hypot(a[0], a[1]),
    lb = Math.hypot(b[0], b[1]);
  if (la < 1e-9 || lb < 1e-9) return 0;
  const c = Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (la * lb)));
  return (Math.acos(c) * 180) / Math.PI;
};

/** How cleanly the town street meets the exterior road: link length and the
 * worst turn on the way out. A bend over a few degrees reads as an L, N or V. */
export function frameRoadJunction(
  document: CityDocument,
  leg: Leg,
  descriptor?: BurgSiteDescriptor
): FrameRoadJunction | null {
  const water = documentWaterTest(document);
  const connection = frameRoadTownConnection(document, leg, water);
  const outward = exteriorDirection(leg, descriptor);
  if (!connection || !outward) return null;
  const [end, target] = connection;
  let inner: Point | null = null;
  for (const group of document.featureGroups) {
    if (group.kind !== "road" || group.sourceRoad?.index !== leg.sourceIndex) continue;
    const path = featureGroupVertices(document, group).map(id => document.mesh.vertices[id].point);
    const at = path.findIndex(p => distance(p, end) < 1e-6);
    if (at < 0) continue;
    inner = path[at === 0 ? 1 : at - 1] ?? null;
    if (inner) break;
  }
  const stubLength = distance(end, target);
  if (!inner) return { stubLength, bendDegrees: 0 };
  const street: Point = [end[0] - inner[0], end[1] - inner[1]];
  const turns = [] as number[];
  if (stubLength > 1e-4) {
    const stub: Point = [target[0] - end[0], target[1] - end[1]];
    turns.push(angleBetween(street, stub), angleBetween(stub, outward));
  } else turns.push(angleBetween(street, outward));
  return { stubLength, bendDegrees: Math.max(...turns) };
}

/** Align the generated street's last mesh edge and the first exterior road leg.
 * Only a movable vertex on a straight, dry mesh boundary is changed. The two
 * sides share its coordinate; there is no separate boundary-following link.
 * Fixed decks, their approaches, gates and edited/locked geometry stay fixed.
 */
export function alignFrameRoadEndpoints(document: CityDocument): void {
  const epsilon = 1e-5;
  const boundaryEdges = Object.values(document.mesh.edges).filter(e => e.leftFace === null || e.rightFace === null);
  const boundaryVertices = new Set(boundaryEdges.flatMap(e => [e.a, e.b]));
  const touched = new Set<string>();
  for (const leg of document.frameRoads ?? []) {
    const piece = leg.pieces[0];
    if (piece?.kind !== "road" || piece.points.length < 2) continue;
    const target = piece.points[0],
      outward = piece.points[1];
    const groups = document.featureGroups.filter(g => g.kind === "road" && g.sourceRoad?.index === leg.sourceIndex);
    for (const group of groups) {
      if (group.kind !== "road" || group.locked || group.sourceRoad?.terminal === "riverLanding") continue;
      const ids = featureGroupVertices(document, group);
      if (ids.length < 2) continue;
      const reverse =
        distance(document.mesh.vertices[ids[0]].point, target) <
        distance(document.mesh.vertices[ids.at(-1)!].point, target);
      const ordered = reverse ? ids : [...ids].reverse();
      let tail = 0;
      while (tail + 1 < ordered.length && boundaryVertices.has(ordered[tail + 1])) tail++;
      const id = ordered[tail],
        innerId = ordered[tail + 1];
      if (!innerId || !boundaryVertices.has(id) || touched.has(id)) continue;
      const vertex = document.mesh.vertices[id],
        inner = document.mesh.vertices[innerId].point;
      if (vertex.locked || distance(vertex.point, target) > Math.max(40, document.frame.blockSizeMeters * 3)) continue;
      if (
        (document.gates ?? []).some(g => g.vertexId === id) ||
        document.featureGroups.some(g => g.id !== group.id && featureGroupVertices(document, g).includes(id))
      )
        continue;
      const neighbors = boundaryEdges
        .filter(e => e.a === id || e.b === id)
        .map(e => document.mesh.vertices[e.a === id ? e.b : e.a].point);
      if (neighbors.length !== 2) continue;
      const axis = [0, 1].find(a =>
        neighbors.every(p => Math.abs(p[a] - vertex.point[a]) < Math.max(1, document.frame.blockSizeMeters / 2))
      );
      if (axis === undefined) continue;
      const delta = outward[axis] - inner[axis];
      if (Math.abs(delta) < epsilon) continue;
      const t = (vertex.point[axis] - inner[axis]) / delta;
      if (t <= 0 || t >= 1) continue;
      let next: Point = [inner[0] + t * (outward[0] - inner[0]), inner[1] + t * (outward[1] - inner[1])];
      const along = 1 - axis;
      let movedVertex = vertex;
      // A very short perimeter edge can prevent moving the terminal. In that
      // case straighten its unshared interior neighbor instead.
      if (
        next[along] <= Math.min(neighbors[0][along], neighbors[1][along]) + 1 ||
        next[along] >= Math.max(neighbors[0][along], neighbors[1][along]) - 1
      ) {
        movedVertex = document.mesh.vertices[innerId];
        if (
          movedVertex.locked ||
          touched.has(innerId) ||
          document.featureGroups.some(g => g.id !== group.id && featureGroupVertices(document, g).includes(innerId))
        )
          continue;
        const dx = outward[0] - vertex.point[0],
          dy = outward[1] - vertex.point[1];
        const u = ((inner[0] - vertex.point[0]) * dx + (inner[1] - vertex.point[1]) * dy) / (dx * dx + dy * dy);
        if (u >= 0) continue;
        next = [vertex.point[0] + u * dx, vertex.point[1] + u * dy];
      }
      if (
        distance(movedVertex.point, next) > document.frame.blockSizeMeters ||
        (document.gates ?? []).some(g => g.vertexId === movedVertex.id) ||
        Object.values(document.mesh.edges).some(e => e.locked && (e.a === movedVertex.id || e.b === movedVertex.id))
      )
        continue;
      const width = Math.max(group.style.widthMeters, defaultRoadWidthMeters(townExtentMeters(document.frame)));
      if (
        lineHitsDocumentWater(
          document,
          movedVertex === vertex ? [inner, next, outward] : [next, vertex.point, outward],
          width,
          true
        )
      )
        continue;
      const incident = Object.values(document.mesh.faces).filter(face =>
        face.boundary.some(ref => {
          const edge = document.mesh.edges[ref.edgeId];
          return edge.a === movedVertex.id || edge.b === movedVertex.id;
        })
      );
      if (incident.some(face => face.properties.locked || face.properties.water !== "land")) continue;
      const oldAreas = incident.map(face => polygonArea(facePoints(document.mesh, face)));
      const previous = movedVertex.point;
      movedVertex.point = next;
      const valid = incident.every((face, index) => {
        const polygon = facePoints(document.mesh, face);
        return isSimplePolygon(polygon) && polygonArea(polygon) * oldAreas[index] > 0;
      });
      if (!valid) {
        movedVertex.point = previous;
        continue;
      }
      // Remove only the terminal walk along the mesh perimeter, not city streets.
      if (tail) group.segments = reverse ? group.segments.slice(tail) : group.segments.slice(0, -tail);
      piece.points[0] = vertex.point;
      touched.add(movedVertex.id);
      break;
    }
  }
}

/** After `alignFrameRoadEndpoints`: a street whose terminal still stops short of
 * the exterior road's start (a mesh corner, or a perimeter step longer than one
 * block) gets that terminal moved onto the start itself. Otherwise the renderer
 * links them with a short sideways stub and the road turns into an N
 * (Brarovelum v250). Same guards as the alignment: dry, unlocked, not a gate. */
export function snapFrameRoadTerminals(document: CityDocument): void {
  const epsilon = 1e-5;
  const boundaryVertices = new Set(
    Object.values(document.mesh.edges)
      .filter(e => e.leftFace === null || e.rightFace === null)
      .flatMap(e => [e.a, e.b])
  );
  const touched = new Set<string>();
  const meshHalf = Math.max(
    0,
    ...Object.values(document.mesh.vertices).map(v => Math.max(Math.abs(v.point[0]), Math.abs(v.point[1])))
  );
  for (const leg of document.frameRoads ?? []) {
    const piece = leg.pieces[0];
    if (piece?.kind !== "road" || piece.points.length < 2) continue;
    const target = piece.points[0],
      outward = piece.points[1];
    // A leg that starts at a river bank inside the mesh (the town square cut
    // through the channel) has no perimeter vertex to meet; the street's last
    // dry vertex is interior and can sit a whole outskirts cell short of it.
    const bankStart = Math.max(Math.abs(target[0]), Math.abs(target[1])) < meshHalf - 1;
    const reach = bankStart ? Math.max(40, document.frame.blockSizeMeters * 3) : document.frame.blockSizeMeters;
    for (const group of document.featureGroups) {
      if (group.kind !== "road" || group.sourceRoad?.index !== leg.sourceIndex) continue;
      if (group.locked || group.sourceRoad?.terminal === "riverLanding") continue;
      const ids = featureGroupVertices(document, group);
      if (ids.length < 2) continue;
      const atStart =
        distance(document.mesh.vertices[ids[0]].point, target) <
        distance(document.mesh.vertices[ids.at(-1)!].point, target);
      const id = atStart ? ids[0] : ids.at(-1)!;
      const inner = document.mesh.vertices[atStart ? ids[1] : ids.at(-2)!].point;
      const vertex = document.mesh.vertices[id];
      const gap = distance(vertex.point, target);
      if (gap < epsilon) break;
      if (gap > reach || vertex.locked || touched.has(id) || (!bankStart && !boundaryVertices.has(id))) continue;
      if (
        (document.gates ?? []).some(g => g.vertexId === id) ||
        document.featureGroups.some(g => g.id !== group.id && featureGroupVertices(document, g).includes(id)) ||
        Object.values(document.mesh.edges).some(e => e.locked && (e.a === id || e.b === id))
      )
        continue;
      const width = Math.max(group.style.widthMeters, defaultRoadWidthMeters(townExtentMeters(document.frame)));
      // A bank start sits on the shore itself. Aim the street straight at the
      // bridge foot when the leg only walks the bank to it, else at the bank
      // start; stop one road width short so the stroke cap stays dry.
      const shortOf = (aim: Point): Point | null => {
        const edge = distance(inner, aim);
        if (edge <= width) return null;
        const goal: Point = [
          aim[0] + ((inner[0] - aim[0]) * width) / edge,
          aim[1] + ((inner[1] - aim[1]) * width) / edge
        ];
        return lineHitsDocumentWater(document, [inner, goal], width, true) ? null : goal;
      };
      const foot = leg.pieces[1]?.kind === "bridge" ? piece.points.at(-1)! : null;
      const bridgeLead = hasStraightBridgeLead(leg);
      const footGoal = bankStart && foot && !bridgeLead ? shortOf(foot) : null;
      const goal = !bankStart || bridgeLead ? ([target[0], target[1]] as Point) : (footGoal ?? shortOf(target));
      if (
        !goal ||
        ((!bankStart || bridgeLead) && lineHitsDocumentWater(document, [inner, target, outward], width, true))
      )
        continue;
      const incident = Object.values(document.mesh.faces).filter(face =>
        face.boundary.some(ref => {
          const edge = document.mesh.edges[ref.edgeId];
          return edge.a === id || edge.b === id;
        })
      );
      if (incident.some(face => face.properties.locked || face.properties.water !== "land")) continue;
      const oldAreas = incident.map(face => polygonArea(facePoints(document.mesh, face)));
      const previous = vertex.point;
      vertex.point = goal;
      const valid = incident.every((face, index) => {
        const polygon = facePoints(document.mesh, face);
        return isSimplePolygon(polygon) && polygonArea(polygon) * oldAreas[index] > 0;
      });
      if (!valid) {
        vertex.point = previous;
        continue;
      }
      if (footGoal && foot) piece.points = [vertex.point, foot];
      else if (bankStart && !bridgeLead) piece.points.unshift(vertex.point);
      else piece.points[0] = vertex.point;
      touched.add(id);
      break;
    }
  }
}
