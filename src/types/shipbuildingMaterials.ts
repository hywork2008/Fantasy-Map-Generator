/** Materials that a Shipbuilding queue must draw from its local Economy market. */
export const SHIPBUILDING_MATERIAL_IDS = ["Wood", "Nails", "Sails", "Ropes", "Tar"] as const;

export type ShipbuildingMaterialId = (typeof SHIPBUILDING_MATERIAL_IDS)[number];

/**
 * A yard draws its materials in chunks of this many build points (docs/plan/shipyard-build-speed.md §5.3), all of a
 * chunk's materials at once; Economy keeps that much of a yard's Nails from the town's buying
 * (docs/plan/shipyard-nails-supply.md §12).
 */
export const SHIPYARD_MATERIAL_DRAW_WORK_POINTS = 2.5;

export type ShipbuildingMaterials = Readonly<Record<ShipbuildingMaterialId, number>>;

export type ShipbuildingMaterialShortage = Partial<Record<ShipbuildingMaterialId, number>>;

export type ShipbuildingMaterialBlockedReason =
  | "economyUnavailable"
  | "noMarket"
  | "missingGood"
  | "insufficientMaterials"
  /** The hull's owner cannot pay the yard market for the materials (carrier-freight-payment.md §8.3). */
  | "insufficientFunds";

export type ShipbuildingOwner = "state" | "market" | "shipyard";

/**
 * Read-only projection of a merchant-owned hull. Shipbuilding owns the hull record;
 * Economy only retains the id while assigning trade cargo.
 */
export interface ShipbuildingMerchantHullSnapshot {
  id: number;
  shipClassId: string;
  homeBurgId: number;
  ownerId: number;
  status: "docked" | "voyage" | "cargo" | "maintenance";
  /** Optional itinerary fields (P1); older snapshots omit them. */
  currentBurgId?: number | null;
  nextBurgId?: number | null;
  caravanId?: number | null;
  routeProgress?: number;
  duty?: "idle" | "loading" | "cargo" | "ballast" | "patrol";
}

/** Economy requests a fresh snapshot without importing Shipbuilding internals. */
export interface ShipbuildingMerchantHullsRequest {
  source: "economy";
  handled?: boolean;
}

/** Published after a snapshot request and whenever a merchant hull changes. */
export interface ShipbuildingMerchantHullsSnapshot {
  hulls: readonly ShipbuildingMerchantHullSnapshot[];
}

/** Mutable synchronous request to take one or more hulls out of Shipbuilding voyages. */
export interface ShipbuildingMerchantHullReservationRequest {
  hullIds: readonly number[];
  /** Economy Caravan binding this reservation (set when known). */
  caravanId?: number;
  /** Origin port burg for the cargo leg. */
  originBurgId?: number | null;
  /** Destination port burg for the cargo leg. */
  destinationBurgId?: number | null;
  result?: "fulfilled" | "unavailable";
}

/** Mutable synchronous request to return merchant hulls to their Shipbuilding lifecycle. */
export interface ShipbuildingMerchantHullReleaseRequest {
  hullIds: readonly number[];
  outcome: "arrived" | "lost";
  /** Arrival port when outcome is "arrived"; used to berth idle hulls. */
  destinationBurgId?: number | null;
  result?: "fulfilled" | "unavailable";
}

/** Economy asks which state-navy hulls can leave their patrol for an overseas escort. */
export interface ShipbuildingStateHullAvailabilityRequest {
  source: "economy";
  stateId: number;
  hullIds?: number[];
}

/** Mutable synchronous request to assign state-owned hulls to an overseas expedition. */
export interface ShipbuildingStateHullReservationRequest {
  stateId: number;
  expeditionId: number;
  hullIds: readonly number[];
  result?: "fulfilled" | "unavailable";
}

/** Mutable synchronous request to return state-owned overseas escorts to their navy lifecycle. */
export interface ShipbuildingStateHullReleaseRequest {
  expeditionId: number;
  hullIds: readonly number[];
  outcome: "arrived" | "lost";
  result?: "fulfilled" | "unavailable";
}

