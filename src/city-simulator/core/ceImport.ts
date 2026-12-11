import type { CityDocument, EdgeFeatureGroup } from "@/city-editor/types/document";
import type { EditorDocument } from "@/city-editor/types/editorDocument";
import type { Point, WardKind } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath, VectorSegment } from "@/city-editor/types/vector/document";
import type { VectorFabricLines } from "@/city-editor/types/vector/fabric";
import { evaluateCoverage } from "./coverage";
import { findNearestRoadNode } from "./presets";
import {
  type CityLayout,
  type CoverageReport,
  type HouseDot,
  type Point2D,
  type RoadEdge,
  type RoadKind,
  type RoadNode,
  SHOP_SPECS,
  type ShopDot,
  type ShopSpec,
  type ShopTypeId
} from "./types";

export interface CeImportSummary {
  sourceFormat: "vector-city" | "city-editor";
  title: string;
  originalHouses: number;
  importedHouses: number;
  originalFacilities: number;
  importedShops: number;
  roadNodes: number;
  roadEdges: number;
}

export interface CeImportResult {
  layout: CityLayout;
  shops: ShopDot[];
  summary: CeImportSummary;
  /** CE world origin subtracted before Y-flip: cs.x = ce.x - originOffset.x, cs.y = -(ce.y - originOffset.y). */
  originOffset: Point2D;
}

const MAX_IMPORTED_HOUSES = 600;
const PEOPLE_PER_DWELLING = 5;

const CE_POOL_TO_SHOP_TYPE: Readonly<Record<string, ShopTypeId>> = {
  baking: "bakery",
  butchery: "butcher",
  fishmongery: "butcher",
  brewing: "tavern",
  tanning: "tannery",
  smithing: "smithy",
  milling: "mill",
  limeandtile: "kiln",
  pottery: "kiln",
  glazing: "kiln",
  chandlery: "kiln",
  ropemaking: "kiln",
  tailoring: "craft",
  weaving: "craft",
  shoemaking: "craft",
  furriery: "craft",
  leathergoods: "craft",
  saddlery: "craft",
  goldsmithing: "craft",
  cooperage: "craft",
  joinery: "craft",
  bowyery: "craft",
  cutlery: "craft",
  metalwares: "craft",
  booktrades: "craft",
  printing: "craft",
  instrumentmaking: "craft"
};

export function mapCeFacilityToShopType(hint: {
  pool?: string;
  label?: string;
  modelId?: string;
  id?: string;
}): ShopTypeId | null {
  if (hint.pool) {
    const exact = CE_POOL_TO_SHOP_TYPE[hint.pool.trim().toLowerCase()];
    if (exact) return exact;
  }

  const combined = `${hint.pool ?? ""} ${hint.label ?? ""} ${hint.modelId ?? ""} ${hint.id ?? ""}`.toLowerCase();

  // Check nuisance/industrial facilities first so "trade-workshop.dedicated-wet-tannery" etc. never match retail/market.
  if (/(tanner|tanning|tanyard|tanners-row)/.test(combined)) return "tannery";
  if (
    /(kiln|lime-tile|limetile|potter|glazier|glasswork|chandler|soap|ropewalk|ropemak|timber-yard|timberyard|stone-yard|stoneyard|sand-yard|sandyard|bleach)/.test(
      combined
    )
  ) {
    return "kiln";
  }
  if (/(smith|forge|anvil|armour|armor|smelt|foundry)/.test(combined)) return "smithy";
  if (/(guild|zunft)/.test(combined)) return "guild";
  if (/(church|cathedral|chapel|temple|basilica|monaster|abbey|priory|friary|mosque|shrine)/.test(combined)) {
    return "church";
  }
  if (/(granary|warehous|storehouse|dock-store|landing)/.test(combined)) return "warehouse";
  if (/(\bmill\b|windmill|watermill|horse-mill|horsemill|gristmill|fulling|flour)/.test(combined)) return "mill";
  if (/(butcher|shambles|slaughter|fishmonger|fish-market)/.test(combined)) return "butcher";
  if (/(bak|bread|oven)/.test(combined)) return "bakery";
  if (/(well|fountain|cistern|water-point|waterpoint|publicbasin|public-basin|pump|spring|bath)/.test(combined)) {
    return "well";
  }
  if (/(tavern|\binn\b|ale|brew|wine|\bpub\b|hostel|caravanserai)/.test(combined)) return "tavern";
  if (/(\bpark\b|garden|lawn)/.test(combined)) return "park";
  if (/(market|plaza|exchange|\bfair\b)/.test(combined)) return "market";
  if (
    /(workhome|tailor|weav|shoe|cordwainer|furrier|leather-good|saddl|goldsmith|cooper|joiner|carpenter|bowyer|cutler|metalware|book-trade|print|instrument|cloth-hall|clothhall)/.test(
      combined
    )
  ) {
    return "craft";
  }
  return null;
}

