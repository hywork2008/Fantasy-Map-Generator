import type { CastlePlan, CityDocument, DefenseCircuit, EdgeRef } from "@/city-editor/types/document";
import type { Id, Point } from "@/city-editor/types/primitives";
import { layoutCastle, refreshCastleLayouts } from "./castleLayout";
import type { CastleSite } from "./castlePlacement.types";
import { outerWallRing } from "./concealStreets";
import {
  boundaryEdges,
  boundaryRings,
  castleWallIds,
  outerTownCircuit,
  polylineInsideRing,
  reservedCastleFaces,
  townCircuitForFace,
  townCircuits,
  validateFortifications
} from "./fortifications";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "./geom";
import {
  clone,
  faceNeighbors,
  facePoints,
  faceVertices,
  incidentEdges,
  insertEdgeVertex,
  mergeFaces,
  splitFace,
  validate
} from "./mesh";
import { removeOwnedTerrain } from "./terrainEditing";
import { documentWaterTest, lineHitsDocumentWater } from "./waterGeometry";

/** Explicit town area is independent of standalone castle walls. */
export function registerTownCircuit(
  document: CityDocument,
  regions: Point[][],
  walled: boolean,
  interiorFaceIds: Id[] = [],
  /** Omitted for the single (outer) town wall; inner walls take their ring number. */
  ring?: number
): void {
  if (!walled) return;
  if (document.version !== 6) document.version = 2;
  // Passage construction can move a known interior cell's centroid beyond its
  // original polygon. Preserve planned membership; use geometry for newly split cells.
  const interior = new Set(interiorFaceIds);
  const boxes = regions.map(r => {
    const xs = r.map(p => p[0]),
      ys = r.map(p => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
  });
  const inRegions = (c: Point) =>
    regions.some(
      (r, i) =>
        c[0] >= boxes[i][0] && c[0] <= boxes[i][2] && c[1] >= boxes[i][1] && c[1] <= boxes[i][3] && pointInPolygon(c, r)
    );
  const areaFaceIds = Object.values(document.mesh.faces)
    .filter(face => interior.has(face.id) || inRegions(polygonCentroid(facePoints(document.mesh, face))))
    .map(face => face.id);
  const circuit: DefenseCircuit = {
    id: ring === undefined ? "gc:defense-town" : `gc:defense-town-${ring}`,
    scope: "town",
    ...(ring === undefined ? {} : { ring }),
    areaFaceIds,
    wallGroupIds: [],
    naturalBarriers: [],
    locked: false
  };
  document.defenseCircuits ??= [];
  if (!document.defenseCircuits.some(c => c.id === circuit.id && c.locked)) {
    document.defenseCircuits = document.defenseCircuits.filter(c => c.id !== circuit.id);
    document.defenseCircuits.push(circuit);
    updateCircuitWalls(document, circuit);
  }
}

export function updateCircuitWalls(document: CityDocument, circuit: DefenseCircuit): void {
  const boundary = boundaryEdges(document.mesh, circuit.areaFaceIds);
  const ids = new Set(boundary.map(r => r.edgeId));
  circuit.wallGroupIds = document.featureGroups
    .filter(g => g.kind === "wall" && g.segments.some(r => ids.has(r.edgeId)))
    .map(g => g.id);
  const covered = new Set(
    document.featureGroups.flatMap(g =>
      g.kind === "wall" && circuit.wallGroupIds.includes(g.id) ? g.segments.map(r => r.edgeId) : []
    )
  );
  const missing = boundary.filter(r => !covered.has(r.edgeId));
  circuit.naturalBarriers = missing.map(ref => {
    const edge = document.mesh.edges[ref.edgeId];
    const wet = [edge.leftFace, edge.rightFace].some(id => id && document.mesh.faces[id].properties.water !== "land");
    return { kind: wet ? ("waterfront" as const) : ("opening" as const), segments: [ref] };
  });
}

function runsByMembership(refs: EdgeRef[], mask: Set<Id>): Array<{ shared: boolean; refs: EdgeRef[] }> {
  const runs: Array<{ shared: boolean; refs: EdgeRef[] }> = [];
  for (const ref of refs) {
    const shared = mask.has(ref.edgeId);
    if (runs.at(-1)?.shared === shared) runs.at(-1)!.refs.push(ref);
    else runs.push({ shared, refs: [ref] });
  }
  return runs;
}

/** Install a real curtain and split shared town arcs into canonical wall runs. */
export function installCastle(
  document: CityDocument,
  site: CastleSite,
  faceId: Id,
  seed: string,
  diagnostics?: string[]
): CityDocument | null {
  const next = clone(document);
  const face = next.mesh.faces[faceId];
  if (!face) return null;
  const castleId = "gc:castle-0",
    circuitId = "gc:defense-castle-0";
  const boundary = boundaryEdges(next.mesh, [faceId]);
  const ordered = boundaryRings(next.mesh, boundary)[0];
  if (!ordered) return null;
  const mask = new Set(boundary.map(r => r.edgeId));
  const groups: CityDocument["featureGroups"] = [];
  for (const group of next.featureGroups) {
    if (group.kind !== "wall" || !group.segments.some(r => mask.has(r.edgeId))) {
      groups.push(group);
      continue;
    }
    if (group.locked) return null;
    for (const [i, run] of runsByMembership(group.segments, mask).entries())
      groups.push({
        ...group,
        id: i ? `${group.id}:castle-run-${i}` : group.id,
        segments: run.refs,
        style: run.shared ? { ...group.style, widthMeters: 4.2 } : group.style
      });
  }
  next.featureGroups = groups;
  const covered = new Set(groups.flatMap(g => (g.kind === "wall" ? g.segments.map(r => r.edgeId) : [])));
  for (const [i, run] of runsByMembership(ordered, covered).entries())
    if (!run.shared) {
      next.featureGroups.push({
        id: `${castleId}:curtain-${i}`,
        kind: "wall",
        name: "Castle curtain",
        segments: run.refs,
        style: { widthMeters: 4.2, color: "#55443d" },
        wallMaterial: "stone",
        locked: false
      });
    }
  for (const circuit of next.defenseCircuits ?? []) updateCircuitWalls(next, circuit);
  // The wall the castle sits on or inside: the innermost enclosing ring.
  const town = townCircuitForFace(next, faceId);
  const townFaceIds = new Set(townCircuits(next).flatMap(c => c.areaFaceIds));
  // An access arm ending at the curtain is not access to the city. In
  // particular, a narrow cell between a castle and the town wall must not
  // make the castle gate face that wall instead of an inhabited street.
  const townCurtainVertices = new Set(
    (town ? boundaryEdges(next.mesh, town.areaFaceIds) : []).flatMap(ref => {
      const edge = next.mesh.edges[ref.edgeId];
      return [edge.a, edge.b];
    })
  );
  const townCenters = town?.areaFaceIds.map(id => polygonCentroid(facePoints(next.mesh, next.mesh.faces[id]))) ?? [];
  // Concatenating unrelated face rings is not a polygon and gives a spurious
  // centroid, sometimes beyond the curtain. Prefer the actual civic centre.
  const center: Point =
    next.elements.find(e => e.kind === "plaza")?.point ??
    (townCenters.length
      ? [
          townCenters.reduce((sum, p) => sum + p[0], 0) / townCenters.length,
          townCenters.reduce((sum, p) => sum + p[1], 0) / townCenters.length
        ]
      : [0, 0]);
  const candidates = boundary
    .filter(ref => {
      const e = next.mesh.edges[ref.edgeId],
        other = e.leftFace === faceId ? e.rightFace : e.leftFace;
      return (
        other &&
        next.mesh.faces[other].properties.water === "land" &&
        (!town || site.relationship !== "integrated" || town.areaFaceIds.includes(other))
      );
    })
    .sort((a, b) => {
      const rate = (r: EdgeRef) => {
        const e = next.mesh.edges[r.edgeId],
          p = next.mesh.vertices[e.a].point,
          q = next.mesh.vertices[e.b].point;
        return Math.hypot((p[0] + q[0]) / 2 - center[0], (p[1] + q[1]) / 2 - center[1]);
      };
      return rate(a) - rate(b) || a.edgeId.localeCompare(b.edgeId);
    });
  for (const { ref, fraction } of candidates.flatMap(ref => [0.5, 0.25, 0.75].map(fraction => ({ ref, fraction })))) {
    const edge = next.mesh.edges[ref.edgeId];
    const p = next.mesh.vertices[edge.a].point,
      q = next.mesh.vertices[edge.b].point;
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 14) {
      diagnostics?.push(`${edge.id}: gate edge shorter than 14m`);
      continue;
    }
    const inserted = insertEdgeVertex(next, edge.id, fraction);
    if (!inserted) continue;
    let working = inserted.document;
    const vertexId = inserted.vertexId;
    const outside = edge.leftFace === faceId ? edge.rightFace : edge.leftFace;
    if (!outside) continue;
    // A castle outside the town wall can turn its gate into a pocket closed by
    // its own curtain and the town wall; no road reaches it (Sinzlingen).
    if (!townFaceIds.has(outside) && !exteriorReachesWorld(working, outside, faceId)) {
      diagnostics?.push(`${edge.id}: gate opens into an enclosed pocket`);
      continue;
    }
    // A third mesh arm connects the gate to the city. Its inner arm is local access.
    const exterior = working.mesh.faces[outside];
    const facesTown = (id: Id): boolean => {
      const target = working.mesh.vertices[id].point;
      const at = working.mesh.vertices[vertexId].point;
      const dx = target[0] - at[0],
        dy = target[1] - at[1];
      if (dx * (center[0] - at[0]) + dy * (center[1] - at[1]) <= 0) return false;
      if (lineHitsDocumentWater(working, [at, target], 4, true)) return false;
      const tangent = Math.abs(dx * (q[0] - p[0]) + dy * (q[1] - p[1]));
      return tangent <= Math.hypot(dx, dy) * Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.6;
    };
    const targets = faceVertices(working.mesh, exterior)
      .filter(id => id !== vertexId)
      .filter(id => !townCurtainVertices.has(id))
      .filter(facesTown)
      .sort((a, b) => {
        const p = working.mesh.vertices[a].point,
          q = working.mesh.vertices[b].point;
        return Math.hypot(p[0] - center[0], p[1] - center[1]) - Math.hypot(q[0] - center[0], q[1] - center[1]);
      });
    let split: CityDocument | null = null;
    for (const target of targets) {
      split = splitFace(working, outside, vertexId, target);
      if (split) break;
    }
    // Existing block corners can all point along the castle curtain or at
    // the town wall. Add a junction on a dry, non-wall block edge instead.
    if (!split) {
      const wallEdges = new Set(
        working.featureGroups.flatMap(g => (g.kind === "wall" ? g.segments.map(r => r.edgeId) : []))
      );
      for (const ref of boundaryEdges(working.mesh, [outside])) {
        if (wallEdges.has(ref.edgeId)) continue;
        const junction = insertEdgeVertex(working, ref.edgeId, 0.5);
        if (!junction) continue;
        const previous = working;
        working = junction.document;
        if (
          facesTown(junction.vertexId) &&
          !lineHitsDocumentWater(
            working,
            [working.mesh.vertices[vertexId].point, working.mesh.vertices[junction.vertexId].point],
            4,
            true
          )
        )
          split = splitFace(working, outside, vertexId, junction.vertexId);
        working = previous;
        if (split) break;
      }
    }
    if (!split) {
      // A single enclosed plaza has no interior corner or non-wall edge.
      // Subdivide it and provide an interior junction, not a curtain endpoint.
      if (working.elements.some(e => e.kind === "plaza" && e.faceIds.includes(outside))) {
        for (const target of faceVertices(working.mesh, exterior).filter(id => id !== vertexId && facesTown(id))) {
          const divided = splitFace(working, outside, vertexId, target);
          if (!divided) continue;
          const arm = incidentEdges(divided.mesh, vertexId).find(e => e.a === target || e.b === target);
          if (!arm) continue;
          const junction = insertEdgeVertex(divided, arm.id, 0.5);
          if (junction) {
            split = junction.document;
            break;
          }
        }
      }
    }
    if (!split) {
      diagnostics?.push(`${edge.id}: no exterior access arm`);
      continue;
    }
    working = split;
    const arms = incidentEdges(working.mesh, vertexId)
      .filter(e => e.leftFace === faceId || e.rightFace === faceId)
      .map(e => e.id);
    if (arms.length !== 2) {
      diagnostics?.push(`${edge.id}: ${arms.length} curtain arms`);
      continue;
    }
    working.gates.push({
      id: `${castleId}:gate`,
      vertexId,
      role: "castle-main",
      ownerCastleId: castleId,
      wallEdgeIds: arms as [Id, Id],
      passageWidthMeters: 5,
      locked: false
    });
    const circuit: DefenseCircuit = {
      id: circuitId,
      scope: "castle",
      ownerCastleId: castleId,
      areaFaceIds: [faceId],
      wallGroupIds: [],
      naturalBarriers: [],
      locked: false
    };
    working.defenseCircuits ??= [];
    working.defenseCircuits.push(circuit);
    updateCircuitWalls(working, circuit);
    if (circuit.naturalBarriers.length) {
      diagnostics?.push(`${edge.id}: ${circuit.naturalBarriers.length} natural barriers`);
      continue;
    }
    const castle: CastlePlan = {
      id: castleId,
      version: 1,
      seed: site.seed ?? seed,
      position: site.position,
      relationship: site.relationship,
      form: site.form,
      circuitId,
      courtyards: [],
      parts: [],
      accesses: [],
      provenance: "generated",
      locked: false,
      ...(site.style ? { castleStyle: site.style } : {})
    };
    working.castles ??= [];
    working.castles.push(castle);
    if (working.version !== 6) working.version = 2;
    const layout = layoutCastle(working, castle, 8);
    if (!layout) {
      diagnostics?.push(`${edge.id}: no valid gate/court/building layout`);
      continue;
    }
    working.castles[working.castles.length - 1] = layout;
    working.elements = working.elements.filter(e => e.kind !== "citadel" || !e.faceIds.includes(faceId));
    for (const id of circuit.areaFaceIds) {
      working.mesh.faces[id].properties.ward = "castle";
      working.mesh.faces[id].properties.buildable = false;
    }
    const issues = validateFortifications(working);
    if (issues.length) {
      diagnostics?.push(`${edge.id}: ${issues.join("; ")}`);
      continue;
    }
    return working;
  }
  return null;
}