/** Economy projects live caravan progress onto reserved merchant hulls each tick. */
export interface EconomyCaravanHullPositionUpdate {
  hullId: number;
  caravanId: number;
  originBurgId: number | null;
  destinationBurgId: number | null;
  /** 0..1 progress along the caravan route. */
  progress: number;
  phase: "transit" | "loading";
}

export interface EconomyCaravanHullPositionsDetail {
  updates: readonly EconomyCaravanHullPositionUpdate[];
}
export const SHIP_GOOD_NAMES = ["Sloop", "Caravel", "Galleon"] as const;
export type ShipGoodName = (typeof SHIP_GOOD_NAMES)[number];
export type ShipGoodStock = Readonly<Record<ShipGoodName, number>>;

export type ShipbuildingMaterialRequestResult =
  | { status: "fulfilled" }
  | { status: Exclude<ShipbuildingMaterialBlockedReason, "insufficientMaterials"> }
  | { status: "insufficientMaterials"; missing: ShipbuildingMaterialShortage };

/**
 * Mutable synchronous CustomEvent detail shared by Shipbuilding (requester) and Economy
 * (responder). The responder must either fulfill every material or mutate nothing.
 */
export interface ShipbuildingMaterialRequest {
  burgId: number;
  marketId: number;
  shipClassId: string;
  owner: ShipbuildingOwner;
  workPoints: number;
  materials: ShipbuildingMaterials;
  /**
   * Shipwrights' person-months of these points (docs/plan/ship-value.md §6.4): the payer pays their
   * wages with the materials, into the yard town's households, or nothing is drawn. Absent: none.
   */
  shipwrightPersonMonths?: number;
  /** Woodland cell the shipyard fells for its own timber; its Wood is cut there before buying. */
  timberCellId?: number;
  /**
   * Town whose households own the hull and pay the yard market for the materials it buys: a merchant
   * hull's home port (carrier-freight-payment.md §8.3), the yard's own town for a surplus ship
   * (unpaid-payments.md §3.5).
   */
  payerBurgId?: number;
  /** State whose treasury pays for a State hull's materials (unpaid-payments.md §3.4). */
  payerStateId?: number;
  result?: ShipbuildingMaterialRequestResult;
}

/**
 * One year of a (state, market)'s state-owned shipyard material demand, for the new-map initial
 * stock (ShipbuildingInitialStockRequest).
 */
export interface ShipbuildingStrategicProcurementDemand {
  source: "shipbuilding";
  stateId: number;
  destinationMarketId: number;
  annualMaterials: ShipbuildingMaterials;
  /**
   * The materials of the hulls these yards are to build up to their State's fleet target: the stock
   * placed goes no higher (docs/plan/shipyard-build-speed.md §5.4). Absent: no cap.
   */
  maxMaterials?: ShipbuildingMaterials;
}

/** One state-owned hull on the slip, as ShipbuildingHullMaterialOutlook reports it. */
export interface ShipbuildingHullOutlook {
  burgId: number;
  stateId: number;
  destinationMarketId: number;
  shipClassId: string;
  /** Points the hull still needs (buildPointsRequired - progress; banked points have drawn nothing yet). */
  remainingWorkPoints: number;
  /** Points of one whole hull of this class; Economy cannot read Shipbuilding's class table. */
  hullWorkPoints: number;
  /** Materials the hull has still to draw from the market. */
  remainingMaterials: ShipbuildingMaterials;
  /** Materials of one whole hull, for the hulls that follow (taken to be of the same class). */
  hullMaterials: ShipbuildingMaterials;
  workPointsPerYear: number;
  /**
   * Whole hulls this yard may lay down after the one on its slip, its share of what its State still
   * lacks of its fleet target (docs/plan/shipyard-build-speed.md §5.4). Absent: no limit.
   */
  nextHullsAllowed?: number;
}