function polygonCentroid2D(pts: readonly Point[]): Point2D | null {
  if (!pts || pts.length === 0) return null;
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p[0];
    sy += p[1];
  }
  return { x: sx / pts.length, y: sy / pts.length };
}

function pushShopUnique(
  list: Array<{ type: ShopTypeId; x: number; y: number }>,
  type: ShopTypeId,
  x: number,
  y: number,
  dedupeMeters = 0
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (dedupeMeters > 0) {
    for (const existing of list) {
      if (existing.type === type && Math.hypot(existing.x - x, existing.y - y) <= dedupeMeters) {
        return false;
      }
    }
  }
  list.push({ type, x, y });
  return true;
}

function classifyRoadWidth(widthMeters: number): RoadKind {
  if (widthMeters >= 11) return "arterial";
  if (widthMeters >= 7.5) return "street";
  return "lane";
}

function clampRoadWidth(widthMeters: number): number {
  return Math.max(4.5, Math.min(18, Number.isFinite(widthMeters) ? widthMeters : 8));
}

function sampleCubic(p0: Point, p1: Point, p2: Point, p3: Point, steps: number): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0];
    const y = mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1];
    out.push({ x, y });
  }
  return out;
}

function sampleVectorPath(path: VectorPath): Point2D[] {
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
      pts.push(...sampleCubic(seg.from, seg.control1, seg.control2, seg.to, 4));
    }
  }
  return pts;
}

class ImportedGraphBuilder {
  readonly nodes: RoadNode[] = [];
  readonly edges: RoadEdge[] = [];
  private readonly edgeKeys = new Map<string, number>();

  addNode(
    x: number,
    y: number,
    flags?: { isGate?: boolean; isCenter?: boolean },
    mergeMeters = 1.5,
    excludeNodeId?: number
  ): number {
    let best: RoadNode | null = null;
    let bestD = mergeMeters;
    for (const existing of this.nodes) {
      if (existing.id === excludeNodeId) continue;
      const d = Math.hypot(existing.x - x, existing.y - y);
      if (d <= bestD) {
        bestD = d;
        best = existing;
      }
    }
    if (best) {
      if (flags?.isGate) best.isGate = true;
      if (flags?.isCenter) best.isCenter = true;
      return best.id;
    }
    const id = this.nodes.length;
    this.nodes.push({ id, x, y, ...flags });
    return id;
  }