/** Shortest exterior mesh branch, stopping on the existing public street graph.
 * The clearance pass keeps the spur off the curtain. A site pinched against
 * that curtain retries without the clearance so the gate can still leave. */
function connectCastleGate(document: CityDocument, vertexId: Id, castleId: Id): EdgeRef[] | null {
  const { mesh } = document,
    castleFaces = reservedCastleFaces(document);
  const barriers = new Set(
    document.featureGroups.flatMap(g =>
      g.kind === "wall"
        ? g.segments.map(r => r.edgeId)
        : g.kind === "river"
          ? g.vertices.slice(1).flatMap((v, i) =>
              Object.values(mesh.edges)
                .filter(e => (e.a === v && e.b === g.vertices[i]) || (e.b === v && e.a === g.vertices[i]))
                .map(e => e.id)
            )
          : []
    )
  );
  const targets = new Set(
    document.featureGroups.flatMap(g =>
      g.kind === "road" && !g.id.startsWith(`${castleId}:`)
        ? g.segments.flatMap(r => [mesh.edges[r.edgeId].a, mesh.edges[r.edgeId].b])
        : []
    )
  );
  if (!targets.size) {
    const plaza = document.elements.find(e => e.kind === "plaza");
    for (const id of plaza?.faceIds ?? []) for (const v of faceVertices(mesh, mesh.faces[id])) targets.add(v);
  }
  // An imported settlement may have zero world roads and no market square.
  // Its castle still needs a local approach to an inhabited city block.
  if (!targets.size) {
    const curtainVertices = new Set([...barriers].flatMap(id => [mesh.edges[id].a, mesh.edges[id].b]));
    for (const face of Object.values(mesh.faces)) {
      if (
        castleFaces.has(face.id) ||
        !face.properties.buildable ||
        face.properties.water !== "land" ||
        face.properties.settlement !== "core"
      )
        continue;
      for (const id of faceVertices(mesh, face)) if (!curtainVertices.has(id) && id !== vertexId) targets.add(id);
    }
  }
  if (!targets.size) return null;
  // The document does not change during the search: one prepared water test serves every edge.
  const water = documentWaterTest(document);
  const clearOfCastle = castleRoadEdgeTest(document, 4);
  const search = (clearance: boolean): EdgeRef[] | null => {
    const adjacent = new Map<Id, Array<{ to: Id; edge: Id; cost: number }>>();
    for (const edge of Object.values(mesh.edges)) {
      if (
        barriers.has(edge.id) ||
        (clearance && !clearOfCastle(edge.id)) ||
        [edge.leftFace, edge.rightFace].some(
          id => id && (castleFaces.has(id) || mesh.faces[id].properties.water !== "land")
        ) ||
        lineHitsDocumentWater(document, [mesh.vertices[edge.a].point, mesh.vertices[edge.b].point], 4, true, water)
      )
        continue;
      const p = mesh.vertices[edge.a].point,
        q = mesh.vertices[edge.b].point,
        cost = Math.hypot(p[0] - q[0], p[1] - q[1]);
      for (const [a, b] of [
        [edge.a, edge.b],
        [edge.b, edge.a]
      ]) {
        const entries = adjacent.get(a) ?? [];
        entries.push({ to: b, edge: edge.id, cost });
        adjacent.set(a, entries);
      }
    }
    const distance = new Map<Id, number>([[vertexId, 0]]),
      previous = new Map<Id, { from: Id; edge: Id }>(),
      pending = new Set([vertexId]);
    let goal: Id | null = null;
    while (pending.size) {
      const at = [...pending].sort((a, b) => distance.get(a)! - distance.get(b)! || a.localeCompare(b))[0];
      pending.delete(at);
      if (targets.has(at)) {
        goal = at;
        break;
      }
      for (const item of adjacent.get(at) ?? []) {
        const cost = distance.get(at)! + item.cost;
        if (cost >= (distance.get(item.to) ?? Infinity)) continue;
        distance.set(item.to, cost);
        previous.set(item.to, { from: at, edge: item.edge });
        pending.add(item.to);
      }
    }
    if (!goal) return null;
    const refs: EdgeRef[] = [];
    for (let at = goal; at !== vertexId; ) {
      const step = previous.get(at)!;
      refs.push({ edgeId: step.edge, forward: mesh.edges[step.edge].a === step.from });
      at = step.from;
    }
    return refs.reverse();
  };
  return search(true) ?? search(false);
}

