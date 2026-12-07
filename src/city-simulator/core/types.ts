export type WallPreset = "circle" | "square" | "star";

export type RoadKind = "arterial" | "street" | "lane";

export type FacilityRole = "service" | "industry" | "nuisance";

export type ShopTypeId =
  | "bakery"
  | "butcher"
  | "well"
  | "market"
  | "tavern"
  | "craft"
  | "church"
  | "park"
  | "guild"
  | "mill"
  | "warehouse"
  | "smithy"
  | "tannery"
  | "kiln";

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
  role: FacilityRole;
  label: string;
  color: string;
  serviceRadiusMeters: number;
  capacityPeople: number;
  comfortWeight: number;
  disamenityRadiusMeters: number;
  disamenityPenalty: number;
  visitWeight: number;
  needsCartDelivery: boolean;
  isLogisticsHub?: boolean;
}

export const SHOP_SPECS: Record<ShopTypeId, ShopSpec> = {
  bakery: {
    id: "bakery",
    role: "service",
    label: "Bakery",
    color: "#f59e0b",
    serviceRadiusMeters: 210,
    capacityPeople: 320,
    comfortWeight: 0.22,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.24,
    needsCartDelivery: true
  },
  butcher: {
    id: "butcher",
    role: "service",
    label: "Butcher & Fish",
    color: "#ef4444",
    serviceRadiusMeters: 230,
    capacityPeople: 380,
    comfortWeight: 0.14,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.16,
    needsCartDelivery: true
  },
  well: {
    id: "well",
    role: "service",
    label: "Well",
    color: "#38bdf8",
    serviceRadiusMeters: 155,
    capacityPeople: 260,
    comfortWeight: 0.22,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.22,
    needsCartDelivery: false
  },
  market: {
    id: "market",
    role: "service",
    label: "Market",
    color: "#a855f7",
    serviceRadiusMeters: 380,
    capacityPeople: 950,
    comfortWeight: 0.14,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.14,
    needsCartDelivery: true,
    isLogisticsHub: true
  },
  tavern: {
    id: "tavern",
    role: "service",
    label: "Tavern & Inn",
    color: "#fb7185",
    serviceRadiusMeters: 260,
    capacityPeople: 420,
    comfortWeight: 0.09,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.09,
    needsCartDelivery: true
  },
  craft: {
    id: "craft",
    role: "service",
    label: "Craft Shop",
    color: "#14b8a6",
    serviceRadiusMeters: 280,
    capacityPeople: 450,
    comfortWeight: 0.07,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.07,
    needsCartDelivery: true
  },
  church: {
    id: "church",
    role: "service",
    label: "Church",
    color: "#e2e8f0",
    serviceRadiusMeters: 360,
    capacityPeople: 900,
    comfortWeight: 0.08,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.05,
    needsCartDelivery: false
  },
  park: {
    id: "park",
    role: "service",
    label: "Park",
    color: "#22c55e",
    serviceRadiusMeters: 240,
    capacityPeople: 500,
    comfortWeight: 0.04,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.03,
    needsCartDelivery: false
  },
  guild: {
    id: "guild",
    role: "industry",
    label: "Guild Hall",
    color: "#6366f1",
    serviceRadiusMeters: 0,
    capacityPeople: 0,
    comfortWeight: 0,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0.02,
    needsCartDelivery: true
  },
  mill: {
    id: "mill",
    role: "industry",
    label: "Mill",
    color: "#eab308",
    serviceRadiusMeters: 0,
    capacityPeople: 0,
    comfortWeight: 0,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0,
    needsCartDelivery: true
  },
  warehouse: {
    id: "warehouse",
    role: "industry",
    label: "Warehouse",
    color: "#64748b",
    serviceRadiusMeters: 0,
    capacityPeople: 0,
    comfortWeight: 0,
    disamenityRadiusMeters: 0,
    disamenityPenalty: 0,
    visitWeight: 0,
    needsCartDelivery: true,
    isLogisticsHub: true
  },
  smithy: {
    id: "smithy",
    role: "nuisance",
    label: "Smithy",
    color: "#94a3b8",
    serviceRadiusMeters: 0,
    capacityPeople: 0,
    comfortWeight: 0,
    disamenityRadiusMeters: 80,
    disamenityPenalty: 0.2,
    visitWeight: 0.01,
    needsCartDelivery: true
  },
  tannery: {
    id: "tannery",
    role: "nuisance",
    label: "Tannery",
    color: "#92400e",
    serviceRadiusMeters: 0,
    capacityPeople: 0,
    comfortWeight: 0,
    disamenityRadiusMeters: 135,
    disamenityPenalty: 0.35,
    visitWeight: 0,
    needsCartDelivery: true
  },
  kiln: {
    id: "kiln",
    role: "nuisance",
    label: "Kiln & Yard",
    color: "#c2410c",
    serviceRadiusMeters: 0,
    capacityPeople: 0,
    comfortWeight: 0,
    disamenityRadiusMeters: 105,
    disamenityPenalty: 0.26,
    visitWeight: 0,
    needsCartDelivery: true
  }
};

export const SHOP_TYPE_ORDER: readonly ShopTypeId[] = [
  "bakery",
  "butcher",
  "well",
  "market",
  "tavern",
  "craft",
  "church",
  "park",
  "guild",
  "mill",
  "warehouse",
  "smithy",
  "tannery",
  "kiln"
];

export function cloneShopSpecs(source: Record<ShopTypeId, ShopSpec> = SHOP_SPECS): Record<ShopTypeId, ShopSpec> {
  const copy = {} as Record<ShopTypeId, ShopSpec>;
  for (const type of SHOP_TYPE_ORDER) {
    copy[type] = { ...source[type] };
  }
  return copy;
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
  affectedPeople: number;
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
