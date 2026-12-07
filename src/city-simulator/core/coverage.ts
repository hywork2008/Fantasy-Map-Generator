import {
  type CityLayout,
  type CoverageReport,
  type HouseCoverageResult,
  SHOP_SPECS,
  SHOP_TYPE_ORDER,
  type ShopDot,
  type ShopLoadResult,
  type ShopSpec,
  type ShopTypeId,
  type ShopTypeSummary
} from "./types";

export interface ReverseAdjacencyEntry {
  from: number;
  edgeId: number;
  lengthMeters: number;
}

/**
 * Builds reverse directed adjacency respecting `closed` and `oneWay` flags.
 * If travel from `u` to `v` is permitted, `reverseAdj[v]` contains `{ from: u }`.
 */
export function buildReverseAdjacency(layout: CityLayout): ReverseAdjacencyEntry[][] {
  const rev: ReverseAdjacencyEntry[][] = Array.from({ length: layout.nodes.length }, () => []);
  for (const edge of layout.edges) {
    if (edge.closed) continue;
    const dir = edge.oneWay ?? 0;
    // a -> b allowed when dir === 0 or dir === 1
    if (dir === 0 || dir === 1) {
      rev[edge.b].push({ from: edge.a, edgeId: edge.id, lengthMeters: edge.lengthMeters });
    }
    // b -> a allowed when dir === 0 or dir === -1
    if (dir === 0 || dir === -1) {
      rev[edge.a].push({ from: edge.b, edgeId: edge.id, lengthMeters: edge.lengthMeters });
    }
  }
  return rev;
}

/**
 * Single-target Dijkstra over the reverse graph to `targetNodeId`.
 * Returns shortest directed road distance from every node `u` to `targetNodeId`
 * and `nextHop[u]` = the neighbor to step toward `targetNodeId` from `u`.
 */
export function computeShortestPathsToNode(
  nodeCount: number,
  reverseAdj: readonly ReverseAdjacencyEntry[][],
  targetNodeId: number
): { dist: Float32Array; nextHop: Int32Array } {
  const dist = new Float32Array(nodeCount);
  dist.fill(Number.POSITIVE_INFINITY);
  const nextHop = new Int32Array(nodeCount);
  nextHop.fill(-1);
  const visited = new Uint8Array(nodeCount);

  if (targetNodeId < 0 || targetNodeId >= nodeCount) {
    return { dist, nextHop };
  }

  dist[targetNodeId] = 0;
  nextHop[targetNodeId] = targetNodeId;

  // Min-heap storing (distance, nodeId) pairs for O((V + E) log V) shortest paths on large city graphs
  const heapDist: number[] = [0];
  const heapNode: number[] = [targetNodeId];

  const heapPush = (d: number, n: number) => {
    let i = heapDist.length;
    heapDist.push(d);
    heapNode.push(n);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapDist[p] <= d) break;
      heapDist[i] = heapDist[p];
      heapNode[i] = heapNode[p];
      i = p;
    }
    heapDist[i] = d;
    heapNode[i] = n;
  };

  while (heapDist.length > 0) {
    const bestD = heapDist[0];
    const v = heapNode[0];
    const lastD = heapDist.pop()!;
    const lastN = heapNode.pop()!;
    if (heapDist.length > 0) {
      let i = 0;
      const len = heapDist.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let smallest = i;
        if (l < len && heapDist[l] < lastD) smallest = l;
        if (r < len && heapDist[r] < (smallest === i ? lastD : heapDist[smallest])) smallest = r;
        if (smallest === i) break;
        heapDist[i] = heapDist[smallest];
        heapNode[i] = heapNode[smallest];
        i = smallest;
      }
      heapDist[i] = lastD;
      heapNode[i] = lastN;
    }

    if (visited[v]) continue;
    visited[v] = 1;

    for (const incoming of reverseAdj[v]) {
      const nd = bestD + incoming.lengthMeters;
      if (nd < dist[incoming.from]) {
        dist[incoming.from] = nd;
        nextHop[incoming.from] = v;
        heapPush(nd, incoming.from);
      }
    }
  }

  return { dist, nextHop };
}