export function finalizeCastles(document: CityDocument, connect: boolean): boolean {
  if (connect)
    for (const castle of document.castles ?? []) {
      const gate = document.gates.find(g => g.ownerCastleId === castle.id);
      if (!gate) return false;
      const segments = connectCastleGate(document, gate.vertexId, castle.id);
      if (!segments) return false;
      if (segments.length)
        document.featureGroups.push({
          id: `${castle.id}:approach`,
          kind: "road",
          name: "Castle approach",
          segments,
          style: { widthMeters: 4, color: "#bba78b" },
          locked: false
        });
    }
  return refreshCastleLayouts(document) && !validate(document).length;
}

export function regenerateCastleInterior(document: CityDocument, id: Id, changeForm = true): CityDocument | null {
  const next = clone(document),
    index = next.castles?.findIndex(c => c.id === id) ?? -1;
  if (index < 0 || next.castles![index].locked) return null;
  const castle = next.castles![index];
  const result = layoutCastle(
    next,
    {
      ...castle,
      form: changeForm ? (castle.form === "keep-bailey" ? "courtyard" : "keep-bailey") : castle.form
    },
    8
  );
  if (!result) return null;
  next.castles![index] = result;
  return validateFortifications(next).length ? null : next;
}

export function deleteCastle(document: CityDocument, id: Id): CityDocument | null {
  const next = clone(document),
    castle = next.castles?.find(c => c.id === id);
  if (!castle || castle.locked) return null;
  if (castle.siteFaceIds) {
    if (next.fortSite?.castleId === castle.id) {
      const ids = new Set(castle.parts.map(part => part.id));
      next.fortSite.buildings = [];
      next.fortSite.routes = next.fortSite.routes.filter(route => !ids.has(route.from) && !ids.has(route.to));
    }
    next.castles = next.castles!.filter(c => c.id !== id);
    removeOwnedTerrain(next, id);
    for (const faceId of castle.siteFaceIds) {
      const face = next.mesh.faces[faceId];
      if (face && !face.properties.locked) face.properties.ward = "park";
    }
    return validateFortifications(next).length ? null : next;
  }
  const circuit = next.defenseCircuits?.find(c => c.id === castle.circuitId);
  if (!circuit || circuit.locked || circuit.wallGroupIds.some(id => next.featureGroups.find(g => g.id === id)?.locked))
    return null;
  const townWalls = new Set(townCircuits(next).flatMap(c => c.wallGroupIds));
  next.featureGroups = next.featureGroups.filter(g => !g.id.startsWith(`${id}:`) || townWalls.has(g.id));
  const ownedWalls = new Set(circuit.wallGroupIds.filter(id => !townWalls.has(id)));
  next.featureGroups = next.featureGroups.filter(g => !ownedWalls.has(g.id));
  next.gates = next.gates.filter(g => g.ownerCastleId !== id);
  next.castles = next.castles!.filter(c => c.id !== id);
  removeOwnedTerrain(next, id);
  next.defenseCircuits = next.defenseCircuits!.filter(c => c.id !== castle.circuitId);
  for (const faceId of circuit.areaFaceIds) {
    const face = next.mesh.faces[faceId];
    face.properties.ward = "park";
    face.properties.buildable = false;
  }
  return validateFortifications(next).length ? null : next;
}