/**
 * Read-only monthly outlook of every state-owned hull on the slip
 * (docs/plan/shipyard-hull-material-orders.md §3.1), sent when a calendar month begins. Economy
 * resolves the named materials to its own Good ids and owns every later mutation: policy, order,
 * treasury payment, Deal, and Caravan.
 */
export interface ShipbuildingHullMaterialOutlook {
  source: "shipbuilding";
  hulls: readonly ShipbuildingHullOutlook[];
  /** Every yard's coming work on hulls the State does not own (merchant-yard-material-supply.md §4). */
  yards?: readonly ShipbuildingYardMaterialOutlook[];
}

/**
 * One shipyard's next three months of work on the hulls on its slips that the State does not own
 * (docs/plan/merchant-yard-material-supply.md §4.1-4.3): a market's order, the yard's own queue and
 * its surplus queue, in the order the yard works them. Free cities' yards are included. Economy
 * turns it into its market's material demand; nobody pays for it here.
 */
export interface ShipbuildingYardMaterialOutlook {
  burgId: number;
  /** The yard's State; 0 for a free city. */
  stateId: number;
  marketId: number;
  /** Work points of the window spent on hulls on the slip (at most three months of the yard's work). */
  workPoints: number;
  /** Materials of those points. */
  materials: ShipbuildingMaterials;
  /** Woodland cell the yard fells first; its fellable Wood is taken off the Wood demand. */
  timberCellId?: number;
  /**
   * The points and materials of `workPoints` on hulls whose keel is settled: materials drawn, or the keel approved and
   * waiting for them. The rest is work banked for a keel that may yet be refused; it is not demand for the price
   * (docs/analytics/demand-vs-use-europe-20261226.md §3.1 A2). Absent on outlooks written before it: all count.
   */
  settledWorkPoints?: number;
  settledMaterials?: ShipbuildingMaterials;
  /** The yard's work in a year, so Economy can take a month of the window (shipyard-material-pricing.md §3). */
  workPointsPerYear?: number;
}

export type ShipbuildingProcurementBlockedReason =
  | "noDomesticSupply"
  | "foreignPolicy"
  | "noRoute"
  | "noRiverBarge"
  | "belowRiverCargoMinimum"
  | "insufficientTreasury";

export interface ShipbuildingProcurementStatus {
  material: ShipbuildingMaterialId;
  inTransit: number;
  sourceStateId: number | null;
  blockedReason?: ShipbuildingProcurementBlockedReason;
}

/** Mutable synchronous query detail used only for Shipbuilding's read-only Overview. */
export interface ShipbuildingProcurementStatusRequest {
  stateId: number;
  destinationMarketId: number;
  result?: ShipbuildingProcurementStatus[];
}

export function isShipbuildingMaterialRequest(value: unknown): value is ShipbuildingMaterialRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingMaterialRequest>;
  if (
    !Number.isInteger(request.burgId) ||
    !Number.isInteger(request.marketId) ||
    typeof request.shipClassId !== "string" ||
    (request.owner !== "state" && request.owner !== "market" && request.owner !== "shipyard") ||
    typeof request.workPoints !== "number" ||
    !Number.isFinite(request.workPoints) ||
    request.workPoints <= 0 ||
    !request.materials ||
    typeof request.materials !== "object" ||
    (request.payerBurgId !== undefined && !Number.isInteger(request.payerBurgId)) ||
    (request.payerStateId !== undefined && !Number.isInteger(request.payerStateId)) ||
    (request.shipwrightPersonMonths !== undefined &&
      !(Number.isFinite(request.shipwrightPersonMonths) && request.shipwrightPersonMonths >= 0))
  ) {
    return false;
  }

  return SHIPBUILDING_MATERIAL_IDS.every(material => {
    const amount = request.materials?.[material];
    return typeof amount === "number" && Number.isFinite(amount) && amount >= 0;
  });
}