  addEdge(a: number, b: number, widthMeters: number): void {
    if (a === b) return;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}:${hi}`;
    const width = clampRoadWidth(widthMeters);
    const existingIdx = this.edgeKeys.get(key);
    if (existingIdx !== undefined) {
      const existing = this.edges[existingIdx];
      if (width > existing.widthMeters) {
        existing.widthMeters = width;
        existing.kind = classifyRoadWidth(width);
      }
      return;
    }
    const na = this.nodes[lo];
    const nb = this.nodes[hi];
    const len = Math.hypot(na.x - nb.x, na.y - nb.y);
    if (len < 0.25) return;
    const id = this.edges.length;
    this.edgeKeys.set(key, id);
    this.edges.push({
      id,
      a: lo,
      b: hi,
      kind: classifyRoadWidth(width),
      widthMeters: width,
      lengthMeters: len
    });
  }

  addPolyline(points: readonly Point2D[], widthMeters: number, mergeMeters = 1.5): void {
    if (points.length < 2) return;
    let prev = this.addNode(points[0].x, points[0].y, undefined, mergeMeters);
    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      const prevNode = this.nodes[prev];
      const segLen = Math.hypot(p.x - prevNode.x, p.y - prevNode.y);
      if (segLen < 0.25) continue;
      // Avoid collapsing a short segment (>= 0.25m, < mergeMeters) onto its own start node.
      const effectiveMerge = Math.min(mergeMeters, segLen * 0.45);
      const curr = this.addNode(p.x, p.y, undefined, effectiveMerge, prev);
      if (curr !== prev) {
        this.addEdge(prev, curr, widthMeters);
        prev = curr;
      }
    }
  }

  /** Splits road edges where another road node touches the interior of a segment (T-junctions). */
  splitEdgesAtTJunctions(toleranceMeters = 0.8): void {
    const originalEdges = this.edges.slice();
    this.edges.length = 0;
    this.edgeKeys.clear();

    for (const edge of originalEdges) {
      const a = this.nodes[edge.a];
      const b = this.nodes[edge.b];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-6) continue;

      const minX = Math.min(a.x, b.x) - toleranceMeters;
      const maxX = Math.max(a.x, b.x) + toleranceMeters;
      const minY = Math.min(a.y, b.y) - toleranceMeters;
      const maxY = Math.max(a.y, b.y) + toleranceMeters;

      const splits: Array<{ nodeId: number; t: number }> = [];
      for (const n of this.nodes) {
        if (n.id === edge.a || n.id === edge.b) continue;
        if (n.x < minX || n.x > maxX || n.y < minY || n.y > maxY) continue;
        const t = ((n.x - a.x) * dx + (n.y - a.y) * dy) / lenSq;
        if (t <= 0.01 || t >= 0.99) continue;
        const px = a.x + dx * t;
        const py = a.y + dy * t;
        if (Math.hypot(n.x - px, n.y - py) <= toleranceMeters) {
          splits.push({ nodeId: n.id, t });
        }
      }

      if (splits.length === 0) {
        this.addEdge(edge.a, edge.b, edge.widthMeters);
      } else {
        splits.sort((u, v) => u.t - v.t);
        let prev = edge.a;
        for (const s of splits) {
          if (s.nodeId !== prev) {
            this.addEdge(prev, s.nodeId, edge.widthMeters);
            prev = s.nodeId;
          }
        }
        if (prev !== edge.b) {
          this.addEdge(prev, edge.b, edge.widthMeters);
        }
      }
    }
  }
}

function addFabricLinesToGraph(
  gb: ImportedGraphBuilder,
  origin: Point,
  lines: VectorFabricLines,
  mergeMeters: number
): void {
  const count = lines.offsets.length;
  for (let i = 0; i < count; i++) {
    const start = lines.offsets[i];
    const end = i + 1 < count ? lines.offsets[i + 1] : lines.coords.length / 2;
    if (end - start < 2) continue;
    const width = lines.widths[i] ?? 5;
    const pts: Point2D[] = [];
    for (let p = start; p < end; p++) {
      pts.push({
        x: origin[0] + lines.coords[p * 2] * 0.01,
        y: origin[1] + lines.coords[p * 2 + 1] * 0.01
      });
    }
    gb.addPolyline(pts, width, mergeMeters);
  }
}

function downsampleHouses(rawHouses: Array<{ x: number; y: number; population: number }>): Array<{
  x: number;
  y: number;
  population: number;
}> {
  if (rawHouses.length <= MAX_IMPORTED_HOUSES) return rawHouses;
  const totalPop = rawHouses.reduce((sum, h) => sum + h.population, 0);
  const stride = rawHouses.length / MAX_IMPORTED_HOUSES;
  const sampled: Array<{ x: number; y: number; population: number }> = [];
  for (let i = 0; i < MAX_IMPORTED_HOUSES; i++) {
    const idx = Math.min(rawHouses.length - 1, Math.floor(i * stride));
    sampled.push({ ...rawHouses[idx] });
  }
  const sampledPop = sampled.reduce((sum, h) => sum + h.population, 0) || 1;
  const scale = totalPop / sampledPop;
  for (const h of sampled) {
    h.population = Math.max(1, Math.round(h.population * scale));
  }
  return sampled;
}

function fallbackCircleWall(radiusMeters: number): Point2D[] {
  const sides = 32;
  const pts: Point2D[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    pts.push({ x: Math.cos(a) * radiusMeters, y: Math.sin(a) * radiusMeters });
  }
  return pts;
}

function finalizeImportedLayout(params: {
  rawWall: Point2D[];
  rawGates: Point2D[];
  gb: ImportedGraphBuilder;
  rawHouses: Array<{ x: number; y: number; population: number }>;
  rawShops: Array<{ type: ShopTypeId; x: number; y: number }>;
  sourceFormat: "vector-city" | "city-editor";
  title: string;
  originalFacilities: number;
  fallbackExtentMeters: number;
}): CeImportResult {
  const { rawWall, rawGates, gb, rawHouses, rawShops, sourceFormat, title, originalFacilities, fallbackExtentMeters } =
    params;

  // Compute centroid for centering at (0, 0)
  const anchorPts: Point2D[] =
    rawWall.length >= 3
      ? rawWall
      : gb.nodes.length > 0
        ? gb.nodes.map(n => ({ x: n.x, y: n.y }))
        : rawHouses.map(h => ({ x: h.x, y: h.y }));

  let cx = 0;
  let cy = 0;
  if (anchorPts.length > 0) {
    for (const p of anchorPts) {
      cx += p.x;
      cy += p.y;
    }
    cx /= anchorPts.length;
    cy /= anchorPts.length;
  }

  // CE uses Y-up (north = +Y) while Canvas 2D uses Y-down (north = -Y); flip Y to match CE's view orientation.
  const shift = (p: Point2D): Point2D => ({ x: p.x - cx, y: -(p.y - cy) });

  for (const node of gb.nodes) {
    node.x -= cx;
    node.y = -(node.y - cy);
  }
  for (const edge of gb.edges) {
    const a = gb.nodes[edge.a];
    const b = gb.nodes[edge.b];
    edge.lengthMeters = Math.hypot(a.x - b.x, a.y - b.y);
  }

  const gates = rawGates.map(shift);
  let wallPolygon = rawWall.map(shift);

  // Determine bounding radius
  let maxR = 80;
  for (const p of wallPolygon) maxR = Math.max(maxR, Math.hypot(p.x, p.y));
  for (const n of gb.nodes) maxR = Math.max(maxR, Math.hypot(n.x, n.y));
  for (const h of rawHouses) maxR = Math.max(maxR, Math.hypot(h.x - cx, h.y - cy));
  const radiusMeters = Math.max(120, Math.min(Math.max(fallbackExtentMeters * 0.65, maxR * 1.05), maxR * 1.15));

  if (wallPolygon.length < 3) {
    wallPolygon = fallbackCircleWall(radiusMeters * 0.95);
  }

  // Ensure at least one road node exists so coverage and simulation never crash
  if (gb.nodes.length === 0) {
    const c = gb.addNode(0, 0, { isCenter: true }, 1);
    const e = gb.addNode(radiusMeters * 0.6, 0, { isGate: true }, 1);
    gb.addEdge(c, e, 10);
  }

  // Ensure at least one gate node exists for supply carts
  if (!gb.nodes.some(n => n.isGate)) {
    let farthest = gb.nodes[0];
    let bestR = -1;
    for (const n of gb.nodes) {
      const r = Math.hypot(n.x, n.y);
      if (r > bestR) {
        bestR = r;
        farthest = n;
      }
    }
    farthest.isGate = true;
    gates.push({ x: farthest.x, y: farthest.y });
  }

  const tempLayout: CityLayout = {
    preset: "circle",
    seed: 0,
    radiusMeters,
    wallPolygon,
    gates,
    nodes: gb.nodes,
    edges: gb.edges,
    houses: [],
    totalPopulation: 0
  };

  const sampledHouses = downsampleHouses(rawHouses);
  const houses: HouseDot[] = sampledHouses.map((h, idx) => {
    const pt = shift(h);
    const nearest = findNearestRoadNode(tempLayout, pt, false) ?? gb.nodes[0];
    return {
      id: idx,
      x: pt.x,
      y: pt.y,
      population: Math.max(1, Math.round(h.population)),
      roadNodeId: nearest.id,
      accessDistanceMeters: Math.hypot(pt.x - nearest.x, pt.y - nearest.y)
    };
  });

  const totalPopulation = houses.reduce((sum, h) => sum + h.population, 0);
  tempLayout.houses = houses;
  tempLayout.totalPopulation = totalPopulation;

  const shops: ShopDot[] = rawShops.map((s, idx) => {
    const pt = shift(s);
    const nearest = findNearestRoadNode(tempLayout, pt, false) ?? gb.nodes[0];
    return {
      id: idx + 1,
      type: s.type,
      x: pt.x,
      y: pt.y,
      roadNodeId: nearest.id
    };
  });

  return {
    layout: tempLayout,
    shops,
    originOffset: { x: cx, y: cy },
    summary: {
      sourceFormat,
      title,
      originalHouses: rawHouses.length,
      importedHouses: houses.length,
      originalFacilities,
      importedShops: shops.length,
      roadNodes: gb.nodes.length,
      roadEdges: gb.edges.length
    }
  };
}

/**
 * The ids of the placements a compound houses people in (its camp barracks, tents, huts and corrals; plan
 * docs/plan/ce-meshless-burg-group-generation.md §6.3 1): dwellings, not shops, so neither imported as a shop nor
 * reported as unmapped.
 */
export function ceCompoundHousingIds(doc: VectorCityDocument): ReadonlySet<string> {
  return new Set((doc.urban?.compound?.entries ?? []).map(e => e.id));
}

/** Where a compound's structure stands: its placement, feature entrance, inn or religious house. */
function compoundStructurePoint(doc: VectorCityDocument, id: string): Point2D | null {
  const placement = doc.placements[id];
  if (placement) return { x: placement.position[0], y: placement.position[1] };
  const env = doc.environment;
  const feature = env?.features[id];
  if (feature) return { x: feature.entrance[0], y: feature.entrance[1] };
  const inn = env?.inns?.find(i => i.id === id);
  if (inn) return polygonCentroid2D(inn.footprint);
  const monastery = env?.monasteries?.[id];
  return monastery ? polygonCentroid2D(monastery.precinct) : null;
}

/**
 * The resident dots of a compound's core (plan §6.3 1, D6): `round(coreHousedPopulation / 5)` dots of five, at least
 * one, shared among its structures by the people each houses (largest remainder), every structure that houses anyone
 * given one where there are dots enough. The simulator's people then match the core's to within two.
 */
export function compoundResidentDots(doc: VectorCityDocument): Array<{ x: number; y: number; population: number }> {
  const core = doc.urban?.report?.coreHousedPopulation ?? 0;
  const entries = (doc.urban?.compound?.entries ?? [])
    .map(e => ({ housed: e.housed, point: e.housed > 0 ? compoundStructurePoint(doc, e.id) : null }))
    .filter((e): e is { housed: number; point: Point2D } => e.point !== null);
  const housed = entries.reduce((n, e) => n + e.housed, 0);
  if (core <= 0 || housed <= 0) return [];
  const total = Math.max(1, Math.round(core / PEOPLE_PER_DWELLING));
  const quotas = entries.map(e => (total * e.housed) / housed);
  const counts = quotas.map(Math.floor);
  const order = quotas.map((_, i) => i).sort((a, b) => quotas[b] - counts[b] - (quotas[a] - counts[a]) || a - b);
  for (let k = 0, left = total - counts.reduce((n, c) => n + c, 0); k < left; k++) counts[order[k]] += 1;
  if (total >= entries.length) {
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] > 0) continue;
      let donor = -1;
      for (let j = 0; j < counts.length; j++)
        if (counts[j] > 1 && (donor < 0 || counts[j] - quotas[j] > counts[donor] - quotas[donor])) donor = j;
      if (donor < 0) break;
      counts[donor] -= 1;
      counts[i] = 1;
    }
  }
  return entries.flatMap((e, i) =>
    Array.from({ length: counts[i] }, () => ({ x: e.point.x, y: e.point.y, population: PEOPLE_PER_DWELLING }))
  );
}

/** A trading post's stockade buildings that serve as shops, by their piece's part (`…:piece:<n>:<part>`). */
const STOCKADE_PART_SHOPS: Readonly<Record<string, ShopTypeId>> = {
  factor: "market",
  store: "warehouse",
  smithy: "smithy",
  cooperage: "craft"
};

export function importVectorCityDocument(doc: VectorCityDocument): CeImportResult {
  const gb = new ImportedGraphBuilder();
  const nodeIdMap = new Map<string, number>();

  // 1. Gates and road connection nodes
  const gateNodeIds = new Set<string>();
  const rawGates: Point2D[] = [];
  for (const gate of Object.values(doc.connections.gates)) {
    if (gate.kind !== "passage") continue;
    gateNodeIds.add(gate.nodeId);
    const node = doc.connections.nodes[gate.nodeId];
    if (node) rawGates.push({ x: node.position[0], y: node.position[1] });
  }

  const roadConnectionNodeIds = new Set<string>();
  for (const edge of Object.values(doc.connections.edges)) {
    roadConnectionNodeIds.add(edge.fromNodeId);
    roadConnectionNodeIds.add(edge.toNodeId);
  }

  for (const node of Object.values(doc.connections.nodes)) {
    // Skip non-road nodes such as river water gates so adjacent riverbank streets never snap across water
    if (roadConnectionNodeIds.size > 0 && !roadConnectionNodeIds.has(node.id)) continue;
    const id = gb.addNode(
      node.position[0],
      node.position[1],
      gateNodeIds.has(node.id) ? { isGate: true } : undefined,
      0.5
    );
    nodeIdMap.set(node.id, id);
  }

  // Import actual geometry of road paths so bends, curves, and L-shaped access lanes are preserved.
  const importedRoadPathIds = new Set<string>();
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "road") continue;
    const pts = sampleVectorPath(path);
    if (pts.length < 2) continue;
    if (path.source.kind === "preset") pts.push(pts[0]);
    gb.addPolyline(pts, path.width.leftMeters + path.width.rightMeters, 1.5);
    importedRoadPathIds.add(path.id);
  }

  // Fallback for connection edges whose road path is missing from doc.paths
  for (const edge of Object.values(doc.connections.edges)) {
    if (importedRoadPathIds.has(edge.pathId)) continue;
    const a = nodeIdMap.get(edge.fromNodeId);
    const b = nodeIdMap.get(edge.toNodeId);
    if (a === undefined || b === undefined) continue;
    const path = doc.paths[edge.pathId];
    const width = path ? path.width.leftMeters + path.width.rightMeters : 8;
    gb.addEdge(a, b, width);
  }

  // 2. Fabric streets and lanes (if present)
  if (doc.fabric) {
    for (const district of Object.values(doc.fabric.districts)) {
      addFabricLinesToGraph(gb, district.origin, district.streets, 1.5);
    }
    for (const cell of Object.values(doc.fabric.cells)) {
      addFabricLinesToGraph(gb, cell.origin, cell.lanes, 1.5);
    }
  }

  gb.splitEdgesAtTJunctions(0.8);

  // 3. Outer wall circuit polygon
  let rawWall: Point2D[] = [];
  const circuits = Object.values(doc.connections.circuits);
  const outerCircuit = circuits.find(c => !c.parentCircuitId) ?? circuits[0];
  if (outerCircuit && doc.paths[outerCircuit.pathId]) {
    rawWall = sampleVectorPath(doc.paths[outerCircuit.pathId]);
  } else {
    const wallPath = Object.values(doc.paths).find(p => p.role === "wall");
    if (wallPath) rawWall = sampleVectorPath(wallPath);
  }

  // 4. Houses from fabric cells + housing placements
  const rawHouses: Array<{ x: number; y: number; population: number }> = [];
  if (doc.fabric) {
    for (const cell of Object.values(doc.fabric.cells)) {
      const detached = new Set(cell.detached);
      const { offsets, coords, dwellings } = cell.houses;
      for (let i = 0; i < offsets.length; i++) {
        if (detached.has(i)) continue;
        const start = offsets[i];
        const end = i + 1 < offsets.length ? offsets[i + 1] : coords.length / 2;
        if (end <= start) continue;
        let sx = 0;
        let sy = 0;
        for (let p = start; p < end; p++) {
          sx += coords[p * 2] * 0.01;
          sy += coords[p * 2 + 1] * 0.01;
        }
        const count = end - start;
        const dw = dwellings[i] ?? 1;
        rawHouses.push({
          x: cell.origin[0] + sx / count,
          y: cell.origin[1] + sy / count,
          population: Math.max(1, dw * PEOPLE_PER_DWELLING)
        });
      }
    }
  }

  // 5. Placements -> housing or shops
  const rawShops: Array<{ type: ShopTypeId; x: number; y: number }> = [];
  let originalFacilities = 0;
  const compoundHousing = ceCompoundHousingIds(doc);
  rawHouses.push(...compoundResidentDots(doc));
  for (const placement of Object.values(doc.placements)) {
    if (compoundHousing.has(placement.id)) continue;
    const kind = placement.building?.kind ?? placement.display?.kind;
    if (kind === "housing") {
      const dw = placement.building?.dwellings ?? placement.display?.dwellings ?? 1;
      rawHouses.push({
        x: placement.position[0],
        y: placement.position[1],
        population: Math.max(1, dw * PEOPLE_PER_DWELLING)
      });
      continue;
    }
    if (placement.building?.annexOf) continue;
    if (placement.id === "civic:plaza-guildhall") {
      originalFacilities += 1;
      pushShopUnique(rawShops, "guild", placement.position[0], placement.position[1], 12);
      continue;
    }
    if (kind === "facility" || kind === "landmark") {
      originalFacilities += 1;
      const mapped = mapCeFacilityToShopType({
        pool: placement.building?.pool,
        label: placement.building?.label ?? placement.display?.note,
        modelId: placement.modelId,
        id: placement.id
      });
      if (mapped) {
        pushShopUnique(rawShops, mapped, placement.position[0], placement.position[1]);
      }
    }
  }

  // 6. Urban water points (wells, public basins, cisterns, springs) and park wards
  for (const wp of doc.urban?.wells ?? []) {
    if (wp.use === "service" && wp.kind === "pond") continue;
    originalFacilities += 1;
    pushShopUnique(rawShops, "well", wp.center[0], wp.center[1], 10);
  }
  for (const park of doc.urban?.parks ?? []) {
    const pt = polygonCentroid2D(park.lawns[0] ?? []);
    if (pt) {
      originalFacilities += 1;
      pushShopUnique(rawShops, "park", pt.x, pt.y, 18);
    }
  }

  // 7. Environment features, monasteries, guilds, inns, commerce, watermills, windmills
  const env = doc.environment;
  if (env) {
    for (const feat of Object.values(env.features ?? {})) {
      const pt = polygonCentroid2D(feat.boundary.outer);
      if (!pt) continue;
      if (feat.kind === "market") {
        originalFacilities += 1;
        pushShopUnique(rawShops, "market", pt.x, pt.y, 20);
      } else if (feat.kind === "temple") {
        originalFacilities += 1;
        pushShopUnique(rawShops, "church", pt.x, pt.y, 28);
      } else if (feat.kind === "park") {
        originalFacilities += 1;
        pushShopUnique(rawShops, "park", pt.x, pt.y, 20);
      } else if (feat.kind === "stockade") {
        for (const piece of feat.pieces) {
          const type = STOCKADE_PART_SHOPS[piece.id.slice(piece.id.lastIndexOf(":") + 1)];
          const at = type && polygonCentroid2D(piece.polygon.outer);
          if (!at) continue;
          originalFacilities += 1;
          pushShopUnique(rawShops, type, at.x, at.y);
        }
      }
    }

    for (const park of env.landscape?.parks ?? []) {
      const pt = polygonCentroid2D(park.lawns[0]?.outer ?? []);
      if (pt) {
        originalFacilities += 1;
        pushShopUnique(rawShops, "park", pt.x, pt.y, 20);
      }
    }

    for (const mon of Object.values(env.monasteries ?? {})) {
      const pt = polygonCentroid2D(mon.precinct);
      if (pt) {
        originalFacilities += 1;
        pushShopUnique(rawShops, "church", pt.x, pt.y, 20);
      }
    }

    for (const hall of env.guilds?.halls ?? []) {
      const pt = polygonCentroid2D(hall.footprint);
      if (pt) {
        originalFacilities += 1;
        pushShopUnique(rawShops, "guild", pt.x, pt.y, 12);
      }
    }
    for (const yard of env.guilds?.yards ?? []) {
      const pt = polygonCentroid2D(yard.polygon);
      if (pt) {
        originalFacilities += 1;
        const type: ShopTypeId = yard.kind === "smithyYard" ? "smithy" : "kiln";
        pushShopUnique(rawShops, type, pt.x, pt.y, 12);
      }
    }

    for (const inn of env.inns ?? []) {
      const pt = polygonCentroid2D(inn.footprint);
      if (pt) {
        originalFacilities += 1;
        pushShopUnique(rawShops, "tavern", pt.x, pt.y, 12);
      }
    }

    for (const yard of env.commerce?.yards ?? []) {
      const pt = polygonCentroid2D(yard.polygon);
      if (pt) {
        originalFacilities += 1;
        const type: ShopTypeId = yard.form === "granary" ? "warehouse" : "market";
        pushShopUnique(rawShops, type, pt.x, pt.y, 15);
      }
    }
    for (const wh of env.commerce?.warehouses ?? []) {
      const pt = polygonCentroid2D(wh.footprint);
      if (pt) {
        originalFacilities += 1;
        pushShopUnique(rawShops, "warehouse", pt.x, pt.y, 12);
      }
    }

    for (const wm of env.watermills ?? []) {
      const pt = polygonCentroid2D(wm.millhousePolygon) ?? { x: wm.wheel.center[0], y: wm.wheel.center[1] };
      originalFacilities += 1;
      const type: ShopTypeId = wm.kind === "forge" ? "smithy" : "mill";
      pushShopUnique(rawShops, type, pt.x, pt.y, 10);
    }

    for (const wind of env.landmarks?.windmills ?? []) {
      originalFacilities += 1;
      pushShopUnique(rawShops, "mill", wind.center[0], wind.center[1], 10);
    }
  }

  const title = doc.site?.descriptor?.burg.name ?? `CE Vector (${doc.recipe.seed})`;
  return finalizeImportedLayout({
    rawWall,
    rawGates,
    gb,
    rawHouses,
    rawShops,
    sourceFormat: "vector-city",
    title,
    originalFacilities,
    fallbackExtentMeters: doc.frame.extentMeters
  });
}

function isEdgeFeatureGroup(g: CityDocument["featureGroups"][number]): g is EdgeFeatureGroup {
  return g.kind === "road" || g.kind === "wall" || g.kind === "plank";
}

export function importMeshCityDocument(doc: CityDocument): CeImportResult {
  const gb = new ImportedGraphBuilder();
  const rawWall: Point2D[] = [];
  const rawGates: Point2D[] = [];

  for (const gate of doc.gates ?? []) {
    const vertex = doc.mesh.vertices[gate.vertexId];
    if (!vertex) continue;
    const [gx, gy] = vertex.point;
    rawGates.push({ x: gx, y: gy });
    gb.addNode(gx, gy, { isGate: true }, 10);
  }

  for (const group of doc.featureGroups ?? []) {
    if (!isEdgeFeatureGroup(group)) continue;
    if (group.kind === "road") {
      const width = group.style?.widthMeters ?? 8;
      for (const seg of group.segments) {
        const edge = doc.mesh.edges[seg.edgeId];
        if (!edge) continue;
        const va = doc.mesh.vertices[seg.forward ? edge.a : edge.b];
        const vb = doc.mesh.vertices[seg.forward ? edge.b : edge.a];
        if (!va || !vb) continue;
        const na = gb.addNode(va.point[0], va.point[1], undefined, 10);
        const nb = gb.addNode(vb.point[0], vb.point[1], undefined, 10);
        gb.addEdge(na, nb, width);
      }
    } else if (group.kind === "wall" && rawWall.length === 0) {
      for (const seg of group.segments) {
        const edge = doc.mesh.edges[seg.edgeId];
        if (!edge) continue;
        const va = doc.mesh.vertices[seg.forward ? edge.a : edge.b];
        if (va) rawWall.push({ x: va.point[0], y: va.point[1] });
      }
    }
  }

  // Houses from residential faces
  const rawHouses: Array<{ x: number; y: number; population: number }> = [];
  const targetPop =
    doc.populationPlan?.settings.targetPopulation ?? doc.fabric?.generation?.settings.population?.targetPopulation;
  const residentialWards = new Set<WardKind>(["merchant", "craftsmen", "patriciate"]);
  for (const face of Object.values(doc.mesh.faces)) {
    if (face.properties.water !== "land" || !face.properties.buildable) continue;
    if (face.properties.ward && !residentialWards.has(face.properties.ward)) continue;
    let px: number;
    let py: number;
    if (face.site) {
      px = face.site[0];
      py = face.site[1];
    } else {
      let sx = 0;
      let sy = 0;
      let count = 0;
      for (const ref of face.boundary) {
        const edge = doc.mesh.edges[ref.edgeId];
        const v = edge ? doc.mesh.vertices[ref.forward ? edge.a : edge.b] : undefined;
        if (v) {
          sx += v.point[0];
          sy += v.point[1];
          count++;
        }
      }
      if (count === 0) continue;
      px = sx / count;
      py = sy / count;
    }
    rawHouses.push({ x: px, y: py, population: 12 });
  }

  if (targetPop && targetPop > 0 && rawHouses.length > 0) {
    const perHouse = Math.max(1, targetPop / rawHouses.length);
    for (const h of rawHouses) h.population = perHouse;
  }

  // Shops from landmarks & markets
  const rawShops: Array<{ type: ShopTypeId; x: number; y: number }> = [];
  let originalFacilities = 0;
  for (const lm of doc.landmarks ?? []) {
    originalFacilities += 1;
    const mapped = mapCeFacilityToShopType({ id: lm.id, label: lm.assetId, modelId: lm.assetId });
    if (mapped) rawShops.push({ type: mapped, x: lm.position[0], y: lm.position[1] });
  }
  for (const m of doc.markets ?? []) {
    originalFacilities += 1;
    if (m.boundary.length === 0) continue;
    let sx = 0;
    let sy = 0;
    for (const [x, y] of m.boundary) {
      sx += x;
      sy += y;
    }
    rawShops.push({ type: "market", x: sx / m.boundary.length, y: sy / m.boundary.length });
  }

  const title = doc.fabric?.generation?.settings.descriptor?.burg.name ?? `CE City (${doc.generationSeed ?? "mesh"})`;
  return finalizeImportedLayout({
    rawWall,
    rawGates,
    gb,
    rawHouses,
    rawShops,
    sourceFormat: "city-editor",
    title,
    originalFacilities,
    fallbackExtentMeters: doc.frame.extentMeters
  });
}

export function importCeDocument(doc: EditorDocument): CeImportResult {
  if (doc.format === "fmg-vector-city") {
    return importVectorCityDocument(doc);
  }
  return importMeshCityDocument(doc);
}

export function parseAndImportCeJson(jsonText: string): CeImportResult | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<EditorDocument> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.format === "fmg-vector-city") {
      return importVectorCityDocument(parsed as VectorCityDocument);
    }
    if (parsed.format === "fmg-city-editor") {
      return importMeshCityDocument(parsed as CityDocument);
    }
    return null;
  } catch {
    return null;
  }
}

/** Shared on-demand coverage evaluation for CE manual placement / diagnostics without slowing generation. */
export function evaluateCeDocumentCoverage(
  doc: EditorDocument,
  shopSpecs: Record<ShopTypeId, ShopSpec> = SHOP_SPECS
): { imported: CeImportResult; coverage: CoverageReport } {
  const imported = importCeDocument(doc);
  const coverage = evaluateCoverage(imported.layout, imported.shops, shopSpecs);
  return { imported, coverage };
}