/** A cell facility is a building site; its walls are edited as separate edge features. */
export function createCastleBuildingOnFace(document: CityDocument, faceId: Id): CityDocument | null {
  const face = document.mesh.faces[faceId];
  if (!face || face.properties.locked || face.properties.water !== "land" || reservedCastleFaces(document).has(faceId))
    return null;
  const ring = facePoints(document.mesh, face),
    center = polygonCentroid(ring);
  let footprint: Point[] | undefined;
  for (let width = 20; width >= 6; width -= 1) {
    const [x, y] = center,
      half = width / 2;
    const candidate: Point[] = [
      [x - half, y - half],
      [x + half, y - half],
      [x + half, y + half],
      [x - half, y + half]
    ];
    if (polylineInsideRing([...candidate, candidate[0]], ring)) {
      footprint = candidate;
      break;
    }
  }
  if (!footprint) return null;
  let index = 1;
  while (document.castles?.some(castle => castle.id === `castle-building-${index}`)) index++;
  const id = `castle-building-${index}`,
    entrance: Point = [center[0], footprint[0][1]];
  const at = nearestOnPolyline(entrance, [...ring, ring[0]]).point;
  const next = clone(document);
  next.mesh.faces[faceId].properties.ward = "castle";
  next.mesh.faces[faceId].properties.buildable = false;
  next.castles ??= [];
  next.castles.push({
    id,
    version: 1,
    seed: document.generationSeed ?? id,
    position: "central",
    relationship: "detached",
    form: "keep-bailey",
    ...(document.castleStyle === "auto" ? {} : { castleStyle: document.castleStyle ?? "norman-keep" }),
    siteFaceIds: [faceId],
    courtyards: [],
    parts: [{ id: `${id}:keep`, role: "keep", footprint, entrances: [entrance], locked: false }],
    accesses: [{ gateId: `${id}:entrance`, points: [at, entrance], widthMeters: 3 }],
    provenance: "manual",
    locked: false
  });
  next.version = Math.max(2, next.version) as CityDocument["version"];
  delete next.fabric;
  return validate(next).length ? null : next;
}