export function isShipbuildingMerchantHullsRequest(value: unknown): value is ShipbuildingMerchantHullsRequest {
  return Boolean(
    value && typeof value === "object" && (value as Partial<ShipbuildingMerchantHullsRequest>).source === "economy"
  );
}

export function isShipbuildingMerchantHullsSnapshot(value: unknown): value is ShipbuildingMerchantHullsSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<ShipbuildingMerchantHullsSnapshot>;
  return (
    Array.isArray(snapshot.hulls) &&
    snapshot.hulls.every(hull => {
      if (!hull || typeof hull !== "object") return false;
      const candidate = hull as Partial<ShipbuildingMerchantHullSnapshot>;
      return (
        Number.isInteger(candidate.id) &&
        typeof candidate.shipClassId === "string" &&
        Number.isInteger(candidate.homeBurgId) &&
        Number.isInteger(candidate.ownerId) &&
        (candidate.status === "docked" ||
          candidate.status === "voyage" ||
          candidate.status === "cargo" ||
          candidate.status === "maintenance")
      );
    })
  );
}

export function isShipbuildingMerchantHullReservationRequest(
  value: unknown
): value is ShipbuildingMerchantHullReservationRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingMerchantHullReservationRequest>;
  return Array.isArray(request.hullIds) && request.hullIds.every(id => Number.isInteger(id) && id > 0);
}

export function isShipbuildingMerchantHullReleaseRequest(
  value: unknown
): value is ShipbuildingMerchantHullReleaseRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingMerchantHullReleaseRequest>;
  return (
    Array.isArray(request.hullIds) &&
    request.hullIds.every(id => Number.isInteger(id) && id > 0) &&
    (request.outcome === "arrived" || request.outcome === "lost")
  );
}

export function isShipbuildingStateHullAvailabilityRequest(
  value: unknown
): value is ShipbuildingStateHullAvailabilityRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingStateHullAvailabilityRequest>;
  return (
    request.source === "economy" &&
    typeof request.stateId === "number" &&
    Number.isInteger(request.stateId) &&
    request.stateId > 0
  );
}

export function isShipbuildingStateHullReservationRequest(
  value: unknown
): value is ShipbuildingStateHullReservationRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingStateHullReservationRequest>;
  return (
    typeof request.stateId === "number" &&
    Number.isInteger(request.stateId) &&
    request.stateId > 0 &&
    typeof request.expeditionId === "number" &&
    Number.isInteger(request.expeditionId) &&
    request.expeditionId > 0 &&
    Array.isArray(request.hullIds) &&
    request.hullIds.every(id => Number.isInteger(id) && id > 0)
  );
}

export function isShipbuildingStateHullReleaseRequest(value: unknown): value is ShipbuildingStateHullReleaseRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingStateHullReleaseRequest>;
  return (
    typeof request.expeditionId === "number" &&
    Number.isInteger(request.expeditionId) &&
    request.expeditionId > 0 &&
    Array.isArray(request.hullIds) &&
    request.hullIds.every(id => Number.isInteger(id) && id > 0) &&
    (request.outcome === "arrived" || request.outcome === "lost")
  );
}

/** Synchronous Economy query used only to choose a market shipyard's next surplus hull. */
export interface ShipbuildingShipGoodStockRequest {
  marketId: number;
  result?: ShipGoodStock;
}

/**
 * Completion signal for a generic market ship built from otherwise idle shipyard capacity. The market
 * buys her of the yard town's households, who paid for her materials; a market short of cash leaves
 * her at the yard (`insufficientFunds`) until it can (unpaid-payments.md §3.5).
 */
export interface ShipbuildingSurplusShipRequest {
  burgId: number;
  marketId: number;
  shipClassId: string;
  result?: "fulfilled" | "noMarket" | "missingGood" | "insufficientFunds";
}

/**
 * A merchant keel about to be laid, for Economy to weigh its cost against what one more hull would
 * earn at its port (docs/plan/shipbuilding-viability.md §9.2, §9.7), and whether its materials reach
 * the yard's market (docs/plan/shipyard-nails-supply.md §3 option D). Asked before the first materials are
 * drawn. Shipbuilding follows `result` while either check (`fmg-shipyard-viability-check`,
 * `fmg-shipyard-material-reach-check`) is on.
 */
