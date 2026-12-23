import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath, VectorSegment } from "@/city-editor/types/vector/document";
import type { VectorFabricLines } from "@/city-editor/types/vector/fabric";
import {
  type CeImportResult,
  ceCompoundHousingIds,
  importVectorCityDocument,
  mapCeFacilityToShopType
} from "./ceImport";
import { computeAllNodeNextHops, evaluateCoverage } from "./coverage";
import type { Point2D, ShopTypeId } from "./types";

export interface RoadSegmentSample {
  source: "connection" | "street" | "lane";
  a: Point2D;
  b: Point2D;
  lengthMeters: number;
}

export interface MissingRoadIssue {
  source: "connection" | "street" | "lane";
  ceMidpoint: [number, number];
  lengthMeters: number;
  nearestCsEdgeDistMeters: number;
}

export interface PhantomEdgeIssue {
  edgeId: number;
  ceMidpoint: [number, number];
  lengthMeters: number;
  nearestCeRoadDistMeters: number;
}

export interface UnbridgedCrossingIssue {
  edgeId: number;
  ceA: [number, number];
  ceB: [number, number];
  nearestBridgeDistMeters: number;
}

export interface WallWaterViolation {
  wallId: string;
  waterId: string;
  kind: "sea" | "river";
  submergedLengthMeters: number;
  maxDepthMeters: number;
  ceSample: [number, number];
}

export interface CeImportVerificationReport {
  ok: boolean;
  title: string;
  toleranceMeters: number;
  ceRoadSegments: {
    connection: number;
    street: number;
    lane: number;
    total: number;
  };
  csGraph: {
    nodes: number;
    edges: number;
    components: number;
    largestComponentNodes: number;
    largestComponentRatio: number;
    isolatedComponents: Array<{ size: number; ceSample: [number, number] }>;
    unreachableHouses: number;
    unreachableShops: number;
  };
  missingRoads: {
    count: number;
    totalLengthMeters: number;
    bySource: Record<"connection" | "street" | "lane", number>;
    samples: MissingRoadIssue[];
  };
  phantomEdges: {
    count: number;
    totalLengthMeters: number;
    samples: PhantomEdgeIssue[];
  };
  unbridgedRiverCrossings: UnbridgedCrossingIssue[];
  wallWaterViolations: WallWaterViolation[];
  facilities: {
    importedShops: number;
    byType: Partial<Record<ShopTypeId, number>>;
    unmappedPlacements: Array<{ id: string; modelId: string; label?: string }>;
  };
  housing: {
    originalHouses: number;
    importedHouses: number;
    totalPopulation: number;
  };
  timingsMs: {
    importMs: number;
    coverageMs: number;
    nextHopsMs: number;
  };
}

function sampleCubicPts(p0: Point, p1: Point, p2: Point, p3: Point, steps: number): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
      y: mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1]
    });
  }
  return out;
}

function samplePathPoints(path: VectorPath): Point2D[] {
  const src = path.source;
  if (src.kind === "preset") {
    const rx = src.widthMeters * 0.5;
    const ry = src.heightMeters * 0.5;
    const rad = ((90 - src.bearingDegrees) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const toWorld = (lx: number, ly: number): Point2D => ({
      x: cos * lx - sin * ly + src.center[0],
      y: sin * lx + cos * ly + src.center[1]
    });
    if (src.preset === "rectangle") {
      return [toWorld(-rx, -ry), toWorld(rx, -ry), toWorld(rx, ry), toWorld(-rx, ry)];
    }
    const sides = src.preset === "polygon" ? Math.max(3, src.sides) : 36;
    const pts: Point2D[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push(toWorld(Math.cos(a) * rx, Math.sin(a) * ry));
    }
    return pts;
  }

  const pts: Point2D[] = [];
  const segs: readonly VectorSegment[] = src.segments;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (i === 0) pts.push({ x: seg.from[0], y: seg.from[1] });
    if (seg.kind === "line") {
      pts.push({ x: seg.to[0], y: seg.to[1] });
    } else {
      pts.push(...sampleCubicPts(seg.from, seg.control1, seg.control2, seg.to, 4));
    }
  }
  return pts;
}