/** Explicit replacement for a selected legacy castle or a manually chosen site. */
export function createCastleOnFace(document: CityDocument, faceId: Id): CityDocument | null {
  if (
    document.castles?.length ||
    !document.mesh.faces[faceId] ||
    document.mesh.faces[faceId].properties.water !== "land"
  )
    return null;
  let next = clone(document);
  const members = new Set<Id>([faceId]);
  if (next.mesh.faces[faceId].properties.ward === "castle") {
    const pending = [faceId];
    for (let i = 0; i < pending.length; i++)
      for (const id of faceNeighbors(next.mesh, pending[i])) {
        if (!members.has(id) && next.mesh.faces[id].properties.ward === "castle") {
          members.add(id);
          pending.push(id);
        }
      }
  }
  const mask = new Set([...members].flatMap(id => next.mesh.faces[id].boundary.map(ref => ref.edgeId)));
  next.featureGroups = next.featureGroups.flatMap(group => {
    if (group.kind !== "road") return [group];
    if (group.locked && group.segments.some(r => mask.has(r.edgeId))) return [group];
    const runs: EdgeRef[][] = [];
    let current: EdgeRef[] = [];
    for (const ref of group.segments) {
      if (mask.has(ref.edgeId)) {
        if (current.length) runs.push(current);
        current = [];
      } else current.push(ref);
    }
    if (current.length) runs.push(current);
    return runs.map((segments, i) => ({ ...group, id: i ? `${group.id}:conversion-run-${i}` : group.id, segments }));
  });
  for (const id of members)
    if (id !== faceId) {
      const merged = mergeFaces(next, faceId, id);
      if (!merged) return null;
      next = merged;
    }
  if (!outerTownCircuit(next)) {
    const ring = outerWallRing(next);
    if (ring) registerTownCircuit(next, [ring], true);
  }
  const town = townCircuitForFace(next, faceId);
  const townBoundary = new Set(town ? boundaryEdges(next.mesh, town.areaFaceIds).map(r => r.edgeId) : []);
  const integrated = boundaryEdges(next.mesh, [faceId]).some(r => townBoundary.has(r.edgeId));
  const site: CastleSite = {
    seed: document.generationSeed ?? faceId,
    mesh: next.mesh,
    faceId,
    position: integrated ? "edge" : "central",
    relationship: integrated ? "integrated" : "detached",
    form: "keep-bailey"
  };
  const result = installCastle(next, site, faceId, site.seed);
  if (!result || !finalizeCastles(result, true)) return null;
  result.castles![0].provenance = "manual";
  delete result.fabric;
  return result;
}

