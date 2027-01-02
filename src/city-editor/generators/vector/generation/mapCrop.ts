import { FERRY_LANDING_RESERVE_METERS } from "@/city-editor/generators/ferryLanding";
import { fabricCellHash, fabricDistrictHash } from "@/city-editor/generators/vector/fabric/hash";
import { unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { widthAt } from "@/city-editor/generators/vector/geometry/network";
import { indexedContains, regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { sampledClosedRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorShipFootprint } from "@/city-editor/generators/vector/harbor";
import { gallowsGround, leperHospitalYard, windmillGround } from "@/city-editor/generators/vector/landmark";
import { townCircuits, townWallPaths } from "@/city-editor/generators/vector/townWalls";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath, VectorSegment } from "@/city-editor/types/vector/document";
import type { VectorPolygon, VectorSite } from "@/city-editor/types/vector/generation";
import type { VectorHarborPlan } from "@/city-editor/types/vector/harbor";
import { unpinched } from "./forest";
import { generationFingerprint } from "./generationFingerprint";
import { allocateVectorResidents, vectorFabricDwellings, vectorPlacementDwellings } from "./urbanCapacity";
import { vectorUrbanFingerprint } from "./urbanState";

/**
 * The town's bounds as the urban pass reads them: its outer walls (a coastal town's wall closed along the shore), and
 * whether a point lies in the town (inside them, or in an open town's own land; anywhere in a town with neither).
 */
export function vectorTownBounds(doc: VectorCityDocument, site: VectorSite) {
  // A coastal town's wall runs from shore to shore and makes no circuit: closed across its ends (along the shore) it
  // bounds the town all the same, its core and the roadside beyond its gates (ce-outskirts-workshop-sizes.md §8.18,
  // §8.19), not the round 0.65 of the site an open town takes.
  const circuits = townCircuits(doc)
      .filter(c => !c.parentCircuitId)
      .map(c => ({ outer: sampledClosedRing(doc, c.pathId), holes: [] as Point[][] })),
    shoreWall = circuits.length ? undefined : townWallPaths(doc).find(p => !pathIsClosed(p) && !p.id.includes("inner")),
    walls: VectorPolygon[] = shoreWall ? [{ outer: samplePath(shoreWall).map(q => q.point), holes: [] }] : circuits;
  // Thousands of district and street-block centres are tested against the wall ring; an edge index keeps it short.
  // An open town with roadside strips beyond it is bounded by its own land, as a walled one by its wall (P9e).
  const inWalls = walls.length ? indexedContains(walls) : site.edge ? indexedContains(site.edge) : undefined;
  return { walls, inside: (p: Point) => !inWalls || inWalls(p) };
}

/**
 * The side of a square about the map's centre that shows the town's wall `wallScale` times over (the Burg Editor's
 * city preview, docs/plan/ce-meshless-widened-frame.md §12): the wall's widest reach from the centre, doubled, as its
 * diameter. An open town is measured by its own land, a town with neither by its site. Never wider than the map.
 */
export function vectorWallViewMeters(doc: VectorCityDocument, wallScale: number): number {
  const site = doc.site;
  if (!site) return doc.frame.extentMeters;
  const { walls } = vectorTownBounds(doc, site),
    rings = walls.length ? walls : (site.edge ?? site.domain),
    reach = Math.max(0, ...rings.flatMap(r => r.outer.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))));
  return reach > 0 ? Math.min(doc.frame.extentMeters, 2 * reach * wallScale) : doc.frame.extentMeters;
}

type Kept = Map<string, [number, number]>;

/** The shortest part of a segment a cut path keeps at its end. */
const MIN_END_PIECE_METERS = 1;

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Liang–Barsky: the part of segment a→b inside the square of half side `h` about the origin, as parameters. */
function clipLine(a: Point, b: Point, h: number): [number, number] | undefined {
  let t0 = 0,
    t1 = 1;
  const d = [b[0] - a[0], b[1] - a[1]];
  for (const [p, q] of [
    [-d[0], a[0] + h],
    [d[0], h - a[0]],
    [-d[1], a[1] + h],
    [d[1], h - a[1]]
  ]) {
    if (p === 0) {
      if (q < 0) return undefined;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return undefined;
  }
  return [t0, t1];
}

function segmentAt(s: VectorSegment, t: number): Point {
  if (s.kind !== "cubic") return lerp(s.from, s.to, t);
  const u = 1 - t,
    [a, b, c, d] = [s.from, s.control1, s.control2, s.to];
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]
  ];
}

