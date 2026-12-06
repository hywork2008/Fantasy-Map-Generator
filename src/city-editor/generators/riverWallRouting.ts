import type { CityDocument, EdgeRef, Id, Point } from "@/city-editor/types/document";
import { editorText } from "@/i18n/editorMessages";
import { aStar, type EdgeGraph } from "./edgeGraph";
import { featureGroupVertices } from "./features";
import { boundaryRings, castleWallIds } from "./fortifications";
import { isSimplePolygon, nearestOnPolyline, pointInPolygon, polygonCentroid, segmentSegmentHit } from "./geom";
import {
  clone,
  edgeBetween,
  facePoints,
  faceVertices,
  incidentEdges,
  incidentFaces,
  indexMeshEdges,
  splitFace
} from "./mesh";
import { moveVertexWithNeighbors } from "./meshDeformation";
import {
  alternatingPairs,
  type IncidentEdges,
  kindEdgeIds,
  openRiverWallPassage,
  orderedIncidentEdges,
  throughEdgesAt,
  vertexHasCrossing
} from "./passages";

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (segmentSegmentHit(a, b, c, d)) return 0;
  return Math.min(
    nearestOnPolyline(a, [c, d]).dist,
    nearestOnPolyline(b, [c, d]).dist,
    nearestOnPolyline(c, [a, b]).dist,
    nearestOnPolyline(d, [a, b]).dist
  );
}

/** Require an actual transverse crossing rather than a wall that grazes
 * the bank. Oblique crossings are valid; clearance is checked separately. */
function transverseArm(
  document: CityDocument,
  edgeId: Id,
  vertexId: Id,
  cache?: { riverEdges: Set<Id>; incident: IncidentEdges }
): boolean {
  const edge = document.mesh.edges[edgeId];
  const origin = document.mesh.vertices[vertexId].point;
  const other = document.mesh.vertices[edge.a === vertexId ? edge.b : edge.a].point;
  const dx = other[0] - origin[0],
    dy = other[1] - origin[1];
  // Only river edges at this vertex matter, so with the mesh index look at its edges alone.
  const riverEdges = cache
    ? cache.incident(vertexId).filter(e => cache.riverEdges.has(e.id))
    : [...kindEdgeIds(document, "river")].map(id => document.mesh.edges[id]);
  return riverEdges.every(river => {
    if (river.a !== vertexId && river.b !== vertexId) return true;
    const point = document.mesh.vertices[river.a === vertexId ? river.b : river.a].point;
    const rx = point[0] - origin[0],
      ry = point[1] - origin[1];
    return Math.abs(dx * ry - dy * rx) / Math.max(1e-7, Math.hypot(dx, dy) * Math.hypot(rx, ry)) > 1e-5;
  });
}

/** The bank approach may turn at a near-bank corner before reaching full
 * clearance. Follow only dry edges that increase distance from every channel;
 * never follow the river or permit a second geometric channel intersection. */
function bankApproachEdges(document: CityDocument, origin: Id, arms: Id[], gap: number, permitted?: Set<Id>): Set<Id> {
  const mesh = document.mesh;
  const channel = document.featureGroups.flatMap(g =>
    g.kind === "river"
      ? g.vertices.slice(1).map((b, i) => ({ a: g.vertices[i], b, radius: g.style.widthMeters / 2 }))
      : []
  );
  const riverVertices = new Set(channel.flatMap(c => [c.a, c.b]));
  const clearance = (id: Id) =>
    Math.min(
      ...channel.map(
        c =>
          nearestOnPolyline(mesh.vertices[id].point, [mesh.vertices[c.a].point, mesh.vertices[c.b].point]).dist -
          c.radius -
          gap
      )
    );
  const result = new Set(arms);
  const queue = arms.map(id => (mesh.edges[id].a === origin ? mesh.edges[id].b : mesh.edges[id].a));
  const visited = new Set<Id>();
  for (let at = 0; at < queue.length; at++) {
    const vertex = queue[at];
    if (visited.has(vertex) || clearance(vertex) >= 0) continue;
    visited.add(vertex);
    for (const edge of incidentEdges(mesh, vertex)) {
      if (permitted && !permitted.has(edge.id)) continue;
      const other = edge.a === vertex ? edge.b : edge.a;
      if (riverVertices.has(other) || clearance(other) <= clearance(vertex) + 1e-7) continue;
      if (
        channel.some(
          c =>
            segmentDistance(
              mesh.vertices[vertex].point,
              mesh.vertices[other].point,
              mesh.vertices[c.a].point,
              mesh.vertices[c.b].point
            ) < 1e-7
        )
      )
        continue;
      result.add(edge.id);
      queue.push(other);
    }
  }
  return result;
}

/** Face membership from the actual closed town curtain, including new split cells. */
export function enclosedTownFaces(document: CityDocument): Set<Id> | null {
  const castles = castleWallIds(document);
  const refs = document.featureGroups.flatMap(g => (g.kind === "wall" && !castles.has(g.id) ? g.segments : []));
  const rings = boundaryRings(document.mesh, refs);
  if (!rings.length) return null;
  const polygons = rings.map(ring =>
    ring.map(
      ref =>
        document.mesh.vertices[ref.forward ? document.mesh.edges[ref.edgeId].a : document.mesh.edges[ref.edgeId].b]
          .point
    )
  );
  return new Set(
    Object.values(document.mesh.faces)
      .filter(face => {
        const center = polygonCentroid(facePoints(document.mesh, face));
        return polygons.filter(poly => pointInPolygon(center, poly)).length % 2 === 1;
      })
      .map(face => face.id)
  );
}