export function setCastleLocked(document: CityDocument, id: Id, locked: boolean): CityDocument | null {
  const next = clone(document),
    castle = next.castles?.find(c => c.id === id);
  if (!castle) return null;
  castle.locked = locked;
  if (castle.siteFaceIds) return next;
  const circuit = next.defenseCircuits?.find(c => c.id === castle.circuitId);
  if (!circuit) return null;
  circuit.locked = locked;
  for (const group of next.featureGroups) if (circuit.wallGroupIds.includes(group.id)) group.locked = locked;
  for (const gate of next.gates) if (gate.ownerCastleId === id) gate.locked = locked;
  return next;
}

export function setCastlePartLocked(
  document: CityDocument,
  castleId: Id,
  partId: Id,
  locked: boolean
): CityDocument | null {
  const next = clone(document),
    castle = next.castles?.find(c => c.id === castleId),
    part = castle?.parts.find(p => p.id === partId);
  if (!castle || castle.locked || !part) return null;
  part.locked = locked;
  return next;
}

/** Keep road ribbons clear of castle curtains, tapering clearance at an actual gate. */
export function castleRoadEdgeAllowed(document: CityDocument, edgeId: Id, width: number): boolean {
  return castleRoadEdgeTest(document, width)(edgeId);
}

/**
 * `castleRoadEdgeAllowed` prepared once for an unchanging document, for
 * callers that test every edge. A wall segment whose bounding box lies
 * farther than the clearance from the edge's cannot reject it.
 */
