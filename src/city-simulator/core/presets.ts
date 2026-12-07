import {
  type CityLayout,
  type HouseDot,
  type Point2D,
  type RoadEdge,
  type RoadKind,
  type RoadNode,
  SHOP_SPECS,
  type ShopDot,
  type ShopTypeId,
  type WallPreset
} from "./types";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pointInPolygon(pt: Point2D, poly: readonly Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function minDistanceToPolygonEdges(pt: Point2D, poly: readonly Point2D[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq)) : 0;
    const d = Math.hypot(pt.x - (a.x + dx * t), pt.y - (a.y + dy * t));
    if (d < best) best = d;
  }
  return best;
}

function buildWallPolygon(preset: WallPreset, radiusMeters: number): { wall: Point2D[]; gates: Point2D[] } {
  if (preset === "circle") {
    const sides = 36;
    const wall: Point2D[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      wall.push({ x: Math.cos(a) * radiusMeters, y: Math.sin(a) * radiusMeters });
    }
    const gates = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5].map(a => ({
      x: Math.cos(a) * radiusMeters,
      y: Math.sin(a) * radiusMeters
    }));
    return { wall, gates };
  }

  if (preset === "square") {
    const half = radiusMeters * 0.9;
    const wall: Point2D[] = [
      { x: -half, y: -half },
      { x: half, y: -half },
      { x: half, y: half },
      { x: -half, y: half }
    ];
    const gates: Point2D[] = [
      { x: 0, y: -half },
      { x: half, y: 0 },
      { x: 0, y: half },
      { x: -half, y: 0 }
    ];
    return { wall, gates };
  }

  // Star fortress (6-pointed bastioned outline)
  const points = 6;
  const outer = radiusMeters * 1.05;
  const inner = radiusMeters * 0.72;
  const wall: Point2D[] = [];
  const gates: Point2D[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? outer : inner;
    const pt = { x: Math.cos(a) * r, y: Math.sin(a) * r };
    wall.push(pt);
    if (i % 2 === 1 && (i === 1 || i === 5 || i === 9)) {
      gates.push(pt);
    }
  }
  return { wall, gates };
}

class GraphBuilder {
  readonly nodes: RoadNode[] = [];
  readonly edges: RoadEdge[] = [];
  private readonly edgeKeys = new Set<string>();

  addNode(x: number, y: number, flags?: { isGate?: boolean; isCenter?: boolean }, mergeMeters = 10): number {
    for (const existing of this.nodes) {
      if (Math.hypot(existing.x - x, existing.y - y) <= mergeMeters) {
        if (flags?.isGate) existing.isGate = true;
        if (flags?.isCenter) existing.isCenter = true;
        return existing.id;
      }
    }
    const id = this.nodes.length;
    this.nodes.push({ id, x, y, ...flags });
    return id;
  }