/** Keep every pre-existing river vertex and its position. Insertions may only
 * subdivide the same river polyline; no channel is collapsed or moved. */
function preservesRivers(before: CityDocument, after: CityDocument): boolean {
  return before.featureGroups.every(group => {
    if (group.kind !== "river") return true;
    const next = after.featureGroups.find(g => g.id === group.id);
    if (next?.kind !== "river") return false;
    const line = group.vertices.map(id => before.mesh.vertices[id].point);
    let at = -1;
    for (const id of group.vertices) {
      const index = next.vertices.indexOf(id, at + 1);
      const point = after.mesh.vertices[id]?.point;
      if (
        index < 0 ||
        !point ||
        Math.hypot(point[0] - before.mesh.vertices[id].point[0], point[1] - before.mesh.vertices[id].point[1]) > 1e-7
      )
        return false;
      at = index;
    }
    return next.vertices.every(id => nearestOnPolyline(after.mesh.vertices[id].point, line).dist < 1e-7);
  });
}

type Box = [minX: number, minY: number, maxX: number, maxY: number];

function boundsOf(points: Point[]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    if (x < box[0]) box[0] = x;
    if (y < box[1]) box[1] = y;
    if (x > box[2]) box[2] = x;
    if (y > box[3]) box[3] = y;
  }
  return box;
}

function insideBox(p: Point, box: Box): boolean {
  return p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3];
}

export interface RiverWallRepair {
  document: CityDocument;
  issues: string[];
  preparedPassages: Id[];
  splitFaces: number;
  adjustments: string[];
}

/** Replace river-conflicting curtain runs by inland mesh paths. Try dry paths
 * first, then existing transverse passages, then local dry chords and a
 * single chord per crossing run. Failed opening trials are discarded;
 * usable openings survive later routing failures.
 * These passages belong to walls, never to the road-gate list. */
/** Farthest a replacement curtain may stray from its original line, in blocks. */
const MAX_DETOUR_BLOCKS = 1.75;