export function castleRoadEdgeTest(document: CityDocument, width: number): (edgeId: Id) => boolean {
  const owned = castleWallIds(document);
  const walls: Array<{ id: Id; a: Id; b: Id; c: Point; d: Point; clearance: number; box: Box }> = [];
  for (const group of document.featureGroups) {
    if (group.kind !== "wall" || !owned.has(group.id)) continue;
    const clearance = (width + group.style.widthMeters) / 2 + 0.5;
    for (const ref of group.segments) {
      const wall = document.mesh.edges[ref.edgeId];
      const c = document.mesh.vertices[wall.a].point,
        d = document.mesh.vertices[wall.b].point;
      walls.push({ id: wall.id, a: wall.a, b: wall.b, c, d, clearance, box: segmentBox(c, d) });
    }
  }
  return edgeId => {
    if (!walls.length) return true;
    const edge = document.mesh.edges[edgeId];
    const a = document.mesh.vertices[edge.a].point,
      b = document.mesh.vertices[edge.b].point;
    const box = segmentBox(a, b);
    for (const { id, a: wa, b: wb, c, d, clearance, box: wallBox } of walls) {
      if (id === edgeId) return false;
      const gapX = Math.max(0, wallBox[0] - box[2], box[0] - wallBox[2]);
      const gapY = Math.max(0, wallBox[1] - box[3], box[1] - wallBox[3]);
      if (Math.hypot(gapX, gapY) >= clearance) continue;
      const gate = document.gates.find(
        g => g.ownerCastleId && [edge.a, edge.b].includes(g.vertexId) && [wa, wb].includes(g.vertexId)
      );
      const gatePoint = gate && document.mesh.vertices[gate.vertexId].point;
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const q = nearestOnPolyline(p, [c, d]).point;
        const minimum = gatePoint
          ? Math.min(clearance, Math.hypot(p[0] - gatePoint[0], p[1] - gatePoint[1]) * 0.75)
          : clearance;
        if (Math.hypot(p[0] - q[0], p[1] - q[1]) + 0.01 < minimum) return false;
      }
      if (!gatePoint)
        for (const p of [c, d]) {
          const q = nearestOnPolyline(p, [a, b]).point;
          if (Math.hypot(p[0] - q[0], p[1] - q[1]) < clearance) return false;
        }
    }
    return true;
  };
}

