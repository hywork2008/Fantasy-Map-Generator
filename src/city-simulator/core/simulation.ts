import {
  type CartAgent,
  type CityLayout,
  type CoverageReport,
  type ResidentAgent,
  SHOP_SPECS,
  SHOP_TYPE_ORDER,
  type ShopDot,
  type ShopSpec,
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

function pickWeightedShopType(shopSpecs: Record<ShopTypeId, ShopSpec>, rand: () => number): ShopTypeId | null {
  let total = 0;
  for (const type of SHOP_TYPE_ORDER) {
    if (shopSpecs[type].visitWeight > 0) total += shopSpecs[type].visitWeight;
  }
  if (total <= 0) return null;
  let r = rand() * total;
  for (const type of SHOP_TYPE_ORDER) {
    const w = shopSpecs[type].visitWeight;
    if (w <= 0) continue;
    r -= w;
    if (r <= 0) return type;
  }
  return "bakery";
}

function pickTripForAgent(
  agent: ResidentAgent,
  shops: readonly ShopDot[],
  coverage: CoverageReport,
  shopSpecs: Record<ShopTypeId, ShopSpec>,
  rand: () => number
): void {
  const desiredType = pickWeightedShopType(shopSpecs, rand);
  if (!desiredType) {
    agent.targetShopId = null;
    agent.satisfied = false;
    agent.phase = "idle";
    agent.waitSeconds = 1.5 + rand() * 2.5;
    return;
  }
  agent.targetType = desiredType;

  const houseCov = coverage.houses[agent.homeHouseId];
  const assignedId = houseCov?.assignedShopByType[desiredType];
  if (assignedId !== undefined) {
    agent.targetShopId = assignedId;
    agent.satisfied = true;
    agent.phase = "toShop";
    return;
  }

  // Fallback: walk to the nearest reachable public-access shop of that type (or any public shop),
  // never routing residents to non-public industrial/nuisance facilities (visitWeight === 0).
  const publicShops = shops.filter(s => shopSpecs[s.type].visitWeight > 0);
  const sameType = publicShops.filter(s => s.type === desiredType);
  const pool = sameType.length > 0 ? sameType : publicShops;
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
  agent.targetType = bestShop.type;
  agent.satisfied = shopSpecs[bestShop.type].role !== "service";
  agent.phase = "toShop";
  if (!Number.isFinite(bestD)) {
    agent.phase = "idle";
    agent.waitSeconds = 2;
  }
}

function pickDeliveryForCart(
  cart: CartAgent,
  shops: readonly ShopDot[],
  coverage: CoverageReport,
  shopSpecs: Record<ShopTypeId, ShopSpec>,
  rand: () => number
): void {
  const deliverable = shops.filter(s => shopSpecs[s.type].needsCartDelivery);
  const reachable = deliverable.filter(s => {
    const d = coverage.distByShopId.get(s.id)?.[cart.homeGateNodeId] ?? Number.POSITIVE_INFINITY;
    return Number.isFinite(d);
  });

  if (reachable.length === 0) {
    cart.targetShopId = null;
    cart.secondaryShopId = null;
    cart.carryingGoods = false;
    cart.phase = "idle";
    cart.waitSeconds = 2 + rand() * 2;
    return;
  }

  const hubs = reachable.filter(s => shopSpecs[s.type].isLogisticsHub);
  const destinations = reachable.filter(s => !shopSpecs[s.type].isLogisticsHub);

  // 50% two-leg delivery (Gate -> Market/Warehouse -> Shop/Workshop -> Gate) when both exist
  if (hubs.length > 0 && destinations.length > 0 && rand() < 0.5) {
    const hub = hubs[Math.floor(rand() * hubs.length)];
    const dest = destinations[Math.floor(rand() * destinations.length)];
    cart.targetShopId = hub.id;
    cart.secondaryShopId = dest.id;
  } else {
    const target = reachable[Math.floor(rand() * reachable.length)];
    cart.targetShopId = target.id;
    cart.secondaryShopId = null;
  }

  cart.carryingGoods = true;
  cart.phase = "toTarget";
}

export function createSimulationState(
  layout: CityLayout,
  shops: readonly ShopDot[],
  coverage: CoverageReport,
  agentCount: number,
  cartCount = 36,
  seed = 42,
  shopSpecs: Record<ShopTypeId, ShopSpec> = SHOP_SPECS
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
      speedMetersPerSec: 8 + rand() * 3,
      waitSeconds: rand() * 4.5,
      laneOffset: (rand() - 0.5) * 0.62,
      satisfied: true
    };
    if (rand() < 0.65 && shops.length > 0) {
      pickTripForAgent(agent, shops, coverage, shopSpecs, rand);
    }
    agents.push(agent);
  }

  const gateNodes = layout.nodes.filter(n => n.isGate);
  const carts: CartAgent[] = [];
  for (let i = 0; i < cartCount; i++) {
    const gateNode = gateNodes.length > 0 ? gateNodes[i % gateNodes.length] : layout.nodes[0];
    const startNode = gateNode ? gateNode.id : 0;
    const cart: CartAgent = {
      id: i,
      homeGateNodeId: startNode,
      targetShopId: null,
      secondaryShopId: null,
      phase: "idle",
      currentNodeId: startNode,
      nextNodeId: startNode,
      currentEdgeId: -1,
      edgeProgress: 0,
      speedMetersPerSec: 6.5 + rand() * 2.5,
      waitSeconds: rand() * 5.0,
      laneOffset: (rand() - 0.5) * 0.35,
      carryingGoods: false
    };
    if (rand() < 0.7 && shops.length > 0) {
      pickDeliveryForCart(cart, shops, coverage, shopSpecs, rand);
    }
    carts.push(cart);
  }

  return {
    agents,
    carts,
    edgeFlow: new Float32Array(layout.edges.length),
    edgeCongestion: new Float32Array(layout.edges.length),
    elapsedSeconds: 0,
    tripsCompleted: 0,
    deliveriesCompleted: 0
  };
}