export function repairRiverWalls(
  source: CityDocument,
  urbanRegions: Point[][],
  protectedFaces: Set<Id> = new Set(),
  curtainRegions?: Point[][]
): RiverWallRepair {
  let document = clone(source);
  const preparedPassages = new Set<Id>();
  const preparationIssues: string[] = [];
  const adjustments: string[] = [];
  let routingIssues: string[] = [];
  let failedDetours: { start: Id; end: Id }[] = [];
  // All mesh helpers honour face locks. Temporarily protect reserved castle
  // faces too, then restore their persisted lock state before returning.
  for (const id of protectedFaces) if (document.mesh.faces[id]) document.mesh.faces[id].properties.locked = true;
  const protectedPoints = [...protectedFaces].flatMap(id =>
    source.mesh.faces[id] ? [polygonCentroid(facePoints(source.mesh, source.mesh.faces[id]))] : []
  );

  const regionBoxes = urbanRegions.map(boundsOf);
  const curtainBoxes = curtainRegions?.map(boundsOf);
  const reroute = (allowCrossings: boolean, trialPassage?: { vertex: Id; arms: Id[] }) => {
    routingIssues = [];
    failedDetours = [];
    const mesh = document.mesh;
    const ids = Object.keys(mesh.vertices);
    const index = new Map(ids.map((id, i) => [id, i]));
    const graph: EdgeGraph = { points: ids.map(id => mesh.vertices[id].point), adjacency: ids.map(() => []) };
    const edgeAt = new Map<string, (typeof mesh.edges)[string]>();
    for (const edge of Object.values(mesh.edges)) {
      const a = index.get(edge.a)!,
        b = index.get(edge.b)!;
      const w = Math.hypot(graph.points[a][0] - graph.points[b][0], graph.points[a][1] - graph.points[b][1]);
      graph.adjacency[a].push({ to: b, w });
      graph.adjacency[b].push({ to: a, w });
      edgeAt.set(`${Math.min(a, b)},${Math.max(a, b)}`, edge);
    }
    const rivers = document.featureGroups.filter(g => g.kind === "river");
    const channel = rivers.flatMap(g =>
      g.vertices.slice(1).map((id, i) => ({ a: g.vertices[i], b: id, radius: g.style.widthMeters / 2 }))
    );
    // The mesh does not change while one reroute runs (only wall groups are replaced),
    // so one index answers every "which edges meet at this vertex" below.
    const meshIndex = indexMeshEdges(mesh);
    const riverEdges = kindEdgeIds(document, "river", meshIndex),
      roadEdges = kindEdgeIds(document, "road");
    const riverVertices = new Set(channel.flatMap(e => [e.a, e.b]));
    const everyRiverVertex = new Set(rivers.flatMap(g => g.vertices));
    const arm = { riverEdges, incident: meshIndex.incident };
    // The wall edge set follows the walls as they are replaced one by one.
    let currentWalls: Set<Id> | null = null;
    const wallsNow = (): Set<Id> => (currentWalls ??= kindEdgeIds(document, "wall"));
    const wallEdges = wallsNow();
    const passages = new Map(
      [...riverVertices].map(id => {
        // Keep an already consumed, valid crossing even when a straighter
        // unused pair exists at the same junction.
        const arms = vertexHasCrossing(document, id, "wall", "river", wallEdges, riverEdges, meshIndex.incident)
          ? meshIndex
              .incident(id)
              .filter(edge => wallEdges.has(edge.id))
              .map(edge => edge.id)
          : throughEdgesAt(document, id, "river", true, riverEdges, everyRiverVertex, meshIndex.incident).map(
              edge => edge.id
            );
        return [id, new Set(trialPassage?.vertex === id ? trialPassage.arms : arms)];
      })
    );
    // A point outside a polygon's bounding box is outside the polygon: test the box first.
    const interior = new Set(
      Object.values(mesh.faces)
        .filter(face => {
          const centre = polygonCentroid(facePoints(mesh, face));
          return urbanRegions.some((poly, i) => insideBox(centre, regionBoxes[i]) && pointInPolygon(centre, poly));
        })
        .map(face => face.id)
    );
    const crossingCorridor = new Set(interior);
    for (const edge of Object.values(mesh.edges)) {
      if (edge.leftFace && edge.rightFace && (interior.has(edge.leftFace) || interior.has(edge.rightFace))) {
        crossingCorridor.add(edge.leftFace);
        crossingCorridor.add(edge.rightFace);
      }
    }
    const curtainFaces =
      curtainRegions &&
      new Set(
        Object.values(mesh.faces)
          .filter(face => {
            const at = polygonCentroid(facePoints(mesh, face));
            return curtainRegions.some((poly, i) => insideBox(at, curtainBoxes![i]) && pointInPolygon(at, poly));
          })
          .map(face => face.id)
      );
    const castles = castleWallIds(document);
    for (const group of document.featureGroups) {
      if (group.kind !== "wall" || group.locked || castles.has(group.id) || !group.id.startsWith("gc:")) continue;
      const gap = group.style.widthMeters / 2 + 2;
      const approachEdges = new Set(
        [...passages].flatMap(([id, arms]) =>
          arms.size === 2 && [...arms].every(edge => transverseArm(document, edge, id, arm))
            ? [...bankApproachEdges(document, id, [...arms], gap)]
            : []
        )
      );
      // `gap`, the channel and the approach set are fixed for this wall, so each answer below
      // depends only on its arguments; the search asks for the same edges again and again.
      const clearAnswers = new Map<Id, boolean>();
      const clearVertex = (id: Id): boolean => {
        let answer = clearAnswers.get(id);
        if (answer === undefined) {
          answer = channel.every(
            c =>
              nearestOnPolyline(mesh.vertices[id].point, [mesh.vertices[c.a].point, mesh.vertices[c.b].point]).dist >=
              c.radius + gap
          );
          clearAnswers.set(id, answer);
        }
        return answer;
      };
      const allowedAnswers = new Map<string, boolean>();
      const allowedEdge = (edgeId: Id, crossings: boolean): boolean => {
        const key = crossings ? `${edgeId}+` : edgeId;
        let answer = allowedAnswers.get(key);
        if (answer === undefined) {
          answer = computeAllowedEdge(edgeId, crossings);
          allowedAnswers.set(key, answer);
        }
        return answer;
      };
      const computeAllowedEdge = (edgeId: Id, crossings: boolean) => {
        const edge = mesh.edges[edgeId];
        if (riverEdges.has(edgeId)) return false;
        // Keep inner-curtain repairs inside the outer wall's reserved buffer.
        // Split cells inherit this corridor geometrically on each reroute.
        if (curtainFaces && ![edge.leftFace, edge.rightFace].some(id => id && curtainFaces.has(id))) return false;
        const touching = [edge.a, edge.b].filter(id => riverVertices.has(id));
        if (touching.length > 1) return false;
        if (
          touching.length &&
          (!crossings || !passages.get(touching[0])?.has(edgeId) || !transverseArm(document, edgeId, touching[0], arm))
        )
          return false;
        const crossingOrigin =
          touching[0] ??
          (crossings
            ? [...passages].find(([id, arms]) => {
                if (arms.size !== 2) return false;
                const origin = mesh.vertices[id].point;
                return [...arms].some(armId => {
                  const arm = mesh.edges[armId];
                  const end = mesh.vertices[arm.a === id ? arm.b : arm.a].point;
                  const dx = end[0] - origin[0],
                    dy = end[1] - origin[1],
                    length = Math.hypot(dx, dy);
                  return (
                    length > 1e-7 &&
                    [edge.a, edge.b].every(vertex => {
                      const p = mesh.vertices[vertex].point;
                      return Math.abs((p[0] - origin[0]) * dy - (p[1] - origin[1]) * dx) / length < 1e-5;
                    })
                  );
                });
              })?.[0]
            : undefined);
        if (crossings && approachEdges.has(edgeId))
          return channel.every(
            c =>
              (touching[0] && (c.a === touching[0] || c.b === touching[0])) ||
              segmentDistance(
                mesh.vertices[edge.a].point,
                mesh.vertices[edge.b].point,
                mesh.vertices[c.a].point,
                mesh.vertices[c.b].point
              ) > 1e-7
          );
        return channel.every(c => {
          if (
            crossingOrigin &&
            nearestOnPolyline(mesh.vertices[crossingOrigin].point, [mesh.vertices[c.a].point, mesh.vertices[c.b].point])
              .dist <
              c.radius + gap
          )
            return true;
          return (
            segmentDistance(
              mesh.vertices[edge.a].point,
              mesh.vertices[edge.b].point,
              mesh.vertices[c.a].point,
              mesh.vertices[c.b].point
            ) >=
            c.radius + gap
          );
        });
      };
      let refs = group.segments.slice();
      let vertices = featureGroupVertices(document, group);
      const closed = vertices[0] === vertices.at(-1);
      if (closed) {
        const pivot = vertices.slice(0, -1).findIndex(clearVertex);
        if (pivot >= 0) {
          refs = [...refs.slice(pivot), ...refs.slice(0, pivot)];
          vertices = refs.map(ref => (ref.forward ? mesh.edges[ref.edgeId].a : mesh.edges[ref.edgeId].b));
          vertices.push(vertices[0]);
        }
      }
      const originalPolygon = closed ? vertices.slice(0, -1).map(id => mesh.vertices[id].point) : null;
      const output: EdgeRef[] = [];
      for (let i = 0; i < refs.length; ) {
        const bad = (at: number) =>
          !allowedEdge(refs[at].edgeId, true) ||
          [vertices[at], vertices[at + 1]].some(
            id =>
              riverVertices.has(id) &&
              !vertexHasCrossing(document, id, "wall", "river", wallsNow(), riverEdges, meshIndex.incident)
          );
        if (!bad(i)) {
          output.push(refs[i++]);
          continue;
        }
        // An admissible transverse arm can still end inside the rendered
        // river width. Start the replacement before entering that width,
        // rather than asking A* to start at a forbidden river-bank vertex.
        while (i > 0 && !clearVertex(vertices[i])) {
          i--;
          output.pop();
        }
        let end = i + 1;
        while (end < refs.length && (bad(end) || !clearVertex(vertices[end]))) end++;
        const startId = vertices[i],
          endId = vertices[end];
        const removed = new Set(refs.slice(i, end).map(ref => ref.edgeId));
        const barriers = new Set(
          document.featureGroups.flatMap(g =>
            g.kind === "wall" ? g.segments.filter(ref => !removed.has(ref.edgeId)).map(ref => ref.edgeId) : []
          )
        );
        for (const ref of output) barriers.add(ref.edgeId);
        const reservedVertices = new Set(
          [...barriers].flatMap(id => [mesh.edges[id].a, mesh.edges[id].b]).filter(id => id !== startId && id !== endId)
        );
        const nodes =
          clearVertex(startId) && clearVertex(endId)
            ? aStar(graph, index.get(startId)!, index.get(endId)!, (a, b, w) => {
                const edge = edgeAt.get(`${Math.min(a, b)},${Math.max(a, b)}`)!;
                if (
                  barriers.has(edge.id) ||
                  roadEdges.has(edge.id) ||
                  reservedVertices.has(edge.a) ||
                  reservedVertices.has(edge.b) ||
                  !allowedEdge(edge.id, allowCrossings)
                )
                  return Infinity;
                const faces = [edge.leftFace, edge.rightFace].filter((id): id is Id => !!id);
                if (
                  !faces.some(id => crossingCorridor.has(id)) ||
                  faces.some(id => protectedFaces.has(id) || mesh.faces[id].properties.water !== "land")
                )
                  return Infinity;
                const midpoint: Point = [
                  (mesh.vertices[edge.a].point[0] + mesh.vertices[edge.b].point[0]) / 2,
                  (mesh.vertices[edge.a].point[1] + mesh.vertices[edge.b].point[1]) / 2
                ];
                const deviation = originalPolygon
                  ? nearestOnPolyline(midpoint, [...originalPolygon, originalPolygon[0]]).dist
                  : 0;
                // A shared river run needs a local bank detour. A route deep
                // inside the town can be shorter but consumes whole districts;
                // leave it unresolved so passage/cell splitting can repair it.
                // One block left curtains open when a river bend forced the
                // detour two cells off the old line.
                if (originalPolygon && deviation > source.frame.blockSizeMeters * MAX_DETOUR_BLOCKS) return Infinity;
                return w * (1 + deviation / Math.max(1, gap));
              })
            : null;
        if (!nodes) {
          failedDetours.push({ start: startId, end: endId });
          routingIssues.push(
            editorText("cityEditor.messages.wallDetourAroundRiverFailedStartEndOriginalEdges", {
              value0: startId,
              value1: endId,
              value2:
                !clearVertex(startId) || !clearVertex(endId)
                  ? editorText("cityEditor.messages.searchEndpointIsWithinRiverClearance")
                  : editorText("cityEditor.messages.cannotConnectUsingPassableEdges"),
              value3: refs
                .slice(i, end)
                .map(ref => ref.edgeId)
                .join(", ")
            })
          );
          // Keep the rejected run editable, but retain successful replacements
          // elsewhere in the same curtain instead of reverting the whole wall.
          output.push(...refs.slice(i, end));
          i = end;
          continue;
        }
        output.push(
          ...nodes.slice(1).map((b, j) => {
            const edge = edgeAt.get(`${Math.min(nodes[j], b)},${Math.max(nodes[j], b)}`)!;
            return { edgeId: edge.id, forward: edge.a === ids[nodes[j]] };
          })
        );
        i = end;
      }
      const points = output.map(
        ref => mesh.vertices[ref.forward ? mesh.edges[ref.edgeId].a : mesh.edges[ref.edgeId].b].point
      );
      // A coarse cell's centroid can sit in the river margin being given up.
      // The burg at the map origin is the centre that has to stay enclosed.
      const keepsTown =
        !originalPolygon || pointInPolygon(polygonCentroid(originalPolygon), points) || pointInPolygon([0, 0], points);
      if (
        closed &&
        (!isSimplePolygon(points) ||
          !keepsTown ||
          protectedPoints.some(
            p => originalPolygon && pointInPolygon(p, originalPolygon) && !pointInPolygon(p, points)
          ))
      ) {
        routingIssues.push(
          editorText("cityEditor.messages.cannotAdoptDetourForWallLoopIntersectionOrChangedEnclosed", {
            value0: group.id
          })
        );
        continue;
      }
      group.segments = output;
      currentWalls = null;
    }
  };

  const conflicts = () => {
    const walls = kindEdgeIds(document, "wall"),
      rivers = kindEdgeIds(document, "river");
    // The document is unchanged during one scan; reuse the edge sets and per-vertex answers.
    const crossings = new Map<Id, boolean>();
    const crossingAt = (id: Id): boolean => {
      let value = crossings.get(id);
      if (value === undefined) {
        value = vertexHasCrossing(document, id, "wall", "river", walls, rivers);
        crossings.set(id, value);
      }
      return value;
    };
    const vertices = new Set([...rivers].flatMap(id => [document.mesh.edges[id].a, document.mesh.edges[id].b]));
    const result: string[] = [];
    for (const id of walls)
      if (rivers.has(id)) result.push(editorText("cityEditor.messages.wallAndRiverShareEdge", { value0: id }));
    for (const id of new Set([...walls].flatMap(edge => [document.mesh.edges[edge].a, document.mesh.edges[edge].b])))
      if (vertices.has(id) && !crossingAt(id))
        result.push(editorText("cityEditor.messages.cannotSecureARiverPassageAtVertex", { value0: id }));
    for (const group of document.featureGroups) {
      if (group.kind !== "wall" || group.locked || !group.id.startsWith("gc:") || castleWallIds(document).has(group.id))
        continue;
      const gap = group.style.widthMeters / 2 + 2;
      const groupEdges = new Set(group.segments.map(ref => ref.edgeId));
      const approaches = new Set(
        featureGroupVertices(document, group).flatMap(id =>
          vertices.has(id) && crossingAt(id)
            ? [
                ...bankApproachEdges(
                  document,
                  id,
                  [...groupEdges].filter(
                    edge => document.mesh.edges[edge].a === id || document.mesh.edges[edge].b === id
                  ),
                  gap,
                  groupEdges
                )
              ]
            : []
        )
      );
      for (const ref of group.segments) {
        const edge = document.mesh.edges[ref.edgeId];
        if (rivers.has(edge.id) || approaches.has(edge.id)) continue;
        const crossing =
          [edge.a, edge.b].find(id => vertices.has(id) && crossingAt(id) && transverseArm(document, edge.id, id)) ??
          featureGroupVertices(document, group).find(id => {
            if (!vertices.has(id) || !crossingAt(id)) return false;
            const origin = document.mesh.vertices[id].point;
            const a = document.mesh.vertices[edge.a].point,
              b = document.mesh.vertices[edge.b].point;
            const dx = b[0] - a[0],
              dy = b[1] - a[1],
              length = Math.hypot(dx, dy);
            return (
              length > 1e-7 &&
              Math.abs((origin[0] - a[0]) * dy - (origin[1] - a[1]) * dx) / length < 1e-5 &&
              transverseArm(document, edge.id, id)
            );
          });
        const tooClose = document.featureGroups.some(
          river =>
            river.kind === "river" &&
            river.vertices.slice(1).some((b, i) => {
              const a = river.vertices[i];
              if (
                crossing &&
                nearestOnPolyline(document.mesh.vertices[crossing].point, [
                  document.mesh.vertices[a].point,
                  document.mesh.vertices[b].point
                ]).dist <
                  river.style.widthMeters / 2 + gap
              )
                return false;
              return (
                segmentDistance(
                  document.mesh.vertices[edge.a].point,
                  document.mesh.vertices[edge.b].point,
                  document.mesh.vertices[a].point,
                  document.mesh.vertices[b].point
                ) <
                river.style.widthMeters / 2 + gap - 1e-7
              );
            })
        );
        if (tooClose)
          result.push(editorText("cityEditor.messages.insufficientWallRiverClearanceAtEdge", { value0: edge.id }));
      }
    }
    return result;
  };
  // Width-only conflicts do not need topology changes. Compare small wall
  // and channel displacements against the shape of the whole town curtain.
  const separateNearBanks = () => {
    const originalPoints = document.featureGroups.flatMap(g =>
      g.kind === "wall" && !castleWallIds(document).has(g.id)
        ? featureGroupVertices(document, g).map(id => document.mesh.vertices[id].point)
        : []
    );
    if (!originalPoints.length) return;
    const center: Point = [0, 1].map(
      axis => originalPoints.reduce((sum, p) => sum + p[axis], 0) / originalPoints.length
    ) as Point;
    const roundness = (doc: CityDocument) => {
      const radii = doc.featureGroups.flatMap(g =>
        g.kind === "wall" && !castleWallIds(doc).has(g.id)
          ? featureGroupVertices(doc, g).map(id =>
              Math.hypot(doc.mesh.vertices[id].point[0] - center[0], doc.mesh.vertices[id].point[1] - center[1])
            )
          : []
      );
      const mean = radii.reduce((sum, r) => sum + r, 0) / radii.length;
      return radii.reduce((sum, r) => sum + (r - mean) ** 2, 0) / radii.length / Math.max(1, mean ** 2);
    };
    const startPoints = new Map(Object.values(document.mesh.vertices).map(v => [v.id, v.point]));
    for (let iteration = 0; iteration < 24; iteration++) {
      const before = document;
      const existing = new Set(conflicts());
      const edgeIds = [...existing].flatMap(message =>
        (message.match(/\be\d+\b/g) ?? []).filter(
          edgeId =>
            message === editorText("cityEditor.messages.insufficientWallRiverClearanceAtEdge", { value0: edgeId })
        )
      );
      if (!edgeIds.length) break;
      const walls = kindEdgeIds(before, "wall"),
        rivers = kindEdgeIds(before, "river");
      const wallVertices = new Set([...walls].flatMap(id => [before.mesh.edges[id].a, before.mesh.edges[id].b]));
      const riverVertices = new Set([...rivers].flatMap(id => [before.mesh.edges[id].a, before.mesh.edges[id].b]));
      const fixed = new Set([
        ...wallVertices,
        ...[...kindEdgeIds(before, "road")].flatMap(id => [before.mesh.edges[id].a, before.mesh.edges[id].b]),
        ...before.gates.map(gate => gate.vertexId),
        ...before.featureGroups.flatMap(group =>
          group.kind === "river"
            ? [
                group.vertices[0],
                group.vertices.at(-1)!,
                ...[group.source?.vertexId, group.mouth?.vertexId].filter((id): id is Id => !!id)
              ]
            : []
        )
      ]);
      const deficit = (doc: CityDocument) =>
        edgeIds.reduce((sum, id) => {
          const edge = doc.mesh.edges[id];
          const wall = doc.featureGroups.find(g => g.kind === "wall" && g.segments.some(r => r.edgeId === id))!;
          return (
            sum +
            doc.featureGroups.reduce(
              (total, river) =>
                river.kind !== "river"
                  ? total
                  : total +
                    river.vertices
                      .slice(1)
                      .reduce(
                        (amount, b, i) =>
                          amount +
                          Math.max(
                            0,
                            wall.style.widthMeters / 2 +
                              river.style.widthMeters / 2 +
                              2 -
                              segmentDistance(
                                doc.mesh.vertices[edge.a].point,
                                doc.mesh.vertices[edge.b].point,
                                doc.mesh.vertices[river.vertices[i]].point,
                                doc.mesh.vertices[b].point
                              )
                          ),
                        0
                      ),
              0
            )
          );
        }, 0);
      const oldDeficit = deficit(before),
        oldRoundness = roundness(before);
      const choices: {
        doc: CityDocument;
        id: Id;
        kind: "wall" | "river";
        roundness: number;
        distance: number;
        deficit: number;
      }[] = [];
      for (const edgeId of edgeIds) {
        const edge = before.mesh.edges[edgeId];
        for (const id of [edge.a, edge.b]) {
          if (riverVertices.has(id)) continue;
          const p = before.mesh.vertices[id].point;
          for (const river of before.featureGroups) {
            if (river.kind !== "river") continue;
            const near = nearestOnPolyline(
              p,
              river.vertices.map(v => before.mesh.vertices[v].point)
            );
            if (near.dist < 1e-7) continue;
            const wall = before.featureGroups.find(
              g => g.kind === "wall" && g.segments.some(r => r.edgeId === edgeId)
            )!;
            const amount = wall.style.widthMeters / 2 + river.style.widthMeters / 2 + 2 - near.dist + 0.25;
            if (amount <= 0) continue;
            const direction: Point = [(p[0] - near.point[0]) / near.dist, (p[1] - near.point[1]) / near.dist];
            const candidates: { id: Id; kind: "wall" | "river"; sign: number }[] = [{ id, kind: "wall", sign: 1 }];
            if (!river.locked && river.id.startsWith("gc:"))
              for (const vertex of [river.vertices[near.segIndex], river.vertices[near.segIndex + 1]]) {
                if (
                  !wallVertices.has(vertex) &&
                  vertex !== river.vertices[0] &&
                  vertex !== river.vertices.at(-1) &&
                  vertex !== river.source?.vertexId &&
                  vertex !== river.mouth?.vertexId
                )
                  candidates.push({ id: vertex, kind: "river", sign: -1 });
              }
            for (const candidate of candidates) {
              if (before.gates?.some(g => g.vertexId === candidate.id)) continue;
              const from = before.mesh.vertices[candidate.id].point;
              const to: Point = [
                from[0] + direction[0] * amount * candidate.sign,
                from[1] + direction[1] * amount * candidate.sign
              ];
              const start = startPoints.get(candidate.id)!;
              if (Math.hypot(to[0] - start[0], to[1] - start[1]) > before.frame.blockSizeMeters * 0.4) continue;
              const anchored = new Set(fixed);
              anchored.delete(candidate.id);
              const moved = moveVertexWithNeighbors(
                before,
                candidate.id,
                to,
                anchored,
                startPoints,
                before.frame.blockSizeMeters * 0.4
              );
              if (!moved) continue;
              // Channel displacement must not introduce a self intersection.
              const channelValid = moved.featureGroups.every(
                g =>
                  g.kind !== "river" ||
                  g.vertices
                    .slice(1)
                    .every((b, i) =>
                      g.vertices
                        .slice(i + 3)
                        .every(
                          (d, offset) =>
                            !segmentSegmentHit(
                              moved.mesh.vertices[g.vertices[i]].point,
                              moved.mesh.vertices[b].point,
                              moved.mesh.vertices[g.vertices[i + offset + 2]].point,
                              moved.mesh.vertices[d].point
                            )
                        )
                    )
              );
              if (!channelValid) continue;
              document = moved;
              const newIssues = conflicts();
              document = before;
              const nextDeficit = deficit(moved);
              if (newIssues.some(issue => !existing.has(issue)) || nextDeficit >= oldDeficit - 1e-6) continue;
              choices.push({
                doc: moved,
                id: candidate.id,
                kind: candidate.kind,
                roundness: roundness(moved),
                distance: amount,
                deficit: nextDeficit
              });
            }
          }
        }
      }
      const wallChoices = choices.filter(c => c.kind === "wall" && c.roundness <= oldRoundness + 1e-7);
      const riverChoices = choices.filter(c => c.kind === "river");
      const pool = wallChoices.length ? wallChoices : riverChoices.length ? riverChoices : choices;
      pool.sort((a, b) => a.deficit - b.deficit || a.roundness - b.roundness || a.distance - b.distance);
      const best = pool[0];
      if (!best) break;
      document = best.doc;
      adjustments.push(
        editorText("cityEditor.messages.clearanceAdjustmentMComparingWholeWallCircularity", {
          value0:
            best.kind === "wall"
              ? editorText("cityEditor.messages.townWalls")
              : editorText("cityEditor.messages.riverRiverWallRouting"),
          value1: best.id,
          value2: best.distance.toFixed(2)
        })
      );
    }
  };
  separateNearBanks();
  reroute(false);
  if (conflicts().length) reroute(true);
  if (conflicts().length) {
    // A curtain that touches a river bend may only need a dry chord between
    // its approach and exit. Do not force a new crossing at the river vertex.
    for (const { start, end } of failedDetours.slice()) {
      const before = document;
      const existingConflicts = new Set(conflicts());
      if (edgeBetween(before.mesh, start, end)) continue;
      for (const face of incidentFaces(before.mesh, start)) {
        if (
          face.properties.locked ||
          face.properties.water !== "land" ||
          !faceVertices(before.mesh, face).includes(end)
        )
          continue;
        const split = splitFace(before, face.id, start, end);
        if (!split) continue;
        const chord = edgeBetween(split.mesh, start, end)!;
        document = split;
        reroute(true);
        const nextConflicts = conflicts();
        // Clearance and closed-curtain checks run in the normal router. Keep
        // the cut only when the wall consumes it and it resolves conflicts.
        if (
          kindEdgeIds(document, "wall").has(chord.id) &&
          nextConflicts.length < existingConflicts.size &&
          nextConflicts.every(issue => existingConflicts.has(issue))
        )
          break;
        document = before;
      }
    }
    reroute(true);
  }
  if (conflicts().length) {
    // Prepare the entry/exit crossings together with their consuming curtain
    // path. Unused opening trials remain private and never alter the map.
    const base = clone(document);
    const rivers = kindEdgeIds(base, "river");
    const riverVertices = new Set(base.featureGroups.flatMap(group => (group.kind === "river" ? group.vertices : [])));
    const runs: Id[][] = [];
    for (const group of base.featureGroups) {
      if (group.kind !== "wall" || group.locked || !group.id.startsWith("gc:")) continue;
      let run: Id[] = [];
      for (const ref of group.segments) {
        const edge = base.mesh.edges[ref.edgeId];
        const touching = [edge.a, edge.b].filter(id => riverVertices.has(id));
        const blocked =
          rivers.has(ref.edgeId) ||
          touching.some(id => !vertexHasCrossing(base, id, "wall", "river") || !transverseArm(base, ref.edgeId, id));
        if (blocked) {
          for (const id of touching) if (!run.includes(id)) run.push(id);
        } else if (run.length) {
          runs.push(run);
          run = [];
        }
      }
      if (run.length) runs.push(run);
    }
    for (const run of runs) {
      const beforeRun = document;
      const existingWallEdges = kindEdgeIds(beforeRun, "wall");
      const candidates = [...new Set([run[0], run.at(-1)!, ...run])];
      let usedIds: Id[] = [];
      const trials: { vertex: Id; face?: Id; target?: Id }[] = [];
      for (const vertex of candidates) {
        // Prefer a single diagonal to an existing land corner. A normal ray
        // can cut both banks yet miss the useful v79→v53 replacement entirely.
        for (const face of incidentFaces(beforeRun.mesh, vertex)) {
          if (face.properties.locked || face.properties.water !== "land") continue;
          for (const target of faceVertices(beforeRun.mesh, face)) {
            if (target === vertex || riverVertices.has(target) || edgeBetween(beforeRun.mesh, vertex, target)) continue;
            trials.push({ vertex, face: face.id, target });
          }
        }
      }
      const existingWallVertices = new Set(
        beforeRun.featureGroups.flatMap(group => (group.kind === "wall" ? featureGroupVertices(beforeRun, group) : []))
      );
      const chordLength = (trial: { vertex: Id; target?: Id }) => {
        const a = beforeRun.mesh.vertices[trial.vertex].point,
          b = beforeRun.mesh.vertices[trial.target!].point;
        return Math.hypot(a[0] - b[0], a[1] - b[1]);
      };
      trials.sort(
        (a, b) =>
          Number(existingWallVertices.has(b.target!)) - Number(existingWallVertices.has(a.target!)) ||
          chordLength(a) - chordLength(b)
      );
      // Fall back to the normal corridor at one river vertex only.
      for (const vertex of candidates) trials.push({ vertex });
      for (const trial of trials) {
        document = clone(beforeRun);
        const opened =
          trial.face && trial.target
            ? splitFace(document, trial.face, trial.vertex, trial.target)
            : openRiverWallPassage(document, trial.vertex);
        if (!opened || !preservesRivers(document, opened)) continue;
        const chord = trial.target ? edgeBetween(opened.mesh, trial.vertex, trial.target) : null;
        const ordered = orderedIncidentEdges(opened, trial.vertex);
        const riverArms = ordered.filter(edge => rivers.has(edge.id)).map(edge => edge.id);
        // A new diagonal can cross through several opposite land arms. The
        // straightest pair may miss the existing curtain's exit entirely.
        const pairs = chord
          ? ordered
              .filter(edge => {
                const other = edge.a === trial.vertex ? edge.b : edge.a;
                return (
                  !riverVertices.has(other) &&
                  alternatingPairs(ordered, riverArms, [chord.id, edge.id]) &&
                  transverseArm(opened, edge.id, trial.vertex)
                );
              })
              .sort((a, b) => Number(existingWallEdges.has(b.id)) - Number(existingWallEdges.has(a.id)))
              .map(edge => [chord.id, edge.id])
          : [throughEdgesAt(opened, trial.vertex, "river", true).map(edge => edge.id)];
        for (const arms of pairs) {
          if (arms.length !== 2 || !arms.every(id => transverseArm(opened, id, trial.vertex))) continue;
          document = clone(opened);
          reroute(true, { vertex: trial.vertex, arms });
          if (!vertexHasCrossing(document, trial.vertex, "wall", "river")) continue;
          // Publish a cell cut only when the curtain consumes that exact edge.
          if (chord && !kindEdgeIds(document, "wall").has(chord.id)) continue;
          usedIds = [trial.vertex];
          break;
        }
        if (usedIds.length) break;
      }
      if (!usedIds.length) {
        // A geometrically open junction is not a prepared wall passage until
        // the curtain actually consumes it. Do not publish unused cell cuts.
        document = beforeRun;
        preparationIssues.push(
          editorText("cityEditor.messages.cannotSecureAWallRouteAcrossTheRiverEntryCandidates", {
            value0: run[0],
            value1: run.at(-1),
            value2: run.join(", ")
          })
        );
      } else {
        for (const id of usedIds) preparedPassages.add(id);
      }
    }
    reroute(true);
  }
  const riverVertices = new Set(
    [...kindEdgeIds(document, "river")].flatMap(id => [document.mesh.edges[id].a, document.mesh.edges[id].b])
  );
  for (const group of document.featureGroups) {
    if (group.kind !== "wall" || group.locked || !group.id.startsWith("gc:")) continue;
    group.riverPassages = [...new Set(featureGroupVertices(document, group))].filter(
      id => riverVertices.has(id) && vertexHasCrossing(document, id, "wall", "river")
    );
  }
  const finalConflicts = conflicts();
  const issues = finalConflicts.length ? [...preparationIssues, ...routingIssues, ...finalConflicts] : [];
  // A rejected wall is still a real, editable feature in the partial city.
  // Failure highlighting belongs to the renderer, never substitutes for or
  // deletes the curtain's segments when the diagnostic overlay is closed.
  for (const id of protectedFaces)
    if (document.mesh.faces[id] && source.mesh.faces[id])
      document.mesh.faces[id].properties.locked = source.mesh.faces[id].properties.locked;
  return {
    document,
    issues,
    preparedPassages: [...preparedPassages],
    adjustments,
    splitFaces: Object.keys(document.mesh.faces).length - Object.keys(source.mesh.faces).length
  };
}