  addEdge(a: number, b: number, kind: RoadKind): void {
    if (a === b) return;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}:${hi}`;
    if (this.edgeKeys.has(key)) {
      // Upgrade road kind if a wider road overlaps
      const existing = this.edges.find(e => (e.a === lo && e.b === hi) || (e.a === hi && e.b === lo));
      if (existing) {
        const width = widthForKind(kind);
        if (width > existing.widthMeters) {
          existing.kind = kind;
          existing.widthMeters = width;
        }
      }
      return;
    }
    this.edgeKeys.add(key);
    const na = this.nodes[lo];
    const nb = this.nodes[hi];
    this.edges.push({
      id: this.edges.length,
      a: lo,
      b: hi,
      kind,
      widthMeters: widthForKind(kind),
      lengthMeters: dist(na, nb)
    });
  }
}

function widthForKind(kind: RoadKind): number {
  if (kind === "arterial") return 14;
  if (kind === "street") return 9;
  return 6;
}

function buildRadialRoadGraph(
  radiusMeters: number,
  ringCount: number,
  spokes: number,
  arterialSpokes: ReadonlySet<number>,
  wall: readonly Point2D[],
  gates: readonly Point2D[]
): { nodes: RoadNode[]; edges: RoadEdge[] } {
  const gb = new GraphBuilder();
  const centerId = gb.addNode(0, 0, { isCenter: true });
  const rings: number[][] = [];

  for (let r = 1; r <= ringCount; r++) {
    const frac = (r / (ringCount + 0.35)) * 0.92;
    const ringRadius = radiusMeters * frac;
    const ringNodes: number[] = [];
    for (let s = 0; s < spokes; s++) {
      const angle = (s / spokes) * Math.PI * 2;
      const pt = { x: Math.cos(angle) * ringRadius, y: Math.sin(angle) * ringRadius };
      if (!pointInPolygon(pt, wall) || minDistanceToPolygonEdges(pt, wall) < 18) {
        ringNodes.push(-1);
        continue;
      }
      const id = gb.addNode(pt.x, pt.y);
      ringNodes.push(id);
    }
    rings.push(ringNodes);
  }

  // Connect rings
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const kind: RoadKind = r === rings.length - 1 ? "street" : r === 0 ? "street" : "lane";
    for (let s = 0; s < spokes; s++) {
      const a = ring[s];
      const b = ring[(s + 1) % spokes];
      if (a !== -1 && b !== -1) gb.addEdge(a, b, kind);
    }
  }

  // Connect spokes
  for (let s = 0; s < spokes; s++) {
    const kind: RoadKind = arterialSpokes.has(s) ? "arterial" : "lane";
    let prev = centerId;
    for (let r = 0; r < rings.length; r++) {
      const curr = rings[r][s];
      if (curr === -1) continue;
      gb.addEdge(prev, curr, kind);
      prev = curr;
    }
  }

  // Connect gates to nearest node
  for (const gate of gates) {
    const gateId = gb.addNode(gate.x, gate.y, { isGate: true }, 6);
    let nearestId = centerId;
    let bestD = Number.POSITIVE_INFINITY;
    for (const node of gb.nodes) {
      if (node.id === gateId) continue;
      const d = dist(gate, node);
      if (d < bestD) {
        bestD = d;
        nearestId = node.id;
      }
    }
    gb.addEdge(gateId, nearestId, "arterial");
  }

  return { nodes: gb.nodes, edges: gb.edges };
}

function buildSquareRoadGraph(
  radiusMeters: number,
  gates: readonly Point2D[]
): { nodes: RoadNode[]; edges: RoadEdge[] } {
  const gb = new GraphBuilder();
  const half = radiusMeters * 0.9;
  const margin = 24;
  const gridRadius = half - margin;
  const steps = 6; // 7x7 intersections
  const grid: number[][] = [];

  for (let gy = 0; gy <= steps; gy++) {
    const row: number[] = [];
    for (let gx = 0; gx <= steps; gx++) {
      const x = -gridRadius + (gx / steps) * gridRadius * 2;
      const y = -gridRadius + (gy / steps) * gridRadius * 2;
      const isCenter = gx === steps / 2 && gy === steps / 2;
      row.push(gb.addNode(x, y, isCenter ? { isCenter: true } : undefined));
    }
    grid.push(row);
  }

  const mid = steps / 2;
  for (let gy = 0; gy <= steps; gy++) {
    for (let gx = 0; gx <= steps; gx++) {
      const id = grid[gy][gx];
      if (gx < steps) {
        const kind: RoadKind = gy === mid ? "arterial" : gy === 0 || gy === steps ? "street" : "lane";
        gb.addEdge(id, grid[gy][gx + 1], kind);
      }
      if (gy < steps) {
        const kind: RoadKind = gx === mid ? "arterial" : gx === 0 || gx === steps ? "street" : "lane";
        gb.addEdge(id, grid[gy + 1][gx], kind);
      }
    }
  }

  // Connect gates to mid-edge nodes
  for (const gate of gates) {
    const gateId = gb.addNode(gate.x, gate.y, { isGate: true }, 6);
    let nearestId = grid[mid][mid];
    let bestD = Number.POSITIVE_INFINITY;
    for (const node of gb.nodes) {
      if (node.id === gateId) continue;
      const d = dist(gate, node);
      if (d < bestD) {
        bestD = d;
        nearestId = node.id;
      }
    }
    gb.addEdge(gateId, nearestId, "arterial");
  }

  return { nodes: gb.nodes, edges: gb.edges };
}

function generateHouses(
  wall: readonly Point2D[],
  nodes: readonly RoadNode[],
  edges: readonly RoadEdge[],
  radiusMeters: number,
  seed: number
): HouseDot[] {
  const rand = mulberry32(seed ^ 0x9e3779b9);
  const houses: HouseDot[] = [];
  const spacing = Math.max(22, radiusMeters / 13.5);
  const minRoadClearance = 10;
  const maxRoadReach = 46;

  for (let y = -radiusMeters; y <= radiusMeters; y += spacing) {
    for (let x = -radiusMeters; x <= radiusMeters; x += spacing) {
      const px = x + (rand() - 0.5) * spacing * 0.65;
      const py = y + (rand() - 0.5) * spacing * 0.65;
      const pt = { x: px, y: py };
      if (!pointInPolygon(pt, wall)) continue;
      if (minDistanceToPolygonEdges(pt, wall) < 16) continue;

      // Keep clear of road centerlines
      let minEdgeDist = Number.POSITIVE_INFINITY;
      for (const edge of edges) {
        const a = nodes[edge.a];
        const b = nodes[edge.b];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const lenSq = dx * dx + dy * dy;
        const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq)) : 0;
        const d = Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t)) - edge.widthMeters * 0.5;
        if (d < minEdgeDist) minEdgeDist = d;
      }
      if (minEdgeDist < minRoadClearance * 0.5 || minEdgeDist > maxRoadReach) continue;

      // Snap access to nearest road node
      let nearestNodeId = 0;
      let bestNodeDist = Number.POSITIVE_INFINITY;
      for (const node of nodes) {
        if (node.isGate) continue;
        const d = dist(pt, node);
        if (d < bestNodeDist) {
          bestNodeDist = d;
          nearestNodeId = node.id;
        }
      }

      const population = 4 + Math.floor(rand() * 4); // 4-7 people per dwelling dot
      houses.push({
        id: houses.length,
        x: px,
        y: py,
        population,
        roadNodeId: nearestNodeId,
        accessDistanceMeters: bestNodeDist
      });
    }
  }

  return houses;
}

export function generateCityLayout(preset: WallPreset, seed = 1, radiusMeters = 320): CityLayout {
  const { wall, gates } = buildWallPolygon(preset, radiusMeters);
  let graph: { nodes: RoadNode[]; edges: RoadEdge[] };

  if (preset === "circle") {
    graph = buildRadialRoadGraph(radiusMeters, 3, 12, new Set([0, 3, 6, 9]), wall, gates);
  } else if (preset === "square") {
    graph = buildSquareRoadGraph(radiusMeters, gates);
  } else {
    graph = buildRadialRoadGraph(radiusMeters, 3, 12, new Set([1, 5, 9]), wall, gates);
  }

  const houses = generateHouses(wall, graph.nodes, graph.edges, radiusMeters, seed);
  const totalPopulation = houses.reduce((sum, h) => sum + h.population, 0);

  return {
    preset,
    seed,
    radiusMeters,
    wallPolygon: wall,
    gates,
    nodes: graph.nodes,
    edges: graph.edges,
    houses,
    totalPopulation
  };
}

export function findNearestRoadNode(layout: CityLayout, pt: Point2D, excludeGates = true): RoadNode | null {
  let best: RoadNode | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const node of layout.nodes) {
    if (excludeGates && node.isGate) continue;
    const d = dist(pt, node);
    if (d < bestD) {
      bestD = d;
      best = node;
    }
  }
  return best;
}

export function findNearestRoadEdge(layout: CityLayout, pt: Point2D, maxDistMeters = 22): RoadEdge | null {
  let best: RoadEdge | null = null;
  let bestD = maxDistMeters;
  for (const edge of layout.edges) {
    const a = layout.nodes[edge.a];
    const b = layout.nodes[edge.b];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq)) : 0;
    const d = Math.hypot(pt.x - (a.x + dx * t), pt.y - (a.y + dy * t));
    if (d < bestD) {
      bestD = d;
      best = edge;
    }
  }
  return best;
}

export function cycleRoadEdgeWidth(edge: RoadEdge): RoadEdge {
  if (edge.kind === "lane") return { ...edge, kind: "street", widthMeters: widthForKind("street") };
  if (edge.kind === "street") return { ...edge, kind: "arterial", widthMeters: widthForKind("arterial") };
  return { ...edge, kind: "lane", widthMeters: widthForKind("lane") };
}

export function cycleRoadEdgeOneWay(edge: RoadEdge): RoadEdge {
  const curr = edge.oneWay ?? 0;
  const next = curr === 0 ? 1 : curr === 1 ? -1 : 0;
  return { ...edge, oneWay: next, closed: false };
}

export function toggleRoadEdgeClosed(edge: RoadEdge): RoadEdge {
  return { ...edge, closed: !edge.closed };
}

/** Places recommended shop counts all clustered near one edge of the city (demonstrates bad spatial coverage). */
export function buildEdgeClusteredShops(layout: CityLayout, startId = 1): ShopDot[] {
  const candidates = layout.nodes.filter(n => !n.isGate).sort((a, b) => a.x + a.y * 0.25 - (b.x + b.y * 0.25));
  const counts = recommendedShopCounts(layout.totalPopulation);
  const shops: ShopDot[] = [];
  let nextId = startId;
  let idx = 0;

  for (const [type, count] of counts) {
    for (let i = 0; i < count; i++) {
      const node = candidates[idx % Math.max(1, Math.min(candidates.length, 8))];
      idx++;
      const jitterAngle = (nextId * 2.39996) % (Math.PI * 2);
      shops.push({
        id: nextId++,
        type,
        x: node.x + Math.cos(jitterAngle) * 11,
        y: node.y + Math.sin(jitterAngle) * 11,
        roadNodeId: node.id
      });
    }
  }
  return shops;
}

/** Places recommended shop counts spread out across the city using farthest-point selection. */
export function buildSpreadShops(layout: CityLayout, startId = 1): ShopDot[] {
  const candidates = layout.nodes.filter(n => !n.isGate);
  const counts = recommendedShopCounts(layout.totalPopulation);
  const shops: ShopDot[] = [];
  let nextId = startId;

  for (const [type, count] of counts) {
    const spec = SHOP_SPECS[type];
    const preferOuter = spec.role === "nuisance" || type === "mill" || type === "warehouse";
    const preferCenter = type === "market" || type === "church" || type === "guild";
    const chosen: RoadNode[] = [];
    for (let i = 0; i < count; i++) {
      let bestNode = candidates[0];
      let bestScore = -1;
      for (const node of candidates) {
        if (preferCenter && i === 0 && node.isCenter) {
          bestNode = node;
          bestScore = Number.POSITIVE_INFINITY;
          break;
        }
        if (preferOuter) {
          // Prefer outer nodes for smoky/smelly nuisance facilities and outskirts mills/warehouses
          const edgeScore = Math.hypot(node.x, node.y);
          const minChosen =
            chosen.length === 0 ? edgeScore : Math.min(...chosen.map(c => dist(node, c))) * 0.7 + edgeScore * 0.3;
          if (minChosen > bestScore) {
            bestScore = minChosen;
            bestNode = node;
          }
          continue;
        }
        const score =
          chosen.length === 0
            ? layout.radiusMeters - Math.hypot(node.x, node.y) * 0.6
            : Math.min(...chosen.map(c => dist(node, c)));
        if (score > bestScore) {
          bestScore = score;
          bestNode = node;
        }
      }
      chosen.push(bestNode);
      const jitterAngle = (nextId * 2.39996) % (Math.PI * 2);
      shops.push({
        id: nextId++,
        type,
        x: bestNode.x + Math.cos(jitterAngle) * 10,
        y: bestNode.y + Math.sin(jitterAngle) * 10,
        roadNodeId: bestNode.id
      });
    }
  }
  return shops;
}

export function recommendedShopCounts(totalPopulation: number): Array<[ShopTypeId, number]> {
  return [
    ["bakery", Math.max(1, Math.ceil(totalPopulation / SHOP_SPECS.bakery.capacityPeople))],
    ["butcher", Math.max(1, Math.ceil(totalPopulation / SHOP_SPECS.butcher.capacityPeople))],
    ["well", Math.max(1, Math.ceil(totalPopulation / SHOP_SPECS.well.capacityPeople))],
    ["market", Math.max(1, Math.ceil(totalPopulation / SHOP_SPECS.market.capacityPeople))],
    ["tavern", Math.max(1, Math.ceil(totalPopulation / SHOP_SPECS.tavern.capacityPeople))],
    ["craft", Math.max(1, Math.ceil(totalPopulation / SHOP_SPECS.craft.capacityPeople))],
    ["church", Math.max(1, Math.ceil(totalPopulation / SHOP_SPECS.church.capacityPeople))],
    ["park", Math.max(1, Math.ceil(totalPopulation / SHOP_SPECS.park.capacityPeople))],
    ["guild", 1],
    ["mill", 1],
    ["warehouse", 1],
    ["smithy", Math.max(1, Math.ceil(totalPopulation / 800))],
    ["tannery", Math.max(1, Math.ceil(totalPopulation / 900))],
    ["kiln", Math.max(1, Math.ceil(totalPopulation / 1200))]
  ];
}
