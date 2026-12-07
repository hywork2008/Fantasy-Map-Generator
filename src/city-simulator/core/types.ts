export type WallPreset = "circle" | "square" | "star";

export type RoadKind = "arterial" | "street" | "lane";

export type ShopTypeId = "bakery" | "well" | "market" | "tavern" | "smithy";

/** 0 = bidirectional, 1 = a -> b only, -1 = b -> a only */
export type OneWayDirection = 0 | 1 | -1;

export interface Point2D {
  x: number;
  y: number;
}

export interface RoadNode {
  id: number;
  x: number;
  y: number;
  isGate?: boolean;
  isCenter?: boolean;
}

export interface RoadEdge {
  id: number;
  a: number;
  b: number;
  kind: RoadKind;
  widthMeters: number;
  lengthMeters: number;
  closed?: boolean;
  oneWay?: OneWayDirection;
}

export interface HouseDot {
  id: number;
  x: number;
  y: number;
  population: number;
  roadNodeId: number;
  accessDistanceMeters: number;
}

export interface ShopDot {
  id: number;
  type: ShopTypeId;
  x: number;
  y: number;
  roadNodeId: number;
}

export interface ShopSpec {
  id: ShopTypeId;
  label: string;
  color: string;
  serviceRadiusMeters: number;
  capacityPeople: number;
  comfortWeight: number;
  disamenityRadiusMeters: number;
  disamenityPenalty: number;
  visitWeight: number;
  needsCartDelivery: boolean;
}

export const SHOP_SPECS: Record<ShopTypeId, ShopSpec> = {
  bakery: {
    id: "bakery",
    label: "Bakery",
    color: "#f59e0b",
    serviceRadiusMeters: 210,
    capacityPeople: 320,
    comfortWeight: 0.35,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.36,
    needsCartDelivery: true
  },
  well: {
    id: "well",
    label: "Well",
    color: "#38bdf8",
    serviceRadiusMeters: 155,
    capacityPeople: 260,
    comfortWeight: 0.3,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.3,
    needsCartDelivery: false
  },
  market: {
    id: "market",
    label: "Market",
    color: "#a855f7",
    serviceRadiusMeters: 380,
    capacityPeople: 950,
    comfortWeight: 0.2,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.2,
    needsCartDelivery: true
  },
  tavern: {
    id: "tavern",
    label: "Tavern",
    color: "#fb7185",
    serviceRadiusMeters: 260,
    capacityPeople: 420,
    comfortWeight: 0.15,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.14,
    needsCartDelivery: true
  },
  smithy: {
    id: "smithy",
    label: "Smithy",
    color: "#94a3b8",
    serviceRadiusMeters: 340,
    capacityPeople: 600,
    comfortWeight: 0,
    disamenityRadiusMeters: 75,
    disamenityPenalty: 0.22,
    visitWeight: 0.06,
    needsCartDelivery: true
  }
};

export const SHOP_TYPE_ORDER: readonly ShopTypeId[] = ["bakery", "well", "market", "tavern", "smithy"];

export function cloneShopSpecs(source: Record<ShopTypeId, ShopSpec> = SHOP_SPECS): Record<ShopTypeId, ShopSpec> {
  return {
    bakery: { ...source.bakery },
    well: { ...source.well },
    market: { ...source.market },
    tavern: { ...source.tavern },
    smithy: { ...source.smithy }
  };
}

export interface CityLayout {
  preset: WallPreset;
  seed: number;
  radiusMeters: number;
  wallPolygon: Point2D[];
  gates: Point2D[];
  nodes: RoadNode[];
  edges: RoadEdge[];
  houses: HouseDot[];
  totalPopulation: number;
}

export interface HouseCoverageResult {
  houseId: number;
  comfort: number;
  disamenity: number;
  assignedShopByType: Partial<Record<ShopTypeId, number>>;
  distanceByType: Partial<Record<ShopTypeId, number>>;
}

export interface ShopLoadResult {
  shopId: number;
  type: ShopTypeId;
  servedPeople: number;
  capacityPeople: number;
  utilization: number;
}

export interface ShopTypeSummary {
  type: ShopTypeId;
  count: number;
  recommendedCount: number;
  coveredPeople: number;
  coverageRatio: number;
  averageUtilization: number;
}

export interface CoverageReport {
  averageComfort: number;
  comfortWeightedPopulation: number;
  totalPopulation: number;
  houses: HouseCoverageResult[];
  shops: ShopLoadResult[];
  byType: Record<ShopTypeId, ShopTypeSummary>;
  /** For each shop id, next-hop road node index toward that shop (or -1 if unreachable). */
  nextHopByShopId: Map<number, Int32Array>;
  /** Shortest road distance from each road node to each shop id. */
  distByShopId: Map<number, Float32Array>;
}

export interface ResidentAgent {
  id: number;
  homeHouseId: number;
  homeNodeId: number;
  targetShopId: number | null;
  targetType: ShopTypeId;
  phase: "toShop" | "atShop" | "toHome" | "idle";
  currentNodeId: number;
  nextNodeId: number;
  currentEdgeId: number;
  edgeProgress: number;
  speedMetersPerSec: number;
  waitSeconds: number;
  laneOffset: number;
  satisfied: boolean;
}

export interface CartAgent {
  id: number;
  homeGateNodeId: number;
  targetShopId: number | null;
  secondaryShopId: number | null;
  phase: "toTarget" | "unloading" | "toGate" | "idle";
  currentNodeId: number;
  nextNodeId: number;
  currentEdgeId: number;
  edgeProgress: number;
  speedMetersPerSec: number;
  waitSeconds: number;
  laneOffset: number;
  carryingGoods: boolean;
}

export interface SimulationState {
  agents: ResidentAgent[];
  carts: CartAgent[];
  /** Smoothed pedestrian + cart flow per edge. */
  edgeFlow: Float32Array;
  /** Congestion ratio (0..1+) per edge based on flow relative to road width. */
  edgeCongestion: Float32Array;
  elapsedSeconds: number;
  tripsCompleted: number;
  deliveriesCompleted: number;
}