function evaluateSegmentAnchor(path: VectorPath | undefined, segmentId: string, t: number): Point2D | null {
  if (path?.source.kind !== "curve") return null;
  const seg = path.source.segments.find(s => s.id === segmentId);
  if (!seg) return null;
  if (seg.kind === "line") {
    return {
      x: seg.from[0] + (seg.to[0] - seg.from[0]) * t,
      y: seg.from[1] + (seg.to[1] - seg.from[1]) * t
    };
  }
  const mt = 1 - t;
  return {
    x:
      mt * mt * mt * seg.from[0] +
      3 * mt * mt * t * seg.control1[0] +
      3 * mt * t * t * seg.control2[0] +
      t * t * t * seg.to[0],
    y:
      mt * mt * mt * seg.from[1] +
      3 * mt * mt * t * seg.control1[1] +
      3 * mt * t * t * seg.control2[1] +
      t * t * t * seg.to[1]
  };
}

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function segmentsIntersect(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const ccw = (p1: Point2D, p2: Point2D, p3: Point2D) => (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

function pointInRing(px: number, py: number, ring: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distToRing(px: number, py: number, ring: readonly Point[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const d = pointToSegmentDist(px, py, ring[j][0], ring[j][1], ring[i][0], ring[i][1]);
    if (d < best) best = d;
  }
  return best;
}

function depthInWaterPolygon(
  px: number,
  py: number,
  poly: { outer: readonly Point[]; holes: readonly Point[][] }
): number {
  if (poly.outer.length < 3 || !pointInRing(px, py, poly.outer)) return 0;
  for (const hole of poly.holes) {
    if (hole.length >= 3 && pointInRing(px, py, hole)) return 0;
  }
  let best = distToRing(px, py, poly.outer);
  for (const hole of poly.holes) {
    if (hole.length >= 3) {
      const d = distToRing(px, py, hole);
      if (d < best) best = d;
    }
  }
  return best;
}

export function detectWallWaterViolations(doc: VectorCityDocument, depthThresholdMeters: number): WallWaterViolation[] {
  const siteWater = doc.site?.water ?? [];
  if (siteWater.length === 0) return [];
  const walls = [
    ...Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(p => ({ id: p.id, pts: samplePathPoints(p), closed: p.source.kind === "preset" || p.source.closed })),
    // A compound's own enclosures (docs/plan/ce-meshless-burg-group-generation.md D9): a monastery's precinct wall,
    // which closes its outer court, and a trading post's palisade.
    ...Object.values(doc.environment?.monasteries ?? {}).map(m => ({
      id: `${m.id}:wall`,
      pts: m.wall.map(([x, y]) => ({ x, y })),
      closed: false
    })),
    ...Object.values(doc.environment?.features ?? {})
      .filter(f => f.kind === "stockade")
      .map(f => ({ id: `${f.id}:palisade`, pts: f.boundary.outer.map(([x, y]) => ({ x, y })), closed: true }))
  ];
  if (walls.length === 0) return [];

  const violations: WallWaterViolation[] = [];
  const stepMeters = 2;

  for (const wall of walls) {
    const pts = wall.pts;
    if (pts.length < 2) continue;
    const closed = wall.closed;
    const samples: Array<{ x: number; y: number; len: number }> = [];
    const edgeCount = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < edgeCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const edgeLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (edgeLen < 1e-6) continue;
      const steps = Math.max(1, Math.ceil(edgeLen / stepMeters));
      const subLen = edgeLen / steps;
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        samples.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, len: subLen });
      }
    }
    if (samples.length === 0) continue;

    for (const water of siteWater) {
      if (water.polygons.length === 0) continue;
      const kind: "sea" | "river" = water.riverPathId ? "river" : "sea";
      let totalSubmerged = 0;
      let maxDepth = 0;
      let deepest: Point2D | null = null;
      let currentRun = 0;
      let maxRun = 0;
      let firstRun = 0;
      let allSubmerged = true;
      let seenDry = false;

      for (const sample of samples) {
        let depth = 0;
        for (const poly of water.polygons) {
          const d = depthInWaterPolygon(sample.x, sample.y, poly);
          if (d > depth) depth = d;
        }
        if (depth > depthThresholdMeters) {
          totalSubmerged += sample.len;
          currentRun += sample.len;
          if (!seenDry) firstRun += sample.len;
          if (currentRun > maxRun) maxRun = currentRun;
          if (depth > maxDepth) {
            maxDepth = depth;
            deepest = { x: sample.x, y: sample.y };
          }
        } else {
          allSubmerged = false;
          seenDry = true;
          currentRun = 0;
        }
      }
      if (closed && !allSubmerged && currentRun > 0 && firstRun > 0) {
        const wrapped = currentRun + firstRun;
        if (wrapped > maxRun) maxRun = wrapped;
      }

      if (!deepest) continue;
      if (kind === "sea") {
        violations.push({
          wallId: wall.id,
          waterId: water.id,
          kind,
          submergedLengthMeters: Number(totalSubmerged.toFixed(1)),
          maxDepthMeters: Number(maxDepth.toFixed(1)),
          ceSample: [Number(deepest.x.toFixed(1)), Number(deepest.y.toFixed(1))]
        });
      } else {
        const riverPath = water.riverPathId ? doc.paths[water.riverPathId] : undefined;
        const riverWidth = riverPath ? riverPath.width.leftMeters + riverPath.width.rightMeters : 18;
        const maxCrossingRun = Math.max(45, riverWidth * 2.5);
        if (maxRun > maxCrossingRun) {
          violations.push({
            wallId: wall.id,
            waterId: water.id,
            kind,
            submergedLengthMeters: Number(maxRun.toFixed(1)),
            maxDepthMeters: Number(maxDepth.toFixed(1)),
            ceSample: [Number(deepest.x.toFixed(1)), Number(deepest.y.toFixed(1))]
          });
        }
      }
    }
  }

  return violations;
}