export interface ShipbuildingKeelViabilityRequest {
  /** A market's hull order, a merchant yard's own queue, or a surplus ship for the market's stock. */
  source: "order" | "own" | "surplus";
  yardBurgId: number;
  /** Market whose prices the materials are bought at. */
  marketId: number;
  /** Home port of the new hull: where its earnings are measured. */
  portBurgId: number;
  shipClassId: string;
  /**
   * Merchant classes the yard could build that the port can berth, with each one's whole bill of
   * materials and shipwrights' person-months (docs/plan/ship-value.md §6.4).
   */
  classes: {
    id: string;
    cargoSlots: number;
    materials: ShipbuildingMaterials;
    shipwrightPersonMonths?: number;
    /** What one material draw of the class takes (2.5 build points), the stock a market must hold to go on. */
    drawMaterials?: ShipbuildingMaterials;
  }[];
  /** Cargo slots of other hulls on the slip or ordered for this port. */
  pendingSlots: number;
  /**
   * A keel that passed and now waits for its first materials: only whether they reach the yard is
   * asked again, not its earnings (shipbuilding-viability.md §10.4).
   */
  reachOnly?: boolean;
  /**
   * Whether the keel may be laid, and the class among `classes` that pays back soonest. `unreachable`
   * names the materials that kept it back. Absent without Economy.
   */
  result?: { viable: boolean; shipClassId?: string; unreachable?: ShipbuildingMaterialId[] };
}

export function isShipbuildingKeelViabilityRequest(value: unknown): value is ShipbuildingKeelViabilityRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingKeelViabilityRequest>;
  return (
    typeof request.portBurgId === "number" &&
    typeof request.marketId === "number" &&
    typeof request.shipClassId === "string" &&
    Array.isArray(request.classes) &&
    typeof request.pendingSlots === "number"
  );
}

export function isShipbuildingShipGoodStockRequest(value: unknown): value is ShipbuildingShipGoodStockRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingShipGoodStockRequest>;
  return typeof request.marketId === "number" && Number.isInteger(request.marketId) && request.marketId > 0;
}

export function isShipbuildingSurplusShipRequest(value: unknown): value is ShipbuildingSurplusShipRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingSurplusShipRequest>;
  return (
    typeof request.burgId === "number" &&
    Number.isInteger(request.burgId) &&
    request.burgId > 0 &&
    typeof request.marketId === "number" &&
    Number.isInteger(request.marketId) &&
    request.marketId > 0 &&
    typeof request.shipClassId === "string"
  );
}

/**
 * One-shot, generation-time warm-up signal (docs/plan/shipbuilding-industrial-policy.md §4.6),
 * dispatched once per new map, already aggregated by (state, market). The listener must only seed
 * market stock directly — never spend treasury or spawn Caravans/ProcurementOrders, which is what
 * the monthly hull material outlook leads to.
 */
export interface ShipbuildingInitialStockRequest {
  source: "shipbuilding";
  demands: readonly ShipbuildingStrategicProcurementDemand[];
}

export function isShipbuildingStrategicProcurementDemand(
  value: unknown
): value is ShipbuildingStrategicProcurementDemand {
  if (!value || typeof value !== "object") return false;
  const demand = value as Partial<ShipbuildingStrategicProcurementDemand>;
  if (
    demand.source !== "shipbuilding" ||
    typeof demand.stateId !== "number" ||
    !Number.isInteger(demand.stateId) ||
    demand.stateId <= 0 ||
    typeof demand.destinationMarketId !== "number" ||
    !Number.isInteger(demand.destinationMarketId) ||
    demand.destinationMarketId <= 0 ||
    !demand.annualMaterials ||
    typeof demand.annualMaterials !== "object" ||
    (demand.maxMaterials !== undefined && !isMaterials(demand.maxMaterials))
  ) {
    return false;
  }

  return SHIPBUILDING_MATERIAL_IDS.every(material => {
    const amount = demand.annualMaterials?.[material];
    return typeof amount === "number" && Number.isFinite(amount) && amount >= 0;
  });
}

