import {
  type CityLayout,
  type CoverageReport,
  type ResidentAgent,
  SHOP_SPECS,
  SHOP_TYPE_ORDER,
  type ShopDot,
  type ShopTypeId,
  type SimulationState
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

export function buildEdgeLookup(layout: CityLayout): Map<string, number> {
  const map = new Map<string, number>();
  for (const edge of layout.edges) {
    const lo = Math.min(edge.a, edge.b);
    const hi = Math.max(edge.a, edge.b);
    map.set(`${lo}:${hi}`, edge.id);
  }
  return map;
}

function pickWeightedShopType(rand: () => number): ShopTypeId {
  const total = SHOP_TYPE_ORDER.reduce((sum, t) => sum + SHOP_SPECS[t].visitWeight, 0);
  let r = rand() * total;
  for (const type of SHOP_TYPE_ORDER) {
    r -= SHOP_SPECS[type].visitWeight;
    if (r <= 0) return type;
  }
  return "bakery";
}

function pickTripForAgent(
  agent: ResidentAgent,
  shops: readonly ShopDot[],
  coverage: CoverageReport,
  rand: () => number
): void {
  const desiredType = pickWeightedShopType(rand);
  agent.targetType = desiredType;

  const houseCov = coverage.houses[agent.homeHouseId];
  const assignedId = houseCov?.assignedShopByType[desiredType];
  if (assignedId !== undefined) {
    agent.targetShopId = assignedId;
    agent.satisfied = true;
    agent.phase = "toShop";
    return;
  }

  // Fallback: walk to the nearest existing shop of that type (or any shop), marked unsatisfied
  const sameType = shops.filter(s => s.type === desiredType);
  const pool = sameType.length > 0 ? sameType : shops;
  if (pool.length === 0) {
    agent.targetShopId = null;
    agent.satisfied = false;
    agent.phase = "idle";
    agent.waitSeconds = 1.5 + rand() * 2.5;
    return;
  }

  let bestShop: ShopDot = pool[0];
  let bestD = Number.POSITIVE_INFINITY;
  for (const s of pool) {
    const d = coverage.distByShopId.get(s.id)?.[agent.homeNodeId] ?? Number.POSITIVE_INFINITY;
    if (d < bestD) {
      bestD = d;
      bestShop = s;
    }
  }
  agent.targetShopId = bestShop.id;
  agent.satisfied = false;
  agent.phase = "toShop";
  if (!Number.isFinite(bestD)) {
    agent.phase = "idle";
    agent.waitSeconds = 2;
  }
}

export function createSimulationState(
  layout: CityLayout,
  shops: readonly ShopDot[],
  coverage: CoverageReport,
  agentCount: number,
  seed = 42
): SimulationState {
  const rand = mulberry32(seed);
  const agents: ResidentAgent[] = [];
  const houseCount = layout.houses.length;

  for (let i = 0; i < agentCount; i++) {
    const houseIdx = houseCount > 0 ? Math.floor(rand() * houseCount) : 0;
    const house = layout.houses[houseIdx];
    const startNode = house ? house.roadNodeId : 0;
    const agent: ResidentAgent = {
      id: i,
      homeHouseId: houseIdx,
      homeNodeId: startNode,
      targetShopId: null,
      targetType: "bakery",
      phase: "idle",
      currentNodeId: startNode,
      nextNodeId: startNode,
      currentEdgeId: -1,
      edgeProgress: 0,
      speedMetersPerSec: 18 + rand() * 8, // Accelerated visual walking speed
      waitSeconds: rand() * 4.5,
      laneOffset: (rand() - 0.5) * 0.62,
      satisfied: true
    };
    if (rand() < 0.65 && shops.length > 0) {
      pickTripForAgent(agent, shops, coverage, rand);
    }
    agents.push(agent);
  }

  return {
    agents,
    edgeFlow: new Float32Array(layout.edges.length),
    edgeCongestion: new Float32Array(layout.edges.length),
    elapsedSeconds: 0,
    tripsCompleted: 0
  };
}

export function stepSimulation(
  state: SimulationState,
  layout: CityLayout,
  shops: readonly ShopDot[],
  coverage: CoverageReport,
  allNodeNextHops: readonly Int32Array[],
  edgeLookup: ReadonlyMap<string, number>,
  dtSeconds: number
): void {
  const dt = Math.min(0.1, Math.max(0, dtSeconds));
  if (dt <= 0) return;

  state.elapsedSeconds += dt;
  const shopById = new Map<number, ShopDot>();
  for (const s of shops) shopById.set(s.id, s);

  // Decay existing flow with an exponential moving average (time constant ~4s)
  const decay = Math.exp(-dt / 4.0);
  for (let i = 0; i < state.edgeFlow.length; i++) {
    state.edgeFlow[i] *= decay;
  }

  // Deterministic lightweight per-step pseudo-random helper
  let rngState = ((Math.floor(state.elapsedSeconds * 1000) + 1) * 2654435761) >>> 0;
  const rand = () => {
    rngState = (rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (const agent of state.agents) {
    if (agent.phase === "idle" || agent.phase === "atShop") {
      agent.waitSeconds -= dt;
      if (agent.waitSeconds <= 0) {
        if (agent.phase === "atShop") {
          agent.phase = "toHome";
        } else {
          pickTripForAgent(agent, shops, coverage, rand);
        }
      }
      continue;
    }

    // If traveling along an edge, advance
    if (agent.currentEdgeId !== -1) {
      const edge = layout.edges[agent.currentEdgeId];
      // Slow down slightly when road is congested
      const congestion = state.edgeCongestion[agent.currentEdgeId] ?? 0;
      const speedFactor = 1 / (1 + Math.max(0, congestion - 0.5) * 0.7);
      const stepMeters = agent.speedMetersPerSec * speedFactor * dt;
      agent.edgeProgress += edge.lengthMeters > 1e-4 ? stepMeters / edge.lengthMeters : 1;

      if (agent.edgeProgress >= 1) {
        agent.currentNodeId = agent.nextNodeId;
        agent.currentEdgeId = -1;
        agent.edgeProgress = 0;
      } else {
        continue;
      }
    }

    // At a node: choose next hop toward target
    if (agent.phase === "toShop") {
      const shop = agent.targetShopId != null ? shopById.get(agent.targetShopId) : undefined;
      if (!shop) {
        agent.phase = "toHome";
        continue;
      }
      if (agent.currentNodeId === shop.roadNodeId) {
        agent.phase = "atShop";
        agent.waitSeconds = 0.8 + rand() * 1.4;
        continue;
      }
      const nextHopTable = coverage.nextHopByShopId.get(shop.id);
      const nextNode = nextHopTable ? nextHopTable[agent.currentNodeId] : -1;
      if (nextNode === -1 || nextNode === agent.currentNodeId) {
        agent.phase = "toHome";
        continue;
      }
      startEdgeMove(agent, nextNode, edgeLookup, state.edgeFlow);
    } else if (agent.phase === "toHome") {
      if (agent.currentNodeId === agent.homeNodeId) {
        state.tripsCompleted += 1;
        agent.phase = "idle";
        agent.waitSeconds = 1.0 + rand() * 3.0;
        continue;
      }
      const homeTable = allNodeNextHops[agent.homeNodeId];
      const nextNode = homeTable ? homeTable[agent.currentNodeId] : -1;
      if (nextNode === -1 || nextNode === agent.currentNodeId) {
        agent.currentNodeId = agent.homeNodeId;
        agent.phase = "idle";
        agent.waitSeconds = 1.5;
        continue;
      }
      startEdgeMove(agent, nextNode, edgeLookup, state.edgeFlow);
    }
  }

  // Update congestion normalized by road width
  for (let i = 0; i < layout.edges.length; i++) {
    const capacity = layout.edges[i].widthMeters * 0.45;
    state.edgeCongestion[i] = capacity > 0 ? state.edgeFlow[i] / capacity : 0;
  }
}

function startEdgeMove(
  agent: ResidentAgent,
  nextNodeId: number,
  edgeLookup: ReadonlyMap<string, number>,
  edgeFlow: Float32Array
): void {
  const lo = Math.min(agent.currentNodeId, nextNodeId);
  const hi = Math.max(agent.currentNodeId, nextNodeId);
  const edgeId = edgeLookup.get(`${lo}:${hi}`);
  if (edgeId === undefined) {
    agent.currentNodeId = nextNodeId;
    return;
  }
  agent.nextNodeId = nextNodeId;
  agent.currentEdgeId = edgeId;
  agent.edgeProgress = 0;
  edgeFlow[edgeId] += 0.35;
}
