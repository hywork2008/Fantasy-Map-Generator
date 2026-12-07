import {
  type CityLayout,
  type CoverageReport,
  type HouseCoverageResult,
  SHOP_SPECS,
  SHOP_TYPE_ORDER,
  type ShopDot,
  type ShopLoadResult,
  type ShopTypeId,
  type ShopTypeSummary
} from "./types";

export interface AdjacencyEntry {
  to: number;
  edgeId: number;
  lengthMeters: number;
}

export function buildAdjacency(layout: CityLayout): AdjacencyEntry[][] {
  const adj: AdjacencyEntry[][] = Array.from({ length: layout.nodes.length }, () => []);
  for (const edge of layout.edges) {
    adj[edge.a].push({ to: edge.b, edgeId: edge.id, lengthMeters: edge.lengthMeters });
    adj[edge.b].push({ to: edge.a, edgeId: edge.id, lengthMeters: edge.lengthMeters });
  }
  return adj;
}

/**
 * Single-source Dijkstra from `sourceNodeId`.
 * Returns shortest road distance from every node to `sourceNodeId`
 * and `nextHop[u]` = the neighbor to step toward `sourceNodeId` from `u`.
 */
export function computeShortestPathsToNode(
  nodeCount: number,
  adj: readonly AdjacencyEntry[][],
  sourceNodeId: number
): { dist: Float32Array; nextHop: Int32Array } {
  const dist = new Float32Array(nodeCount);
  dist.fill(Number.POSITIVE_INFINITY);
  const nextHop = new Int32Array(nodeCount);
  nextHop.fill(-1);
  const visited = new Uint8Array(nodeCount);

  if (sourceNodeId < 0 || sourceNodeId >= nodeCount) {
    return { dist, nextHop };
  }

  dist[sourceNodeId] = 0;
  nextHop[sourceNodeId] = sourceNodeId;

  for (let step = 0; step < nodeCount; step++) {
    let u = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < nodeCount; i++) {
      if (!visited[i] && dist[i] < bestD) {
        bestD = dist[i];
        u = i;
      }
    }
    if (u === -1) break;
    visited[u] = 1;

    for (const edge of adj[u]) {
      const nd = bestD + edge.lengthMeters;
      if (nd < dist[edge.to]) {
        dist[edge.to] = nd;
        nextHop[edge.to] = u;
      }
    }
  }

  return { dist, nextHop };
}

/** Precomputes next-hop tables for every road node (fast for graphs with ~50-200 nodes). */
export function computeAllNodeNextHops(layout: CityLayout): Int32Array[] {
  const adj = buildAdjacency(layout);
  const nodeCount = layout.nodes.length;
  const tables: Int32Array[] = new Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) {
    tables[i] = computeShortestPathsToNode(nodeCount, adj, i).nextHop;
  }
  return tables;
}

export function evaluateCoverage(layout: CityLayout, shops: readonly ShopDot[]): CoverageReport {
  const adj = buildAdjacency(layout);
  const nodeCount = layout.nodes.length;
  const nextHopByShopId = new Map<number, Int32Array>();
  const distByShopId = new Map<number, Float32Array>();

  // Cache Dijkstra by roadNodeId so shops sharing a node reuse the same distance table
  const nodePathCache = new Map<number, { dist: Float32Array; nextHop: Int32Array }>();
  for (const shop of shops) {
    let cached = nodePathCache.get(shop.roadNodeId);
    if (!cached) {
      cached = computeShortestPathsToNode(nodeCount, adj, shop.roadNodeId);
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
    remainingCapacity.set(shop.id, SHOP_SPECS[shop.type].capacityPeople);
    servedPeopleByShop.set(shop.id, 0);
  }

  // Greedy nearest-first capacity assignment per shop type
  for (const type of SHOP_TYPE_ORDER) {
    const spec = SHOP_SPECS[type];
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
  const totalComfortWeight = SHOP_TYPE_ORDER.reduce((sum, t) => sum + SHOP_SPECS[t].comfortWeight, 0) || 1;
  const disamenityShops = shops.filter(s => SHOP_SPECS[s.type].disamenityRadiusMeters > 0);

  let comfortWeightedPopulation = 0;
  for (let hi = 0; hi < layout.houses.length; hi++) {
    const house = layout.houses[hi];
    const res = houseResults[hi];

    let score = 0;
    for (const type of SHOP_TYPE_ORDER) {
      const spec = SHOP_SPECS[type];
      if (spec.comfortWeight <= 0) continue;
      const d = res.distanceByType[type];
      if (d !== undefined) {
        const proximityFactor = 0.55 + 0.45 * Math.max(0, 1 - d / spec.serviceRadiusMeters);
        score += (spec.comfortWeight / totalComfortWeight) * proximityFactor;
      }
    }

    let penalty = 0;
    for (const shop of disamenityShops) {
      const spec = SHOP_SPECS[shop.type];
      const euclid = Math.hypot(house.x - shop.x, house.y - shop.y);
      if (euclid < spec.disamenityRadiusMeters) {
        const closeness = 1 - euclid / spec.disamenityRadiusMeters;
        penalty += spec.disamenityPenalty * closeness;
      }
    }

    res.disamenity = Math.min(0.5, penalty);
    res.comfort = Math.max(0, Math.min(1, score - res.disamenity));
    comfortWeightedPopulation += res.comfort * house.population;
  }

  const shopResults: ShopLoadResult[] = shops.map(shop => {
    const capacityPeople = SHOP_SPECS[shop.type].capacityPeople;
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
    const spec = SHOP_SPECS[type];
    const typeLoads = shopResults.filter(s => s.type === type);
    const coveredPeople = typeLoads.reduce((sum, s) => sum + s.servedPeople, 0);
    const averageUtilization =
      typeLoads.length > 0 ? typeLoads.reduce((sum, s) => sum + s.utilization, 0) / typeLoads.length : 0;
    byType[type] = {
      type,
      count: typeLoads.length,
      recommendedCount: Math.max(1, Math.ceil(layout.totalPopulation / spec.capacityPeople)),
      coveredPeople,
      coverageRatio: layout.totalPopulation > 0 ? coveredPeople / layout.totalPopulation : 0,
      averageUtilization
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