function isMaterials(value: unknown): value is ShipbuildingMaterials {
  if (!value || typeof value !== "object") return false;
  return SHIPBUILDING_MATERIAL_IDS.every(material => {
    const amount = (value as Partial<Record<ShipbuildingMaterialId, unknown>>)[material];
    return typeof amount === "number" && Number.isFinite(amount) && amount >= 0;
  });
}

function isNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isShipbuildingHullOutlook(value: unknown): value is ShipbuildingHullOutlook {
  if (!value || typeof value !== "object") return false;
  const hull = value as Partial<ShipbuildingHullOutlook>;
  return (
    Number.isInteger(hull.burgId) &&
    Number.isInteger(hull.stateId) &&
    (hull.stateId ?? 0) > 0 &&
    Number.isInteger(hull.destinationMarketId) &&
    (hull.destinationMarketId ?? 0) > 0 &&
    typeof hull.shipClassId === "string" &&
    isNonNegative(hull.remainingWorkPoints) &&
    isNonNegative(hull.hullWorkPoints) &&
    isNonNegative(hull.workPointsPerYear) &&
    (hull.nextHullsAllowed === undefined || (Number.isInteger(hull.nextHullsAllowed) && hull.nextHullsAllowed >= 0)) &&
    isMaterials(hull.remainingMaterials) &&
    isMaterials(hull.hullMaterials)
  );
}

function isShipbuildingYardMaterialOutlook(value: unknown): value is ShipbuildingYardMaterialOutlook {
  if (!value || typeof value !== "object") return false;
  const yard = value as Partial<ShipbuildingYardMaterialOutlook>;
  return (
    Number.isInteger(yard.burgId) &&
    Number.isInteger(yard.stateId) &&
    (yard.stateId ?? -1) >= 0 &&
    Number.isInteger(yard.marketId) &&
    (yard.marketId ?? 0) > 0 &&
    isNonNegative(yard.workPoints) &&
    isMaterials(yard.materials) &&
    (yard.timberCellId === undefined || Number.isInteger(yard.timberCellId)) &&
    (yard.settledWorkPoints === undefined || isNonNegative(yard.settledWorkPoints)) &&
    (yard.settledMaterials === undefined || isMaterials(yard.settledMaterials)) &&
    (yard.workPointsPerYear === undefined || isNonNegative(yard.workPointsPerYear))
  );
}

export function isShipbuildingHullMaterialOutlook(value: unknown): value is ShipbuildingHullMaterialOutlook {
  if (!value || typeof value !== "object") return false;
  const outlook = value as Partial<ShipbuildingHullMaterialOutlook>;
  return (
    outlook.source === "shipbuilding" &&
    Array.isArray(outlook.hulls) &&
    outlook.hulls.every(isShipbuildingHullOutlook) &&
    (outlook.yards === undefined ||
      (Array.isArray(outlook.yards) && outlook.yards.every(isShipbuildingYardMaterialOutlook)))
  );
}

export function isShipbuildingInitialStockRequest(value: unknown): value is ShipbuildingInitialStockRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingInitialStockRequest>;
  return (
    request.source === "shipbuilding" &&
    Array.isArray(request.demands) &&
    request.demands.every(isShipbuildingStrategicProcurementDemand)
  );
}

export function isShipbuildingProcurementStatusRequest(value: unknown): value is ShipbuildingProcurementStatusRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<ShipbuildingProcurementStatusRequest>;
  return (
    typeof request.stateId === "number" &&
    Number.isInteger(request.stateId) &&
    request.stateId > 0 &&
    typeof request.destinationMarketId === "number" &&
    Number.isInteger(request.destinationMarketId) &&
    request.destinationMarketId > 0
  );
}