/** The part of a segment between t0 and t1, its parameter affine in the original's (de Casteljau for a cubic). */
function subSegment(s: VectorSegment, t0: number, t1: number): VectorSegment {
  if (s.kind !== "cubic") return { ...s, from: lerp(s.from, s.to, t0), to: lerp(s.from, s.to, t1) };
  const split = (p: Point[], t: number): [Point[], Point[]] => {
    const ab = lerp(p[0], p[1], t),
      bc = lerp(p[1], p[2], t),
      cd = lerp(p[2], p[3], t),
      abc = lerp(ab, bc, t),
      bcd = lerp(bc, cd, t),
      m = lerp(abc, bcd, t);
    return [
      [p[0], ab, abc, m],
      [m, bcd, cd, p[3]]
    ];
  };
  let q: Point[] = [s.from, s.control1, s.control2, s.to];
  q = split(q, t0)[1];
  q = split(q, t0 >= 1 ? 0 : (t1 - t0) / (1 - t0))[0];
  return { ...s, from: q[0], control1: q[1], control2: q[2], to: q[3] };
}

/** The parameter intervals of a segment inside the square of half side `h`. */
function insideIntervals(s: VectorSegment, h: number): [number, number][] {
  if (s.kind !== "cubic") {
    const t = clipLine(s.from, s.to, h);
    return t && t[1] - t[0] > 1e-9 ? [t] : [];
  }
  const inside = (t: number) => {
      const p = segmentAt(s, t);
      return Math.abs(p[0]) <= h && Math.abs(p[1]) <= h;
    },
    steps = 4000,
    edge = (a: number, b: number) => {
      // The crossing between a (whose side is kept) and b, to 1e-12.
      const side = inside(a);
      for (let i = 0; i < 60; i++) {
        const m = (a + b) / 2;
        if (inside(m) === side) a = m;
        else b = m;
      }
      return side ? a : b;
    },
    out: [number, number][] = [];
  let start: number | undefined = inside(0) ? 0 : undefined;
  for (let i = 1; i <= steps; i++) {
    const a = (i - 1) / steps,
      b = i / steps;
    if (inside(a) !== inside(b)) {
      const t = edge(a, b);
      if (start === undefined) start = t;
      else {
        out.push([start, t]);
        start = undefined;
      }
    }
  }
  if (start !== undefined) out.push([start, 1]);
  return out.filter(([a, b]) => b - a > 1e-9);
}

/**
 * A path cut to the square: a closed path or preset whole if any of it lies inside, an open road its longest piece
 * inside, its segments keeping their ids (`kept` records the part of each), a river whole. Undefined: none of it
 * inside. Whole: the path itself, with `kept` left empty. A road that leaves the map and comes back keeps the piece
 * holding the most anchors in `pinned` (a kept feature's way in, a gate's road), the longest of those.
 */