export function stepSimulation(
  state: SimulationState,
  layout: CityLayout,
  shops: readonly ShopDot[],
  coverage: CoverageReport,
  allNodeNextHops: readonly Int32Array[],
  edgeLookup: ReadonlyMap<string, number>,
  dtSeconds: number,
  shopSpecs: Record<ShopTypeId, ShopSpec> = SHOP_SPECS
): void {
  const dt = Math.min(0.1, Math.max(0, dtSeconds));
  if (dt <= 0) return;

  state.elapsedSeconds += dt;
  const shopById = new Map<number, ShopDot>();
  for (const s of shops) shopById.set(s.id, s);

  // Decay existing flow with an exponential moving average (time constant ~6s)
  const decay = Math.exp(-dt / 6.0);
  for (let i = 0; i < state.edgeFlow.length; i++) {
    state.edgeFlow[i] *= decay;
  }

  let rngState = ((Math.floor(state.elapsedSeconds * 1000) + 1) * 2654435761) >>> 0;
  const rand = () => {
    rngState = (rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // 1. Resident pedestrian agents
  for (const agent of state.agents) {
    if (agent.phase === "idle" || agent.phase === "atShop") {
      agent.waitSeconds -= dt;
      if (agent.waitSeconds <= 0) {
        if (agent.phase === "atShop") {
          agent.phase = "toHome";
        } else {
          pickTripForAgent(agent, shops, coverage, shopSpecs, rand);
        }
      }
      continue;
    }

    if (agent.currentEdgeId !== -1) {
      const edge = layout.edges[agent.currentEdgeId];
      if (!edge || edge.closed) {
        agent.currentEdgeId = -1;
        agent.edgeProgress = 0;
      } else {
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
    }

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
      startEdgeMove(agent, nextNode, layout, edgeLookup, state.edgeFlow, 0.35);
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
      startEdgeMove(agent, nextNode, layout, edgeLookup, state.edgeFlow, 0.35);
    }
  }

  // 2. Logistics cart agents (Gate -> Market / Shop -> Gate)
  for (const cart of state.carts) {
    if (cart.phase === "idle" || cart.phase === "unloading") {
      cart.waitSeconds -= dt;
      if (cart.waitSeconds <= 0) {
        if (cart.phase === "unloading") {
          if (cart.secondaryShopId != null) {
            cart.targetShopId = cart.secondaryShopId;
            cart.secondaryShopId = null;
            cart.phase = "toTarget";
          } else {
            cart.carryingGoods = false;
            cart.phase = "toGate";
          }
        } else {
          pickDeliveryForCart(cart, shops, coverage, shopSpecs, rand);
        }
      }
      continue;
    }

    if (cart.currentEdgeId !== -1) {
      const edge = layout.edges[cart.currentEdgeId];
      if (!edge || edge.closed) {
        cart.currentEdgeId = -1;
        cart.edgeProgress = 0;
      } else {
        const congestion = state.edgeCongestion[cart.currentEdgeId] ?? 0;
        const speedFactor = 1 / (1 + Math.max(0, congestion - 0.35) * 0.9);
        const roadFactor = edge.kind === "arterial" ? 1.15 : edge.kind === "lane" ? 0.72 : 1.0;
        const loadFactor = cart.carryingGoods ? 0.9 : 1.12;
        const stepMeters = cart.speedMetersPerSec * speedFactor * roadFactor * loadFactor * dt;
        cart.edgeProgress += edge.lengthMeters > 1e-4 ? stepMeters / edge.lengthMeters : 1;

        if (cart.edgeProgress >= 1) {
          cart.currentNodeId = cart.nextNodeId;
          cart.currentEdgeId = -1;
          cart.edgeProgress = 0;
        } else {
          continue;
        }
      }
    }

    if (cart.phase === "toTarget") {
      const shop = cart.targetShopId != null ? shopById.get(cart.targetShopId) : undefined;
      if (!shop) {
        cart.carryingGoods = false;
        cart.phase = "toGate";
        continue;
      }
      if (cart.currentNodeId === shop.roadNodeId) {
        state.deliveriesCompleted += 1;
        cart.phase = "unloading";
        cart.waitSeconds = 1.1 + rand() * 1.4;
        continue;
      }
      const nextHopTable = coverage.nextHopByShopId.get(shop.id);
      const nextNode = nextHopTable ? nextHopTable[cart.currentNodeId] : -1;
      if (nextNode === -1 || nextNode === cart.currentNodeId) {
        cart.carryingGoods = false;
        cart.phase = "toGate";
        continue;
      }
      startEdgeMove(cart, nextNode, layout, edgeLookup, state.edgeFlow, 1.25);
    } else if (cart.phase === "toGate") {
      if (cart.currentNodeId === cart.homeGateNodeId) {
        cart.phase = "idle";
        cart.waitSeconds = 1.4 + rand() * 2.8;
        continue;
      }
      const gateTable = allNodeNextHops[cart.homeGateNodeId];
      const nextNode = gateTable ? gateTable[cart.currentNodeId] : -1;
      if (nextNode === -1 || nextNode === cart.currentNodeId) {
        cart.currentNodeId = cart.homeGateNodeId;
        cart.phase = "idle";
        cart.waitSeconds = 2.0;
        continue;
      }
      startEdgeMove(cart, nextNode, layout, edgeLookup, state.edgeFlow, 1.0);
    }
  }

  // Update congestion normalized by road width
  for (let i = 0; i < layout.edges.length; i++) {
    const edge = layout.edges[i];
    if (edge.closed) {
      state.edgeCongestion[i] = 0;
      continue;
    }
    const capacity = edge.widthMeters * 0.45;
    state.edgeCongestion[i] = capacity > 0 ? state.edgeFlow[i] / capacity : 0;
  }
}

function startEdgeMove(
  mover: { currentNodeId: number; nextNodeId: number; currentEdgeId: number; edgeProgress: number },
  nextNodeId: number,
  layout: CityLayout,
  edgeLookup: ReadonlyMap<string, number>,
  edgeFlow: Float32Array,
  flowWeight: number
): void {
  const lo = Math.min(mover.currentNodeId, nextNodeId);
  const hi = Math.max(mover.currentNodeId, nextNodeId);
  const edgeId = edgeLookup.get(`${lo}:${hi}`);
  if (edgeId === undefined) {
    mover.currentNodeId = nextNodeId;
    return;
  }
  const edge = layout.edges[edgeId];
  if (!edge || edge.closed) return;
  mover.nextNodeId = nextNodeId;
  mover.currentEdgeId = edgeId;
  mover.edgeProgress = 0;
  edgeFlow[edgeId] += flowWeight;
}