function collectFabricSegments(
  out: RoadSegmentSample[],
  source: "street" | "lane",
  origin: Point,
  lines: VectorFabricLines
): void {
  const count = lines.offsets.length;
  for (let i = 0; i < count; i++) {
    const start = lines.offsets[i];
    const end = i + 1 < count ? lines.offsets[i + 1] : lines.coords.length / 2;
    for (let p = start; p + 1 < end; p++) {
      const ax = origin[0] + lines.coords[p * 2] * 0.01;
      const ay = origin[1] + lines.coords[p * 2 + 1] * 0.01;
      const bx = origin[0] + lines.coords[(p + 1) * 2] * 0.01;
      const by = origin[1] + lines.coords[(p + 1) * 2 + 1] * 0.01;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.25) continue;
      out.push({ source, a: { x: ax, y: ay }, b: { x: bx, y: by }, lengthMeters: len });
    }
  }
}

export function verifyCeImportFidelity(
  doc: VectorCityDocument,
  options?: {
    toleranceMeters?: number;
    bridgeToleranceMeters?: number;
    wallWaterDepthMeters?: number;
    maxSamples?: number;
  }
): CeImportVerificationReport {
  const toleranceMeters = options?.toleranceMeters ?? 2.5;
  const bridgeToleranceMeters = options?.bridgeToleranceMeters ?? 25;
  const wallWaterDepthMeters = options?.wallWaterDepthMeters ?? 2.0;
  const maxSamples = options?.maxSamples ?? 15;

  const t0 = performance.now();
  const imported: CeImportResult = importVectorCityDocument(doc);
  const t1 = performance.now();
  evaluateCoverage(imported.layout, imported.shops);
  const t2 = performance.now();
  computeAllNodeNextHops(imported.layout);
  const t3 = performance.now();

  const centroid = imported.originOffset;
  const toCe = (p: Point2D): [number, number] => [
    Number((p.x + centroid.x).toFixed(1)),
    Number((-p.y + centroid.y).toFixed(1))
  ];

  // 1. Collect all CE road segments in CS coordinate space
  const ceRoadSegs: RoadSegmentSample[] = [];
  let connCount = 0;
  let streetCount = 0;
  let laneCount = 0;

  const coveredRoadPathIds = new Set<string>();
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "road") continue;
    const pts = samplePathPoints(path);
    if (pts.length < 2) continue;
    coveredRoadPathIds.add(path.id);
    const closed = path.source.kind === "preset";
    const segCount = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.25) continue;
      ceRoadSegs.push({
        source: "connection",
        a,
        b,
        lengthMeters: len
      });
      connCount++;
    }
  }
  for (const edge of Object.values(doc.connections.edges)) {
    if (coveredRoadPathIds.has(edge.pathId)) continue;
    const a = doc.connections.nodes[edge.fromNodeId];
    const b = doc.connections.nodes[edge.toNodeId];
    if (!a || !b) continue;
    const len = Math.hypot(b.position[0] - a.position[0], b.position[1] - a.position[1]);
    if (len < 0.25) continue;
    ceRoadSegs.push({
      source: "connection",
      a: { x: a.position[0], y: a.position[1] },
      b: { x: b.position[0], y: b.position[1] },
      lengthMeters: len
    });
    connCount++;
  }
  if (doc.fabric) {
    const beforeStreet = ceRoadSegs.length;
    for (const d of Object.values(doc.fabric.districts)) {
      collectFabricSegments(ceRoadSegs, "street", d.origin, d.streets);
    }
    streetCount = ceRoadSegs.length - beforeStreet;

    const beforeLane = ceRoadSegs.length;
    for (const c of Object.values(doc.fabric.cells)) {
      collectFabricSegments(ceRoadSegs, "lane", c.origin, c.lanes);
    }
    laneCount = ceRoadSegs.length - beforeLane;
  }

  const csEdgesCe = imported.layout.edges.map(e => {
    const na = imported.layout.nodes[e.a];
    const nb = imported.layout.nodes[e.b];
    const ca = { x: na.x + centroid.x, y: -na.y + centroid.y };
    const cb = { x: nb.x + centroid.x, y: -nb.y + centroid.y };
    return { edge: e, a: ca, b: cb, len: Math.hypot(cb.x - ca.x, cb.y - ca.y) };
  });

  // 2. Missing roads (CE -> CS)
  const missingList: MissingRoadIssue[] = [];
  const missingBySource: Record<"connection" | "street" | "lane", number> = { connection: 0, street: 0, lane: 0 };
  let missingLength = 0;
  for (const seg of ceRoadSegs) {
    const mx = (seg.a.x + seg.b.x) * 0.5;
    const my = (seg.a.y + seg.b.y) * 0.5;
    let bestD = Number.POSITIVE_INFINITY;
    for (const ce of csEdgesCe) {
      const d = pointToSegmentDist(mx, my, ce.a.x, ce.a.y, ce.b.x, ce.b.y);
      if (d < bestD) {
        bestD = d;
        if (bestD <= toleranceMeters) break;
      }
    }
    if (bestD > toleranceMeters) {
      missingBySource[seg.source] += 1;
      missingLength += seg.lengthMeters;
      missingList.push({
        source: seg.source,
        ceMidpoint: [Number(mx.toFixed(1)), Number(my.toFixed(1))],
        lengthMeters: Number(seg.lengthMeters.toFixed(1)),
        nearestCsEdgeDistMeters: Number(bestD.toFixed(2))
      });
    }
  }
  missingList.sort((a, b) => b.lengthMeters - a.lengthMeters);

  // 3. Phantom / distorted edges (CS -> CE)
  const phantomList: PhantomEdgeIssue[] = [];
  let phantomLength = 0;
  for (const ce of csEdgesCe) {
    const mx = (ce.a.x + ce.b.x) * 0.5;
    const my = (ce.a.y + ce.b.y) * 0.5;
    let bestD = Number.POSITIVE_INFINITY;
    for (const seg of ceRoadSegs) {
      const d = pointToSegmentDist(mx, my, seg.a.x, seg.a.y, seg.b.x, seg.b.y);
      if (d < bestD) {
        bestD = d;
        if (bestD <= toleranceMeters) break;
      }
    }
    if (bestD > toleranceMeters) {
      phantomLength += ce.len;
      phantomList.push({
        edgeId: ce.edge.id,
        ceMidpoint: [Number(mx.toFixed(1)), Number(my.toFixed(1))],
        lengthMeters: Number(ce.len.toFixed(1)),
        nearestCeRoadDistMeters: Number(bestD.toFixed(2))
      });
    }
  }
  phantomList.sort((a, b) => b.nearestCeRoadDistMeters - a.nearestCeRoadDistMeters);

  // 4. Unbridged river crossings
  const riverSegs: Array<[Point2D, Point2D]> = [];
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "river") continue;
    const pts = samplePathPoints(path);
    for (let i = 0; i + 1 < pts.length; i++) {
      riverSegs.push([pts[i], pts[i + 1]]);
    }
  }
  const bridgePoints: Point2D[] = [];
  for (const bridge of Object.values(doc.connections.bridges)) {
    // A dry bridge crosses no river.
    if (!bridge.riverAnchor) continue;
    const pt = evaluateSegmentAnchor(
      doc.paths[bridge.riverAnchor.pathId],
      bridge.riverAnchor.segmentId,
      bridge.riverAnchor.t
    );
    if (pt) bridgePoints.push(pt);
  }
  const unbridgedRiverCrossings: UnbridgedCrossingIssue[] = [];
  for (const ce of csEdgesCe) {
    let crosses = false;
    for (const [r0, r1] of riverSegs) {
      if (segmentsIntersect(ce.a, ce.b, r0, r1)) {
        crosses = true;
        break;
      }
    }
    if (!crosses) continue;
    const mx = (ce.a.x + ce.b.x) * 0.5;
    const my = (ce.a.y + ce.b.y) * 0.5;
    let nearestBridge = Number.POSITIVE_INFINITY;
    for (const bp of bridgePoints) {
      const d = Math.hypot(mx - bp.x, my - bp.y);
      if (d < nearestBridge) nearestBridge = d;
    }
    if (nearestBridge > bridgeToleranceMeters) {
      unbridgedRiverCrossings.push({
        edgeId: ce.edge.id,
        ceA: [Number(ce.a.x.toFixed(1)), Number(ce.a.y.toFixed(1))],
        ceB: [Number(ce.b.x.toFixed(1)), Number(ce.b.y.toFixed(1))],
        nearestBridgeDistMeters: Number.isFinite(nearestBridge) ? Number(nearestBridge.toFixed(1)) : -1
      });
    }
  }

  // 4b. Walls protruding over water (sea / non-river water, or running along a river)
  const wallWaterViolations = detectWallWaterViolations(doc, wallWaterDepthMeters);

  // 5. Connectivity
  const nodeCount = imported.layout.nodes.length;
  const adj: number[][] = Array.from({ length: nodeCount }, () => []);
  for (const e of imported.layout.edges) {
    adj[e.a].push(e.b);
    adj[e.b].push(e.a);
  }
  const visited = new Uint8Array(nodeCount);
  const components: number[][] = [];
  for (let i = 0; i < nodeCount; i++) {
    if (visited[i]) continue;
    const comp: number[] = [];
    const stack = [i];
    visited[i] = 1;
    while (stack.length > 0) {
      const u = stack.pop()!;
      comp.push(u);
      for (const v of adj[u]) {
        if (!visited[v]) {
          visited[v] = 1;
          stack.push(v);
        }
      }
    }
    components.push(comp);
  }
  components.sort((a, b) => b.length - a.length);
  const largestSet = new Set(components[0] ?? []);
  const isolatedComponents = components.slice(1, 1 + maxSamples).map(c => ({
    size: c.length,
    ceSample: toCe(imported.layout.nodes[c[0]])
  }));
  const unreachableHouses = imported.layout.houses.filter(h => !largestSet.has(h.roadNodeId)).length;
  const unreachableShops = imported.shops.filter(s => !largestSet.has(s.roadNodeId)).length;

  // 6. Facilities
  const byType: Partial<Record<ShopTypeId, number>> = {};
  for (const s of imported.shops) {
    byType[s.type] = (byType[s.type] ?? 0) + 1;
  }
  const unmappedPlacements: Array<{ id: string; modelId: string; label?: string }> = [];
  const compoundHousing = ceCompoundHousingIds(doc);
  for (const p of Object.values(doc.placements)) {
    if (compoundHousing.has(p.id)) continue;
    const kind = p.building?.kind ?? p.display?.kind;
    if (kind !== "facility" && kind !== "landmark") continue;
    if (p.building?.annexOf) continue;
    const mapped = mapCeFacilityToShopType({
      pool: p.building?.pool,
      label: p.building?.label ?? p.display?.note,
      modelId: p.modelId,
      id: p.id
    });
    if (!mapped) {
      unmappedPlacements.push({ id: p.id, modelId: p.modelId, label: p.building?.label });
    }
  }

  const ok =
    missingList.length === 0 &&
    phantomList.length === 0 &&
    unbridgedRiverCrossings.length === 0 &&
    wallWaterViolations.length === 0;

  return {
    ok,
    title: imported.summary.title,
    toleranceMeters,
    ceRoadSegments: {
      connection: connCount,
      street: streetCount,
      lane: laneCount,
      total: ceRoadSegs.length
    },
    csGraph: {
      nodes: nodeCount,
      edges: imported.layout.edges.length,
      components: components.length,
      largestComponentNodes: largestSet.size,
      largestComponentRatio: nodeCount > 0 ? Number((largestSet.size / nodeCount).toFixed(4)) : 1,
      isolatedComponents,
      unreachableHouses,
      unreachableShops
    },
    missingRoads: {
      count: missingList.length,
      totalLengthMeters: Number(missingLength.toFixed(1)),
      bySource: missingBySource,
      samples: missingList.slice(0, maxSamples)
    },
    phantomEdges: {
      count: phantomList.length,
      totalLengthMeters: Number(phantomLength.toFixed(1)),
      samples: phantomList.slice(0, maxSamples)
    },
    unbridgedRiverCrossings,
    wallWaterViolations,
    facilities: {
      importedShops: imported.shops.length,
      byType,
      unmappedPlacements: unmappedPlacements.slice(0, maxSamples)
    },
    housing: {
      originalHouses: imported.summary.originalHouses,
      importedHouses: imported.summary.importedHouses,
      totalPopulation: imported.layout.totalPopulation
    },
    timingsMs: {
      importMs: Number((t1 - t0).toFixed(1)),
      coverageMs: Number((t2 - t1).toFixed(1)),
      nextHopsMs: Number((t3 - t2).toFixed(1))
    }
  };
}