function cropPath(
  path: VectorPath,
  h: number,
  kept: Kept,
  pinned: readonly CurveAnchor[] = []
): VectorPath | undefined {
  // A river runs on whole: its bed falls along its whole course (`vectorTerrain`), which a cut would raise.
  if (path.role === "river") return path;
  const inside = (p: Point) => Math.abs(p[0]) <= h && Math.abs(p[1]) <= h;
  if (path.source.kind !== "curve" || path.source.closed)
    return samplePath(path).some(q => inside(q.point)) ? path : undefined;
  const source = path.source,
    parts = source.segments.map(s => insideIntervals(s, h));
  if (parts.every(p => p.length === 1 && p[0][0] === 0 && p[0][1] === 1)) return path;
  type Piece = VectorSegment & { kept: [number, number] };
  const pieces: Piece[][] = [];
  let current: Piece[] = [];
  for (const [i, s] of source.segments.entries()) {
    if (!parts[i].length) {
      if (current.length) pieces.push(current);
      current = [];
      continue;
    }
    for (const t of parts[i]) {
      if (t[0] > 1e-9 && current.length) {
        pieces.push(current);
        current = [];
      }
      current.push({ ...subSegment(s, t[0], t[1]), kept: t });
      if (t[1] < 1 - 1e-9) {
        pieces.push(current);
        current = [];
      }
    }
  }
  if (current.length) pieces.push(current);
  const length = (segments: Piece[]) =>
    segments.reduce((n, s) => {
      let l = 0;
      for (let k = 1; k <= 16; k++) {
        const a = segmentAt(s, (k - 1) / 16),
          b = segmentAt(s, k / 16);
        l += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      return n + l;
    }, 0);
  const holds = (piece: Piece[]) =>
      pinned.filter(a => piece.some(s => s.id === a.segmentId && a.t >= s.kept[0] - 1e-9 && a.t <= s.kept[1] + 1e-9))
        .length,
    best = pieces.sort((x, y) => holds(y) - holds(x) || length(y) - length(x))[0];
  if (!best || length(best) < 1) return undefined;
  // A sliver of a segment left at either end would fold the path's band at the bend before it: the piece ends at that
  // segment's start instead.
  while (best.length > 1 && length([best[0]]) < MIN_END_PIECE_METERS) best.shift();
  while (best.length > 1 && length([best.at(-1)!]) < MIN_END_PIECE_METERS) best.pop();
  for (const s of best) kept.set(s.id, s.kept);
  // The first segment keeps no handle mode of a segment before it.
  const segments = best.map(({ kept: _kept, ...s }, i) => {
    if (i === 0 && s.startMode !== undefined) {
      const { startMode: _mode, ...rest } = s;
      return rest as VectorSegment;
    }
    return s as VectorSegment;
  });
  return { ...path, source: { ...source, segments } };
}

/** Every point pair in a record, for telling whether it lies wholly outside the map. */
function recordPoints(value: unknown, out: Point[] = []): Point[] {
  if (Array.isArray(value)) {
    if (value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number") out.push(value as Point);
    else for (const v of value) recordPoints(v, out);
  } else if (value && typeof value === "object") for (const v of Object.values(value)) recordPoints(v, out);
  return out;
}

const isAnchor = (v: unknown): v is CurveAnchor =>
  !!v &&
  typeof v === "object" &&
  Object.keys(v).length === 3 &&
  typeof (v as CurveAnchor).pathId === "string" &&
  typeof (v as CurveAnchor).segmentId === "string" &&
  typeof (v as CurveAnchor).t === "number";

/**
 * Cuts a town generated on a range wider than its map (`frame.mapExtentMeters`, docs/plan/ce-meshless-widened-frame.md
 * §10.2, step 4) to that map, without moving anything left on it. Roads end at the map's edge, rivers and waters stay
 * whole (the ground is laid along them, `rangeExtentMeters`); whatever else lies wholly beyond it goes; a facility stays only whole on the map, else it is unplaced (`"frame"`, decision 7);
 * street blocks, fields and woods across the edge stay and are drawn to it. The urban records are made again for
 * what is left: the people of the houses beyond the map are reported apart (`outsideMapDwellings`, decision 8).
 * A document without a map to cut to is returned as it is.
 */
export function cropVectorCityToMap(input: VectorCityDocument): VectorCityDocument {
  const map = input.frame.mapExtentMeters;
  if (map === undefined) return input;
  const doc = structuredClone(input);
  delete doc.frame.mapExtentMeters;
  if (map >= doc.frame.extentMeters) return doc;
  const h = map / 2,
    square: VectorPolygon = {
      outer: [
        [-h, -h],
        [h, -h],
        [h, h],
        [-h, h]
      ],
      holes: []
    },
    inside = (p: Point) => Math.abs(p[0]) <= h && Math.abs(p[1]) <= h,
    beyond = (value: unknown) => {
      const points = recordPoints(value);
      return points.length > 0 && !points.some(inside);
    },
    clip = (polygons: VectorPolygon[]) => regionBoolean(polygons, [square], "intersection"),
    within = (p: Point): Point => [Math.max(-h, Math.min(h, p[0])), Math.max(-h, Math.min(h, p[1]))],
    // A field or wood running out across the map's edge and back is cut into an outline that meets itself on the edge:
    // it is split at the pinch, and any sliver left unsimple goes, as when the zones were laid (`raiseVectorLandUse`).
    clipSimple = (polygons: VectorPolygon[]) =>
      clip(polygons)
        .flatMap(unpinched)
        // The kernel can leave a corner a few micrometres past the edge.
        .map(r => ({ outer: r.outer.map(within), holes: r.holes.map(hole => hole.map(within)) }))
        .filter(r => regionArea(r) >= 1 && simpleContour(r.outer, true) && r.holes.every(h => simpleContour(h, true)));
  // The ground and the waters were laid on the generation range, and are read on it.
  doc.frame.rangeExtentMeters = doc.frame.extentMeters;
  doc.frame.extentMeters = map;
  // Bounds of the town before its site is cut.
  const town = doc.urban && doc.site ? vectorTownBounds(doc, doc.site) : undefined;

  // A feature whose entrance or way in lies beyond the map goes, and the paths it owns with it: its way in would end
  // on a road the map's edge cut short.
  const removedFeatures = new Set<string>(),
    featurePaths = new Set<string>();
  for (const [id, f] of Object.entries(doc.environment?.features ?? {})) {
    const road = doc.paths[f.access.pathId],
      access = road ? evaluateAnchor(road, f.access) : undefined;
    if (beyond(f.boundary.outer) || !inside(f.entrance) || !access || !inside(access)) {
      removedFeatures.add(id);
      for (const p of f.pathIds) featurePaths.add(p);
    }
  }
  // Paths, and the anchors on them.
  const kept = new Map<string, Kept>(),
    // A kept feature's way in joins its road where the cut keeps it, its connector ending there; a gate keeps the
    // road through it (a castle's approach winding off the map and back keeps its gate's end).
    pinned = new Map<string, CurveAnchor[]>(),
    pin = (a: CurveAnchor) => pinned.set(a.pathId, [...(pinned.get(a.pathId) ?? []), a]);
  for (const [id, f] of Object.entries(doc.environment?.features ?? {})) if (!removedFeatures.has(id)) pin(f.access);
  for (const gate of Object.values(doc.connections.gates))
    for (const a of doc.connections.nodes[gate.nodeId]?.anchors ?? [])
      if (a.pathId !== gate.wallPathId && doc.paths[a.pathId]?.role === "road") pin(a);
  for (const [id, path] of Object.entries(doc.paths)) {
    if (featurePaths.has(id)) {
      delete doc.paths[id];
      continue;
    }
    const k: Kept = new Map(),
      cut = cropPath(path, h, k, pinned.get(id));
    if (!cut) delete doc.paths[id];
    else {
      doc.paths[id] = cut;
      if (cut !== path) kept.set(id, k);
    }
  }
  /** An anchor on a part kept moves with its segment's new parameters; one on a part cut away goes, or with `snap`
   * to the path's end nearest it (a road's end at the old map's edge is its end at the new one). */
  const remap = (a: CurveAnchor, snap = false): CurveAnchor | undefined => {
    const path = doc.paths[a.pathId];
    if (!path) return undefined;
    const k = kept.get(a.pathId);
    // A record may name a segment its path was re-laid without, on a path the cut left whole too: it goes.
    if (!k) return path.source.kind !== "curve" || path.source.segments.some(s => s.id === a.segmentId) ? a : undefined;
    const part = k.get(a.segmentId);
    if (part && a.t >= part[0] - 1e-9 && a.t <= part[1] + 1e-9)
      return {
        ...a,
        t: part[1] - part[0] < 1e-12 ? 0 : Math.min(1, Math.max(0, (a.t - part[0]) / (part[1] - part[0])))
      };
    if (!snap || path.source.kind !== "curve") return undefined;
    const segments = path.source.segments,
      ends: CurveAnchor[] = [
        { pathId: a.pathId, segmentId: segments[0].id, t: 0 },
        { pathId: a.pathId, segmentId: segments.at(-1)!.id, t: 1 }
      ],
      old = (() => {
        // A record may keep an anchor on a segment its path no longer has (a skeleton's input node): it goes.
        try {
          return evaluateAnchor(input.paths[a.pathId], a);
        } catch {
          return undefined;
        }
      })();
    if (!old) return undefined;
    const d = (e: CurveAnchor) => {
      const q = evaluateAnchor(path, e);
      return Math.hypot(q[0] - old[0], q[1] - old[1]);
    };
    return d(ends[0]) <= d(ends[1]) ? ends[0] : ends[1];
  };
  const key = (a: CurveAnchor) => `${a.pathId}|${a.segmentId}|${a.t}`;
  /** A road graph cut with the paths: a junction cut away moves to its path's end, where the junction that stood
   * nearest it keeps the end; edges, gates, bridges and wall roads go with what they join. */
  const cropConnections = (connections: VectorCityDocument["connections"]) => {
    const claim = new Map<string, { nodeId: string; d: number }>(),
      // Path ends a junction on the map already holds.
      held = new Set(
        Object.values(connections.nodes).flatMap(n =>
          n.anchors.flatMap(a => {
            const b = remap(a);
            return b ? [key(b)] : [];
          })
        )
      );
    for (const node of Object.values(connections.nodes)) {
      if (node.anchors.some(a => remap(a))) continue;
      for (const a of node.anchors) {
        const b = remap(a, true);
        if (!b || held.has(key(b))) continue;
        const q = evaluateAnchor(doc.paths[b.pathId], b),
          d = Math.hypot(q[0] - node.position[0], q[1] - node.position[1]),
          c = claim.get(key(b));
        if (!c || d < c.d) claim.set(key(b), { nodeId: node.id, d });
      }
    }
    for (const [id, node] of Object.entries(connections.nodes)) {
      // A junction on the map keeps its place on the paths there; one cut away moves to a path's end it claimed.
      const exact = node.anchors.flatMap(a => {
          const b = remap(a);
          return b ? [b] : [];
        }),
        anchors = exact.length
          ? exact
          : node.anchors.flatMap(a => {
              const b = remap(a, true);
              return b && claim.get(key(b))?.nodeId === id ? [b] : [];
            });
      if (!anchors.length) {
        delete connections.nodes[id];
        continue;
      }
      node.anchors = anchors;
      node.position = evaluateAnchor(doc.paths[anchors[0].pathId], anchors[0]);
    }
    const holds = (nodeId: string, a?: CurveAnchor) =>
      !!a && !!connections.nodes[nodeId]?.anchors.some(b => key(b) === key(a));
    for (const [id, edge] of Object.entries(connections.edges)) {
      const from = remap(edge.from, true),
        to = remap(edge.to, true);
      if (!from || !to || key(from) === key(to) || !holds(edge.fromNodeId, from) || !holds(edge.toNodeId, to))
        delete connections.edges[id];
      else Object.assign(edge, { from, to });
    }
    for (const [id, gate] of Object.entries(connections.gates)) {
      const anchor = remap(gate.anchor);
      if (!anchor || !connections.nodes[gate.nodeId]) delete connections.gates[id];
      else gate.anchor = anchor;
    }
    for (const [id, circuit] of Object.entries(connections.circuits))
      if (!doc.paths[circuit.pathId]) delete connections.circuits[id];
    // A bridge stands whole on the map or not at all.
    for (const [id, bridge] of Object.entries(connections.bridges)) {
      const river = bridge.riverAnchor && remap(bridge.riverAnchor),
        from = remap(bridge.from),
        to = remap(bridge.to);
      if ((bridge.riverAnchor && !river) || !from || !to) delete connections.bridges[id];
      else Object.assign(bridge, { ...(river ? { riverAnchor: river } : {}), from, to });
    }
    for (const [id, road] of Object.entries(connections.wallRoads))
      if (
        !doc.paths[road.pathId] ||
        !connections.circuits[road.outerCircuitId] ||
        !connections.circuits[road.innerCircuitId]
      )
        delete connections.wallRoads[id];
  };
  cropConnections(doc.connections);
  if (doc.urban) cropConnections(doc.urban.baseConnections);
  for (const path of Object.values(doc.paths)) {
    const original = input.paths[path.id],
      k = kept.get(path.id);
    path.width.stations = path.width.stations.flatMap(st => {
      const anchor = remap(st.anchor);
      return anchor ? [{ ...st, anchor }] : [];
    });
    // A cut path keeps its width at the cut: a station there holds what the stations cut away gave it.
    if (!k || !original.width.stations.length || path.source.kind !== "curve") continue;
    const segments = path.source.segments;
    for (const [segment, t] of [
      [segments[0], 0],
      [segments.at(-1)!, 1]
    ] as const) {
      if (path.width.stations.some(st => st.anchor.segmentId === segment.id && Math.abs(st.anchor.t - t) < 1e-9))
        continue;
      const part = k.get(segment.id)!,
        width = widthAt(original, { pathId: path.id, segmentId: segment.id, t: part[t] });
      path.width.stations.push({
        anchor: { pathId: path.id, segmentId: segment.id, t },
        leftMeters: width.left,
        rightMeters: width.right
      });
    }
  }

  // Features, placements and street blocks: a facility whole on the map or not at all, anything else unless wholly
  // beyond it.
  const removedPlacements = new Set<string>(),
    features = doc.environment?.features ?? {};
  for (const [id, f] of Object.entries(features)) {
    if (removedFeatures.has(id)) {
      for (const p of f.placementIds) removedPlacements.add(p);
      delete features[id];
    }
  }
  const facility = (id: string) => doc.placements[id]?.building?.kind === "facility";
  // A way in on a part of a road cut away would end beyond the map.
  for (const [id, p] of Object.entries(doc.placements))
    if ((facility(id) ? !p.site.outer.every(inside) : beyond(p.site.outer)) || p.accesses.some(a => !remap(a)))
      removedPlacements.add(id);
  // A facility's rear works goes with it, and it with its rear works.
  for (const [id, p] of Object.entries(doc.placements)) {
    const annexOf = p.building?.annexOf;
    if (annexOf && removedPlacements.has(id)) removedPlacements.add(annexOf);
  }
  for (const [id, p] of Object.entries(doc.placements))
    if (p.building?.annexOf && removedPlacements.has(p.building.annexOf)) removedPlacements.add(id);
  const removedCells = new Set<string>(),
    // A street's or lane's join to a road junction holds while the junction stands where it stood.
    joined = (nodeId: string) => {
      const now = doc.connections.nodes[nodeId]?.position,
        was = input.connections.nodes[nodeId]?.position;
      return !!now && !!was && Math.hypot(now[0] - was[0], now[1] - was[1]) < 1e-6;
    };
  if (doc.fabric) {
    for (const [id, cell] of Object.entries(doc.fabric.cells))
      if (beyond(unpackPoints(cell.ring, cell.origin))) {
        removedCells.add(id);
        delete doc.fabric.cells[id];
      }
    for (const [id, district] of Object.entries(doc.fabric.districts)) {
      const cellIds = district.cellIds.filter(c => !removedCells.has(c)),
        mouths = district.mouths.filter(m => joined(m.nodeId));
      if (!cellIds.length && beyond(unpackPoints(district.outline, district.origin))) delete doc.fabric.districts[id];
      else if (cellIds.length < district.cellIds.length || mouths.length < district.mouths.length) {
        // A join to a junction cut away goes with it; the record's hash covers its joins and cells.
        Object.assign(district, { cellIds, mouths });
        const { hash: _hash, ...rest } = district;
        district.hash = fabricDistrictHash(rest);
      }
    }
    for (const cell of Object.values(doc.fabric.cells))
      if (cell.mouths.some(m => !joined(m.nodeId))) {
        cell.mouths = cell.mouths.filter(m => joined(m.nodeId));
        const { hash: _hash, ...rest } = cell;
        cell.hash = fabricCellHash(rest);
      }
  }
  // A placement entered from a lane of a street block that went goes too.
  for (const [id, p] of Object.entries(doc.placements))
    if (p.building?.entrances.some(e => e.fabricLine && removedCells.has(e.fabricLine.split("~")[0])))
      removedPlacements.add(id);
  for (const id of removedPlacements) delete doc.placements[id];
  for (const p of Object.values(doc.placements)) p.accesses = p.accesses.map(a => remap(a, true) ?? a);
  for (const f of Object.values(features)) {
    f.placementIds = f.placementIds.filter(id => doc.placements[id]);
    f.pathIds = f.pathIds.filter(id => doc.paths[id]);
    f.access = remap(f.access, true) ?? f.access;
    if (f.waterAnchor) {
      const water = remap(f.waterAnchor, true);
      if (water) f.waterAnchor = water;
      else delete f.waterAnchor;
    }
  }
  for (const [id, region] of Object.entries(doc.regions)) if (beyond(region.outer)) delete doc.regions[id];

  // The site: its land cut to the map, its fixed paths the cut paths themselves. Its waters stay whole, as the rivers
  // do: the sea's level is the lowest of its shore on the generation range (`vectorTerrain`).
  if (doc.site) {
    const site = doc.site;
    site.fixedPaths = site.fixedPaths.flatMap(p => (doc.paths[p.id] ? [structuredClone(doc.paths[p.id])] : []));
    site.domain = clip(site.domain);
    if (site.edge) site.edge = clip(site.edge);
    site.crossings = site.crossings.filter(
      c => [c.approachA, c.approachB].every(inside) && doc.connections.bridges[c.bridgeId]
    );
    if (site.descriptor) site.descriptor.frame.extentMeters = map;
  }

  /** The harbour on the map: it navigates the same waters on the map's raster; its berths, piers, cranes, ships and
   * cargo stand whole on the map or go, and a quay goes with its crane. Undefined: no way to it is left. */
  const cropHarbor = (harbor: VectorHarborPlan): VectorHarborPlan | undefined => {
    const quays = harbor.quays.filter(q => inside(q.a) && inside(q.b)),
      cranes = harbor.cranes.filter(
        c => inside(c.point) && (c.berthId === undefined || quays.some(q => q.id === c.berthId))
      ),
      berths = quays.filter(q => cranes.some(c => c.id === q.craneId)),
      plan: VectorHarborPlan = {
        ...harbor,
        navigation: { ...harbor.navigation, extentMeters: map },
        frontages: harbor.frontages.filter(f => inside(f.a) && inside(f.b)),
        accesses: harbor.accesses.filter(a => a.points.every(inside) && doc.paths[a.road.pathId]),
        piers: harbor.piers.filter(p => p.polygon.outer.every(inside)),
        cranes,
        quays: berths,
        cargoPiles: harbor.cargoPiles.filter(c => inside(c.point)),
        ships: harbor.ships.filter(
          sh =>
            vectorShipFootprint(sh).outer.every(inside) && (!sh.cargo || berths.some(q => q.id === sh.cargo!.berthId))
        )
      };
    return plan.accesses.length ? plan : undefined;
  };

  // The rest of the town's surroundings: what lies wholly beyond the map goes, fields and woods are cut to it.
  const env = doc.environment;
  if (env) {
    const keep = <T>(items: T[] | undefined) => items?.filter(item => !beyond(item));
    if (env.monasteries)
      for (const [id, m] of Object.entries(env.monasteries)) {
        // One the map's edge cuts goes too: the site no longer holds its precinct (`validateVectorMonasteries`).
        const cut = regionBoolean([{ outer: m.precinct, holes: [] }], [square], "difference");
        if (beyond(m.precinct) || cut.some(p => regionArea(p) >= 1)) delete env.monasteries[id];
      }
    if (env.guilds) env.guilds = { halls: keep(env.guilds.halls)!, yards: keep(env.guilds.yards)! };
    if (env.inns) env.inns = keep(env.inns);
    if (env.commerce)
      env.commerce = {
        ...env.commerce,
        yards: keep(env.commerce.yards)!,
        ...(env.commerce.warehouses ? { warehouses: keep(env.commerce.warehouses) } : {})
      };
    // A millhouse stands on the site's land, which ends at the map's edge.
    if (env.watermills)
      env.watermills = env.watermills
        .filter(w => doc.paths[w.riverId] && w.millhousePolygon.every(inside))
        // Its weir runs slantwise across the river: one that reaches past the edge is left out.
        .map(({ weir, ...mill }) => (weir?.points.every(inside) ? { ...mill, weir } : mill));
    // A mill's sweep and the gallows' yard stand whole on the map, as they are sited.
    if (env.landmarks)
      env.landmarks = {
        windmills: env.landmarks.windmills.filter(m => windmillGround(m).every(inside) && (m.way ?? []).every(inside)),
        gallows: env.landmarks.gallows.filter(g => gallowsGround(g).every(inside)),
        ...(env.landmarks.leperHospitals
          ? { leperHospitals: env.landmarks.leperHospitals.filter(h => leperHospitalYard(h).every(inside)) }
          : {})
      };
    // A ferry's road ends at its landing: a road the map cut short of it leaves the ferry beyond the map.
    const roadEndsAt = (f: { roadPathId: string; landing: Point }) => {
      const line = samplePath(doc.paths[f.roadPathId]).map(q => q.point),
        near = (p: Point) => Math.hypot(p[0] - f.landing[0], p[1] - f.landing[1]) < FERRY_LANDING_RESERVE_METERS;
      return near(line[0]) || near(line.at(-1)!);
    };
    if (env.ferries)
      for (const [id, f] of Object.entries(env.ferries))
        if (!doc.paths[f.riverPathId] || !doc.paths[f.roadPathId] || !inside(f.landing) || !roadEndsAt(f))
          delete env.ferries[id];
        else f.farInFrame &&= Math.max(Math.abs(f.farLanding[0]), Math.abs(f.farLanding[1])) <= h - 1;
    if (env.forest) {
      const regions = clipSimple(env.forest.regions);
      env.forest = { ...env.forest, regions, areaM2: regions.reduce((n, r) => n + regionArea(r), 0) };
    }
    if (env.landUse)
      env.landUse = {
        ...env.landUse,
        zones: env.landUse.zones.map(z => {
          const regions = clipSimple(z.regions);
          return { ...z, regions, areaM2: regions.reduce((n, r) => n + regionArea(r), 0) };
        }),
        // A furlong's strips are kept whole: one across the edge goes.
        ...(env.landUse.furlongs
          ? { furlongs: env.landUse.furlongs.filter(f => recordPoints(f.outline).every(inside)) }
          : {})
      };
    // Anchors left in the surroundings (harbour accesses, defence spans) move with their paths.
    const walk = (value: unknown): unknown => {
      if (isAnchor(value)) return remap(value, true) ?? value;
      if (Array.isArray(value)) return value.map(walk);
      if (value && typeof value === "object")
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
      return value;
    };
    if (env.harbor) env.harbor = walk(env.harbor) as typeof env.harbor;
    if (env.harbor) {
      const harbor = cropHarbor(env.harbor);
      if (harbor) env.harbor = harbor;
      else delete env.harbor;
    }
    if (env.defenses) env.defenses = walk(env.defenses) as typeof env.defenses;
  }

  // The skeleton's records name only the paths left.
  const cropGeneration = (g: NonNullable<VectorCityDocument["generation"]>) => {
    g.pathRevisions = Object.fromEntries(Object.entries(g.pathRevisions).filter(([id]) => doc.paths[id]));
    g.inputNodes = g.inputNodes.flatMap(n => {
      const anchors = n.anchors.flatMap(a => {
        const b = remap(a, true);
        return b ? [b] : [];
      });
      return anchors.length
        ? [{ ...n, anchors, position: evaluateAnchor(doc.paths[anchors[0].pathId], anchors[0]) }]
        : [];
    });
    g.blocks = g.blocks.map(b => ({ ...b, frontage: b.frontage.filter(f => doc.paths[f.pathId]) }));
  };

  const urban = doc.urban;
  if (!urban) {
    if (doc.generation) {
      cropGeneration(doc.generation);
      doc.generation.connectionFingerprint = generationFingerprint(
        doc,
        new Set(Object.keys(doc.generation.pathRevisions))
      );
    }
    return doc;
  }
  cropGeneration(urban.baseGeneration);
  urban.baseGeneration.connectionFingerprint = generationFingerprint(
    { ...doc, connections: urban.baseConnections },
    new Set(Object.keys(urban.baseGeneration.pathRevisions))
  );
  if (doc.generation)
    doc.generation = {
      ...doc.generation,
      pathRevisions: urban.baseGeneration.pathRevisions,
      inputNodes: urban.baseGeneration.inputNodes,
      connectionFingerprint: urban.baseGeneration.connectionFingerprint,
      blocks: doc.generation.blocks.map(b => ({ ...b, frontage: b.frontage.filter(f => doc.paths[f.pathId]) }))
    };

  // The urban records again, for what is left on the map.
  const report = urban.report,
    // A facility counts once, by its main building (its rear works is the same facility).
    reported = (id: string) =>
      input.placements[id]?.building?.kind === "facility" && !input.placements[id].building!.annexOf;
  // The built-up land as the site's: the 3D ground is laid on it (docs/plan/ce-meshless-map-base-ground.md).
  urban.domain = clip(urban.domain);
  urban.ownedPaths = urban.ownedPaths.filter(id => doc.paths[id]);
  const owned = urban.ownedPlacements;
  urban.ownedPlacements = owned.filter(id => doc.placements[id]);
  if (urban.wells) {
    const wells = urban.wells.filter(w => w.footprint.every(inside));
    if (wells.length) urban.wells = wells;
    else delete urban.wells;
  }
  const required = report.requiredDwellings,
    target = report.targetPopulation;
  // A compound's huts house their own share and its core structures the rest (docs/plan/
  // ce-meshless-burg-group-generation.md R5-2): the people of a structure beyond the map are housed there.
  const compound = urban.compound,
    housingTarget = compound ? compound.housingTargetPopulation : target,
    coreHoused = report.coreHousedPopulation ?? 0,
    coreUnplaced = compound ? target - housingTarget - coreHoused : 0;
  let coreOutside = 0;
  if (compound) {
    const env = doc.environment,
      stands = (id: string) =>
        !!doc.placements[id] ||
        !!env?.features[id] ||
        !!env?.monasteries?.[id] ||
        !!env?.inns?.some(inn => inn.id === id);
    coreOutside = compound.entries.filter(e => !stands(e.id)).reduce((n, e) => n + e.housed, 0);
    compound.entries = compound.entries.filter(e => stands(e.id));
  }
  for (const c of urban.checkpoints) {
    c.pathIds = c.pathIds.filter(id => doc.paths[id]);
    c.placementIds = c.placementIds.filter(id => doc.placements[id]);
    const a = allocateVectorResidents(doc, c.placementIds, required, housingTarget, c.id === "housing");
    Object.assign(c, {
      capacityDwellings: a.capacity,
      assignedDwellings: a.assignedDwellings,
      assignedPopulation: a.assignedPopulation,
      unplacedPopulation: a.unplacedPopulation + coreUnplaced + coreOutside
    });
  }
  const all = urban.checkpoints.find(c => c.id === "housing")?.placementIds ?? [],
    allocation = allocateVectorResidents(doc, all, required, housingTarget, true),
    facilities = urban.ownedPlacements.filter(facility),
    dwellingsOf = (ids: string[]) => ids.reduce((n, id) => n + vectorPlacementDwellings(doc.placements[id]), 0),
    fabricDwellings = (inner: boolean) =>
      Object.values(doc.fabric?.cells ?? {})
        .filter(c => !!c.inside === inner)
        .reduce((n, c) => n + c.houses.dwellings.reduce((m, d, i) => m + (c.detached.includes(i) ? 0 : d), 0), 0),
    inTown = (id: string) => town?.inside(doc.placements[id].position) ?? true,
    // The houses beyond the map took people the map's houses cannot: they are housed there, not unplaced.
    outsideDwellings = Math.max(0, allocation.unplacedDwellings - report.unplacedDwellings),
    housingOutside = Math.max(0, allocation.unplacedPopulation - (report.unplacedPopulation - coreUnplaced)),
    outsidePopulation = housingOutside + coreOutside,
    frameUnplaced = owned
      .filter(id => !doc.placements[id] && reported(id))
      .map(id => ({ id: id.replace(/^urban:/, ""), reason: "frame" as const }));
  urban.assignments = allocation.assignments;
  urban.report = {
    ...report,
    capacityDwellings:
      Object.values(doc.placements).reduce((n, p) => n + vectorPlacementDwellings(p), 0) + vectorFabricDwellings(doc),
    assignedDwellings: allocation.assignedDwellings,
    unplacedDwellings: allocation.unplacedDwellings - outsideDwellings,
    assignedPopulation: allocation.assignedPopulation,
    unplacedPopulation: allocation.unplacedPopulation - housingOutside + coreUnplaced,
    ...(compound ? { coreHousedPopulation: coreHoused - coreOutside } : {}),
    ...(outsideDwellings || outsidePopulation
      ? { outsideMapDwellings: outsideDwellings, outsideMapPopulation: outsidePopulation }
      : {}),
    mixedDwellings: dwellingsOf(facilities),
    capacityInside: dwellingsOf(all.filter(inTown)) + fabricDwellings(true),
    capacityOutside: dwellingsOf(all.filter(id => !inTown(id))) + fabricDwellings(false),
    placedFacilities: facilities.filter(reported).length,
    provisionalFacilities: facilities.filter(
      id => reported(id) && doc.placements[id].building!.provenance === "provisional"
    ).length,
    unplacedFacilities: [...report.unplacedFacilities, ...frameUnplaced],
    housingBuildings:
      urban.ownedPlacements.length -
      facilities.length +
      Object.values(doc.fabric?.cells ?? {}).reduce((n, c) => n + c.houses.offsets.length - c.detached.length, 0)
  };
  urban.adoptedFingerprint = vectorUrbanFingerprint(doc);
  return doc;
}