/** Precomputes next-hop tables for every road node (respecting closed / one-way edges). */
export function computeAllNodeNextHops(layout: CityLayout): Int32Array[] {
  const revAdj = buildReverseAdjacency(layout);
  const nodeCount = layout.nodes.length;
  const tables: Int32Array[] = new Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) {
    tables[i] = computeShortestPathsToNode(nodeCount, revAdj, i).nextHop;
  }
  return tables;
}

export function evaluateCoverage(
  layout: CityLayout,
  shops: readonly ShopDot[],
  shopSpecs: Record<ShopTypeId, ShopSpec> = SHOP_SPECS
): CoverageReport {
  const revAdj = buildReverseAdjacency(layout);
  const nodeCount = layout.nodes.length;
  const nextHopByShopId = new Map<number, Int32Array>();
  const distByShopId = new Map<number, Float32Array>();

  // Cache Dijkstra by roadNodeId so shops sharing a node reuse the same distance table
  const nodePathCache = new Map<number, { dist: Float32Array; nextHop: Int32Array }>();
  for (const shop of shops) {
    let cached = nodePathCache.get(shop.roadNodeId);
    if (!cached) {
      cached = computeShortestPathsToNode(nodeCount, revAdj, shop.roadNodeId);
      nodePathCache.set(shop.roadNodeId, cached);
    }
    distByShopId.set(shop.id, cached.dist);
    nextHopByShopId.set(shop.id, cached.nextHop);
  }

  const houseResults: HouseCoverageResult[] = layout.houses.map(h => ({
    houseId: h.id,
    comfort: 0,
    disamenity: 0,
    assignedShopByType: {},
    distanceByType: {}
  }));

  const remainingCapacity = new Map<number, number>();
  const servedPeopleByShop = new Map<number, number>();
  for (const shop of shops) {
    remainingCapacity.set(shop.id, shopSpecs[shop.type].capacityPeople);
    servedPeopleByShop.set(shop.id, 0);
  }

  // Greedy nearest-first capacity assignment per service shop type
  for (const type of SHOP_TYPE_ORDER) {
    const spec = shopSpecs[type];
    if (spec.role !== "service" || spec.serviceRadiusMeters <= 0 || spec.capacityPeople <= 0) continue;
    const typeShops = shops.filter(s => s.type === type);
    if (typeShops.length === 0) continue;

    interface CandidatePair {
      houseIdx: number;
      shopId: number;
      distance: number;
    }
    const pairs: CandidatePair[] = [];
    for (let hi = 0; hi < layout.houses.length; hi++) {
      const house = layout.houses[hi];
      for (const shop of typeShops) {
        const dTable = distByShopId.get(shop.id);
        if (!dTable) continue;
        const roadDist = dTable[house.roadNodeId];
        if (!Number.isFinite(roadDist)) continue;
        const totalDist = roadDist + house.accessDistanceMeters;
        if (totalDist <= spec.serviceRadiusMeters) {
          pairs.push({ houseIdx: hi, shopId: shop.id, distance: totalDist });
        }
      }
    }

    pairs.sort((a, b) => a.distance - b.distance);

    for (const pair of pairs) {
      const res = houseResults[pair.houseIdx];
      if (res.assignedShopByType[type] !== undefined) continue;
      const housePop = layout.houses[pair.houseIdx].population;
      const rem = remainingCapacity.get(pair.shopId) ?? 0;
      if (rem < housePop) continue;
      res.assignedShopByType[type] = pair.shopId;
      res.distanceByType[type] = pair.distance;
      remainingCapacity.set(pair.shopId, rem - housePop);
      servedPeopleByShop.set(pair.shopId, (servedPeopleByShop.get(pair.shopId) ?? 0) + housePop);
    }
  }

  // Compute comfort score and disamenity per house
  const totalComfortWeight = SHOP_TYPE_ORDER.reduce((sum, t) => sum + shopSpecs[t].comfortWeight, 0) || 1;
  const disamenityShops = shops.filter(s => shopSpecs[s.type].disamenityRadiusMeters > 0);
  const affectedPeopleByType = {} as Record<ShopTypeId, number>;
  for (const type of SHOP_TYPE_ORDER) affectedPeopleByType[type] = 0;

  let comfortWeightedPopulation = 0;
  for (let hi = 0; hi < layout.houses.length; hi++) {
    const house = layout.houses[hi];
    const res = houseResults[hi];

    let score = 0;
    for (const type of SHOP_TYPE_ORDER) {
      const spec = shopSpecs[type];
      if (spec.comfortWeight <= 0) continue;
      const d = res.distanceByType[type];
      if (d !== undefined) {
        const proximityFactor = 0.55 + 0.45 * Math.max(0, 1 - d / Math.max(1, spec.serviceRadiusMeters));
        score += (spec.comfortWeight / totalComfortWeight) * proximityFactor;
      }
    }

    let penalty = 0;
    let affectedTypes: Set<ShopTypeId> | null = null;
    for (const shop of disamenityShops) {
      const spec = shopSpecs[shop.type];
      const euclid = Math.hypot(house.x - shop.x, house.y - shop.y);
      if (euclid < spec.disamenityRadiusMeters) {
        const closeness = 1 - euclid / spec.disamenityRadiusMeters;
        penalty += spec.disamenityPenalty * closeness;
        if (!affectedTypes) affectedTypes = new Set<ShopTypeId>();
        affectedTypes.add(shop.type);
      }
    }
    if (affectedTypes) {
      for (const t of affectedTypes) {
        affectedPeopleByType[t] += house.population;
      }
    }

    res.disamenity = Math.min(0.65, penalty);
    res.comfort = Math.max(0, Math.min(1, score - res.disamenity));
    comfortWeightedPopulation += res.comfort * house.population;
  }

  const shopResults: ShopLoadResult[] = shops.map(shop => {
    const capacityPeople = shopSpecs[shop.type].capacityPeople;
    const servedPeople = servedPeopleByShop.get(shop.id) ?? 0;
    return {
      shopId: shop.id,
      type: shop.type,
      servedPeople,
      capacityPeople,
      utilization: capacityPeople > 0 ? servedPeople / capacityPeople : 0
    };
  });

  const byType = {} as Record<ShopTypeId, ShopTypeSummary>;
  for (const type of SHOP_TYPE_ORDER) {
    const spec = shopSpecs[type];
    const typeLoads = shopResults.filter(s => s.type === type);
    const coveredPeople = typeLoads.reduce((sum, s) => sum + s.servedPeople, 0);
    const averageUtilization =
      typeLoads.length > 0 ? typeLoads.reduce((sum, s) => sum + s.utilization, 0) / typeLoads.length : 0;
    const isService = spec.role === "service" && spec.capacityPeople > 0;
    byType[type] = {
      type,
      count: typeLoads.length,
      recommendedCount: isService ? Math.max(1, Math.ceil(layout.totalPopulation / spec.capacityPeople)) : 0,
      coveredPeople,
      coverageRatio: isService && layout.totalPopulation > 0 ? coveredPeople / layout.totalPopulation : 0,
      averageUtilization,
      affectedPeople: affectedPeopleByType[type]
    };
  }

  return {
    averageComfort: layout.totalPopulation > 0 ? comfortWeightedPopulation / layout.totalPopulation : 0,
    comfortWeightedPopulation,
    totalPopulation: layout.totalPopulation,
    houses: houseResults,
    shops: shopResults,
    byType,
    nextHopByShopId,
    distByShopId
  };
}