type Box = [number, number, number, number];

function segmentBox(a: Point, b: Point): Box {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

/** Can a road leave the gate's exterior face along mesh edges, without crossing a wall or
 * water, to the mesh edge or a town gate? Same passability as `connectCastleGate`. */
function exteriorReachesWorld(document: CityDocument, start: Id, castleFaceId: Id): boolean {
  const { mesh } = document;
  const walls = new Set(document.featureGroups.flatMap(g => (g.kind === "wall" ? g.segments.map(r => r.edgeId) : [])));
  const wallVertices = new Set([...walls].flatMap(id => [mesh.edges[id].a, mesh.edges[id].b]));
  const townGateVertices = new Set(document.gates.filter(g => !g.ownerCastleId).map(g => g.vertexId));
  const adjacent = new Map<Id, Id[]>();
  for (const edge of Object.values(mesh.edges)) {
    if (walls.has(edge.id)) continue;
    const faces = [edge.leftFace, edge.rightFace];
    if (faces.some(id => id === castleFaceId || (id && mesh.faces[id].properties.water !== "land"))) continue;
    if (faces.some(id => !id)) {
      // An open mesh-boundary edge leads off the map.
      adjacent.set(edge.a, [...(adjacent.get(edge.a) ?? []), "@world"]);
      adjacent.set(edge.b, [...(adjacent.get(edge.b) ?? []), "@world"]);
      continue;
    }
    adjacent.set(edge.a, [...(adjacent.get(edge.a) ?? []), edge.b]);
    adjacent.set(edge.b, [...(adjacent.get(edge.b) ?? []), edge.a]);
  }
  const queue = faceVertices(mesh, mesh.faces[start]).filter(id => !wallVertices.has(id));
  const seen = new Set<Id>(queue);
  for (let q = 0; q < queue.length; q++) {
    const at = queue[q];
    if (townGateVertices.has(at)) return true;
    for (const next of adjacent.get(at) ?? []) {
      if (next === "@world" || townGateVertices.has(next)) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return false;
}
