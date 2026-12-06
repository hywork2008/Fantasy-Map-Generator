import { featureGroupVertices } from "@/city-editor/generators/features";
import { townGates } from "@/city-editor/generators/fortifications";
import { isSimplePolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import {
  createFaceSplitSession,
  edgeBetween,
  facePoints,
  faceVertices,
  incidentFaces,
  indexMeshEdges,
  insertEdgeVertex,
  splitFace
} from "@/city-editor/generators/mesh";
import { kindEdgeIds } from "@/city-editor/generators/passages";
import type { CityDocument, Id } from "@/city-editor/types/document";

/** Connect the dry edges of bank-side cells through their interiors. Routing
 * along the original perimeter alone can strand an entire bank at river
 * vertices, even when neighbouring land cells form a continuous corridor. */
export function connectDryCellInteriors(document: CityDocument, shoreEdges: ReadonlySet<Id> = new Set()): CityDocument {
  let next = document;
  const barriers = new Set([...kindEdgeIds(document, "river"), ...kindEdgeIds(document, "wall")]);
  const barrierVertices = new Set([...barriers].flatMap(id => [document.mesh.edges[id].a, document.mesh.edges[id].b]));
  const bridgeEdges = new Set(
    document.featureGroups.flatMap(group =>
      group.kind === "road" && group.id.startsWith("gc:bridge-") ? group.segments.map(ref => ref.edgeId) : []
    )
  );
  const midpointOf = new Map<Id, Id>();
  for (const original of Object.values(document.mesh.faces)) {
    if (original.properties.locked || original.properties.water !== "land") continue;
    if (!faceVertices(document.mesh, original).some(id => barrierVertices.has(id))) continue;
    const dryEdges = original.boundary
      .map(ref => document.mesh.edges[ref.edgeId])
      .filter(
        edge =>
          !barriers.has(edge.id) &&
          !shoreEdges.has(edge.id) &&
          [edge.leftFace, edge.rightFace].every(id => !id || document.mesh.faces[id].properties.water === "land")
      );
    // Boundary edges joined at an ordinary dry corner already communicate.
    // Split only when the river/wall vertices separate two such runs.
    const remaining = new Set(dryEdges);
    const representatives: typeof dryEdges = [];
    for (const edge of dryEdges) {
      if (!remaining.delete(edge)) continue;
      representatives.push(edge);
      const queue = [edge];
      for (const current of queue) {
        for (const other of remaining) {
          if (![current.a, current.b].some(id => !barrierVertices.has(id) && [other.a, other.b].includes(id))) continue;
          remaining.delete(other);
          queue.push(other);
        }
      }
    }
    if (representatives.length < 2) continue;
    const vertices: Id[] = [];
    for (const edge of representatives) {
      let vertex = midpointOf.get(edge.id);
      if (bridgeEdges.has(edge.id)) {
        vertex = [edge.a, edge.b].find(id => !barrierVertices.has(id));
        if (!vertex) continue;
      }
      if (!vertex) {
        const inserted = insertEdgeVertex(next, edge.id, 0.5);
        if (!inserted) continue;
        next = inserted.document;
        vertex = inserted.vertexId;
        midpointOf.set(edge.id, vertex);
      }
      vertices.push(vertex);
    }
    for (let i = 1; i < vertices.length; i++) {
      const a = vertices[i - 1],
        b = vertices[i];
      if (edgeBetween(next.mesh, a, b)) continue;
      const face = incidentFaces(next.mesh, a).find(f => faceVertices(next.mesh, f).includes(b));
      if (!face) continue;
      const split = splitFace(next, face.id, a, b);
      if (!split) continue;
      const pieces = Object.values(split.mesh.faces).filter(f => f.id === face.id || !next.mesh.faces[f.id]);
      const originalArea = polygonArea(facePoints(next.mesh, face));
      if (
        pieces.some(f => {
          const polygon = facePoints(split.mesh, f);
          const area = polygonArea(polygon);
          return !isSimplePolygon(polygon) || Math.abs(area) < 1 || area * originalArea <= 0;
        })
      )
        continue;
      for (const element of split.elements) {
        if (!element.faceIds.includes(face.id)) continue;
        for (const piece of pieces) if (!element.faceIds.includes(piece.id)) element.faceIds.push(piece.id);
      }
      for (const piece of pieces) piece.site = polygonCentroid(facePoints(split.mesh, piece));
      next = split;
    }
  }
  return next;
}

/** Join a gate to the dry edges of its own cell that the shore cuts off
 * from it. The router bans edges whose road width reaches the water, so a gate
 * arm running along the bank can strand the gate (Odutum). The chord ends at
 * the nearest vertex of such a run. */
export function joinShoreStrandedGates(document: CityDocument, shoreEdges: ReadonlySet<Id>): CityDocument {
  let next = document;
  const fixed = new Set([...kindEdgeIds(document, "river"), ...kindEdgeIds(document, "wall")]);
  const fixedVertices = new Set([...fixed].flatMap(id => [document.mesh.edges[id].a, document.mesh.edges[id].b]));
  for (const gate of townGates(document)) {
    if (gate.locked) continue;
    for (const face of incidentFaces(next.mesh, gate.vertexId)) {
      if (face.properties.locked || face.properties.water !== "land") continue;
      const dry = face.boundary
        .map(ref => next.mesh.edges[ref.edgeId])
        .filter(edge => !fixed.has(edge.id) && !shoreEdges.has(edge.id));
      // Runs join at ordinary corners, never through the gate or a wall.
      const reached = new Set<Id>([gate.vertexId]);
      const queue = [gate.vertexId];
      for (const vertex of queue)
        for (const edge of dry) {
          if (edge.a !== vertex && edge.b !== vertex) continue;
          const other = edge.a === vertex ? edge.b : edge.a;
          if (reached.has(other)) continue;
          reached.add(other);
          if (!fixedVertices.has(other)) queue.push(other);
        }
      const origin = next.mesh.vertices[gate.vertexId].point;
      const distance = (id: Id) => {
        const point = next.mesh.vertices[id].point;
        return Math.hypot(point[0] - origin[0], point[1] - origin[1]);
      };
      const target = dry
        .flatMap(edge => [edge.a, edge.b])
        .filter(id => !reached.has(id) && !fixedVertices.has(id))
        .sort((a, b) => distance(a) - distance(b))[0];
      if (!target || edgeBetween(next.mesh, gate.vertexId, target)) continue;
      const split = splitFace(next, face.id, gate.vertexId, target);
      if (!split) continue;
      const pieces = Object.values(split.mesh.faces).filter(f => f.id === face.id || !next.mesh.faces[f.id]);
      for (const element of split.elements) {
        if (!element.faceIds.includes(face.id)) continue;
        for (const piece of pieces) if (!element.faceIds.includes(piece.id)) element.faceIds.push(piece.id);
      }
      for (const piece of pieces) piece.site = polygonCentroid(facePoints(split.mesh, piece));
      next = split;
      break;
    }
  }
  return next;
}

/** At the frame, a river has only one visible arm and cannot form a four-way
 * wall crossing. End the two curtain runs just before that mouth instead. */
export function openWallRiverMouths(document: CityDocument): CityDocument {
  let next = document;
  const ends = new Set(
    document.featureGroups.flatMap(group => (group.kind === "river" ? [group.vertices[0], group.vertices.at(-1)!] : []))
  );
  for (const vertex of ends) {
    if (townGates(next).some(g => g.vertexId === vertex && g.locked)) continue;
    const incident = Object.values(next.mesh.edges).filter(edge => edge.a === vertex || edge.b === vertex);
    if (!incident.some(edge => !edge.leftFace || !edge.rightFace)) continue;
    const walls = kindEdgeIds(next, "wall");
    for (const edge of incident.filter(edge => walls.has(edge.id))) {
      if (
        next.featureGroups.some(
          group => group.kind === "wall" && group.locked && group.segments.some(ref => ref.edgeId === edge.id)
        )
      )
        continue;
      const a = next.mesh.vertices[edge.a].point,
        b = next.mesh.vertices[edge.b].point;
      const fraction = Math.min(0.25, 8 / Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])));
      const inserted = insertEdgeVertex(next, edge.id, edge.a === vertex ? fraction : 1 - fraction);
      if (!inserted) continue;
      next = inserted.document;
      const removedEdge = edgeBetween(next.mesh, vertex, inserted.vertexId)!.id;
      next.featureGroups = next.featureGroups.flatMap(group => {
        if (group.kind !== "wall" || group.locked) return [group];
        const runs: (typeof group.segments)[] = [[]];
        for (const ref of group.segments) {
          if (ref.edgeId === removedEdge) {
            if (runs.at(-1)!.length) runs.push([]);
          } else runs.at(-1)!.push(ref);
        }
        return runs
          .filter(run => run.length)
          .map((segments, i) => ({ ...group, id: i ? `${group.id}:mouth-${vertex}-${i}` : group.id, segments }));
      });
    }
  }
  return next;
}

/** Replace perimeter detours through unoccupied exterior cells by real mesh chords. */
export function shortcutExteriorRoads(document: CityDocument, planning = false): CityDocument {
  // Splits go to one private copy in place when the document allows it (giant-city plan E2).
  const session = createFaceSplitSession(document);
  let next = document;
  let edited = false;
  const protectedVertices = new Set<Id>(
    Object.values(document.mesh.vertices)
      .filter(v => v.locked)
      .map(v => v.id)
  );
  const roadNeighbors = new Map<Id, Set<Id>>();
  for (const group of document.featureGroups) {
    if (group.kind === "river") for (const id of group.vertices) protectedVertices.add(id);
    if (group.kind !== "river" && (group.kind === "wall" || group.locked)) {
      for (const ref of group.segments ?? []) {
        const edge = document.mesh.edges[ref.edgeId];
        protectedVertices.add(edge.a);
        protectedVertices.add(edge.b);
      }
    }
    if (group.kind !== "road") continue;
    for (const ref of group.segments) {
      const edge = document.mesh.edges[ref.edgeId];
      for (const [a, b] of [
        [edge.a, edge.b],
        [edge.b, edge.a]
      ]) {
        if (!roadNeighbors.has(a)) roadNeighbors.set(a, new Set());
        roadNeighbors.get(a)!.add(b);
      }
    }
  }
  for (const [id, neighbors] of roadNeighbors) if (neighbors.size > 2) protectedVertices.add(id);
  const occupied = new Set(document.elements.flatMap(element => element.faceIds));
  const enclosed = new Set((document.defenseCircuits ?? []).flatMap(circuit => circuit.areaFaceIds));
  // Candidate pairs along a road are tested far more often than the mesh changes:
  // index the edge endpoints once per mesh instead of scanning every edge per pair.
  let indexedMesh: typeof next.mesh | undefined;
  let endpoints: ReturnType<typeof indexMeshEdges> | undefined;
  const joined = (a: Id, b: Id): boolean => {
    if (indexedMesh !== next.mesh) {
      indexedMesh = next.mesh;
      endpoints = indexMeshEdges(next.mesh);
    }
    return endpoints!.between(a, b) !== null;
  };
  // Same per-mesh index for the faces around a vertex (faces in mesh order, as incidentFaces lists them).
  let facesMesh: typeof next.mesh | undefined;
  let facesByVertex: Map<Id, (typeof next.mesh.faces)[Id][]> | undefined;
  const facesAt = (vertexId: Id) => {
    if (facesMesh !== next.mesh) {
      facesMesh = next.mesh;
      facesByVertex = new Map();
      for (const face of Object.values(next.mesh.faces))
        for (const id of new Set(faceVertices(next.mesh, face))) {
          const list = facesByVertex.get(id);
          if (list) list.push(face);
          else facesByVertex.set(id, [face]);
        }
    }
    return facesByVertex!.get(vertexId) ?? [];
  };
  for (const originalGroup of document.featureGroups) {
    if (originalGroup.kind !== "road" || originalGroup.locked || !originalGroup.id.startsWith("gc:road-")) continue;
    let changed = true;
    while (changed) {
      changed = false;
      const group = next.featureGroups.find(g => g.id === originalGroup.id)!;
      if (group.kind !== "road") break;
      const vertices = featureGroupVertices(next, group);
      for (let i = 0; i + 2 < vertices.length && !changed; i++) {
        for (let j = i + 2; j < vertices.length; j++) {
          if (protectedVertices.has(vertices[j - 1])) break;
          const a = vertices[i],
            b = vertices[j];
          if (
            [a, b].some(id => protectedVertices.has(id) && !townGates(next).some(g => g.vertexId === id)) ||
            joined(a, b)
          )
            continue;
          const face = facesAt(a).find(
            f =>
              !f.properties.locked &&
              (!f.properties.buildable || (planning && !document.fabric && f.properties.settlement === "outskirts")) &&
              f.properties.water === "land" &&
              !occupied.has(f.id) &&
              !enclosed.has(f.id) &&
              (planning ||
                f.properties.ward === null ||
                f.properties.ward === "empty" ||
                f.properties.ward === "farm") &&
              faceVertices(next.mesh, f).includes(b) &&
              group.segments.slice(i, j).every(ref => f.boundary.some(boundary => boundary.edgeId === ref.edgeId))
          );
          if (!face) continue;
          // The two halves are the cell's corner runs a→b and b→a; reject a bad
          // diagonal before the document-wide copy and checks of a split.
          const area = polygonArea(facePoints(next.mesh, face));
          const ring = faceVertices(next.mesh, face);
          const [ia, ib] = [ring.indexOf(a), ring.indexOf(b)];
          const run = (from: number, to: number) => {
            const points = [next.mesh.vertices[ring[from]].point];
            for (let k = from; k !== to; ) {
              k = (k + 1) % ring.length;
              points.push(next.mesh.vertices[ring[k]].point);
            }
            return points;
          };
          if ([run(ia, ib), run(ib, ia)].some(polygon => !isSimplePolygon(polygon) || polygonArea(polygon) * area <= 0))
            continue;
          let split: CityDocument;
          let pieces: (typeof next.mesh.faces)[Id][];
          if (session) {
            const newFaceId = session.split(face.id, a, b);
            if (!newFaceId) continue;
            split = session.document;
            pieces = [split.mesh.faces[face.id], split.mesh.faces[newFaceId]];
            // The copy changed in place: the per-mesh indexes above must be rebuilt.
            indexedMesh = facesMesh = undefined;
          } else {
            const copy = splitFace(next, face.id, a, b);
            if (!copy) continue;
            split = copy;
            pieces = Object.values(split.mesh.faces).filter(f => f.id === face.id || !next.mesh.faces[f.id]);
          }
          const edge = edgeBetween(split.mesh, a, b)!;
          const updated = split.featureGroups.find(g => g.id === group.id)!;
          if (updated.kind !== "road") continue;
          updated.segments.splice(i, j - i, { edgeId: edge.id, forward: edge.a === a });
          for (const piece of pieces) piece.site = polygonCentroid(facePoints(split.mesh, piece));
          next = split;
          edited = true;
          changed = true;
          break;
        }
      }
    }
  }
  return edited ? next : document;
}
