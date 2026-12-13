/**
 * Read-only tap on the global trade matching (docs/plan/approach-commerce-quarters.md §4.4): how
 * many exporter → importer pairs reach each gate, and the distance of the deals that are struck.
 * Headless observation installs it; with no observer the trade pass does no extra work.
 */
export type TradeStage =
  /** A surplus market and a short market, each with at least one trade lot to spare or need. */
  | "pair"
  | "noRoute"
  /** Cargo rules for the route (value density over distance, spoilage, heat). */
  | "shipmentRule"
  /** Beyond every merchant house's reach for that duration. */
  | "orgReach"
  /** No house has agents in both markets. */
  | "noHouse"
  | "unprofitable"
  | "candidate"
  | "speculative"
  /** A merchant order placed with a making market for a short importer (merchant-production-orders.md). */
  | "merchantOrder"
  | "routeNotViable"
  | "belowFlowBudget"
  | "quoteUnprofitable"
  | "noCapital"
  /** The importer cannot pay for more cargo (paid cargo only, long-distance-merchant-reach-capital.md §5.1). */
  | "noBuyerCash"
  /** The exporter's carts or hulls cannot carry more this cycle (long-distance-merchant-reach-capital.md §17). */
  | "noTransport"
  | "deal";

export interface TradeStageEvent {
  readonly stage: TradeStage;
  readonly goodId: number;
  readonly exporterId: number;
  readonly importerId: number;
  readonly durationDays?: number;
  readonly distanceKm?: number;
  readonly units?: number;
  readonly value?: number;
  /** `orgReach`: the gate that kept every house out (docs/plan/long-distance-merchant-reach-capital.md R0). */
  readonly reason?: MarketReachRefusal;
  /** `noCapital`: what the booking needed and what the exporter's house could deploy. */
  readonly capitalNeeded?: number;
  readonly capitalAvailable?: number;
  /** `noCapital`: the house's cash before the coin-shortage factor. */
  readonly capitalCash?: number;
  /**
   * `noTransport`: what ran out — the land room (own and hireable carts), the sea room at the
   * departure port, or the exporter's own carts when hired ones do not pay on the good; `season`
   * when the departure port is laid up for the winter or iced in.
   */
  readonly transportLimit?: "land" | "sea" | "ownLand" | "season";
  /**
   * `belowFlowBudget`: the exporter's stock over its reserve, the importer's reserve over its stock,
   * and the exporter's flow budget (natural surplus trades only), to tell which side left too little.
   */
  readonly flowBudgetUnits?: { available: number; needed: number; exportBudget?: number };
  /** `unprofitable`: the unit prices and costs the house reckoned with (wardrobe-fibre-mix.md §11). */
  readonly unitCosts?: {
    exporterPrice: number;
    importerPrice: number;
    transport: number;
    portStorage: number;
    taxAndDuty: number;
  };
}

/**
 * Why no merchant house may trade a pair: beyond its days, outside its home ground, a market with
 * no centre town, a village too small for a great house, or two towns a local house leaves alone.
 */
export type MarketReachRefusal = "tooFar" | "outsideHomeGround" | "noCenter" | "smallVillage" | "localScale";

export type TradeStageObserver = (event: TradeStageEvent) => void;

let observer: TradeStageObserver | null = null;

export function setTradeStageObserver(next: TradeStageObserver | null): void {
  observer = next;
}

/** Callers use `getTradeStageObserver()?.(event)` so the event is only built when observed. */
export function getTradeStageObserver(): TradeStageObserver | null {
  return observer;
}

/**
 * Why an export-warehouse lot did or did not go onto a caravan in one loading pass
 * (docs/plan/long-distance-merchant-reach-capital.md R0, §5.3).
 */
export type LotDispatchOutcome =
  /** Some of the lot was placed on a caravan. */
  | "loaded"
  /** Origin or destination market (or its centre town) is gone. */
  | "noEndpoint"
  /** The two markets are no longer in one state (state-bounded territories). */
  | "notDomestic"
  /** The caravan planner finds no path between the two centres. */
  | "noRoute"
  /** Cargo rules refuse the good on the caravan's own route (it may differ from the trade's route). */
  | "shipmentRule"
  /** No market can dispatch transport for the route. */
  | "noDispatcher"
  /** The dispatcher has no free cart, barge or hull for the route. */
  | "noTransport"
  /** Transport exists but the manifest takes none of the lot (cargo too large, or packing found no room). */
  | "notPacked";

export interface LotDispatchEvent {
  readonly lotId: number;
  readonly exporterId: number;
  readonly importerId: number;
  readonly goodId: number;
  readonly outcome: LotDispatchOutcome;
  /** Units left in the lot after the pass. */
  readonly units: number;
  readonly lockedCapital: number;
  readonly durationDays?: number;
}

export type LotDispatchObserver = (event: LotDispatchEvent) => void;

let lotDispatchObserver: LotDispatchObserver | null = null;

export function setLotDispatchObserver(next: LotDispatchObserver | null): void {
  lotDispatchObserver = next;
}

export function getLotDispatchObserver(): LotDispatchObserver | null {
  return lotDispatchObserver;
}

/**
 * Sea cargo in trade matching (docs/plan/shipbuilding-viability.md §4.1): `shortfall` is what no
 * hull could take this cycle (the slots `recordSeaHullShortfall()` adds), `booked` what was booked
 * for a hull. Freight is per cargo slot, before hired carts; `seaFreightPerSlot` is its sea legs'
 * share.
 */
export interface SeaFreightEvent {
  readonly kind: "shortfall" | "booked";
  readonly goodId: number;
  readonly exporterId: number;
  readonly importerId: number;
  readonly portBurgId?: number;
  readonly cargoSlots: number;
  readonly freightPerSlot: number;
  readonly seaFreightPerSlot: number;
  /** `booked`: the export-warehouse lot the cargo waits in. */
  readonly lotId?: number;
}
let seaFreightObserver: ((event: SeaFreightEvent) => void) | null = null;
export function setSeaFreightObserver(next: typeof seaFreightObserver): void {
  seaFreightObserver = next;
}
export function getSeaFreightObserver(): typeof seaFreightObserver {
  return seaFreightObserver;
}

/** A physical departure, including unreserved droves; transshipment counts once per leg. */
export interface CargoDepartureEvent {
  readonly payload: readonly {
    readonly goodId: number;
    readonly units: number;
    readonly value: number;
    readonly cargoSlotsPerUnit?: number;
  }[];
}
/**
 * Town cargo counted as waiting in port for a hull (shipbuilding-viability.md §9.7 4): what the port
 * had free at that moment, to tell a want of hulls from other reasons the cargo could not sail.
 */
export type TownHullWaitEvent = {
  caravanId: number;
  portBurgId: number | undefined;
  /** Market whose hulls the sea leg may take (`seaDepartureMarketId`). */
  portMarketId: number | undefined;
  usedSlots: number;
  /** No reservation at all: a land or river allocation failed too, or the dispatcher has no ledger. */
  reservationFailed: boolean;
  hasLandAllocation: boolean;
  freeAtBurg: { count: number; slots: number; largest: number };
  freeAtMarket: { count: number; slots: number; largest: number };
};
let townHullWaitObserver: ((event: TownHullWaitEvent) => void) | null = null;
export function setTownHullWaitObserver(next: typeof townHullWaitObserver): void {
  townHullWaitObserver = next;
}
export function getTownHullWaitObserver(): typeof townHullWaitObserver {
  return townHullWaitObserver;
}

let cargoDepartureObserver: ((event: CargoDepartureEvent) => void) | null = null;
export function setCargoDepartureObserver(next: typeof cargoDepartureObserver): void {
  cargoDepartureObserver = next;
}
export function getCargoDepartureObserver(): typeof cargoDepartureObserver {
  return cargoDepartureObserver;
}

/**
 * Read-only tap on each market's trade reserve of a good before the pairing (docs/plan/iron-distribution.md §5 J-1.6
 * step 3): the units it keeps, its stock, the cargo on the way to it and its least target. Apart from the stage tap,
 * whose counts the observation views sum over every stage.
 */
export interface TradeReserveEvent {
  readonly goodId: number;
  readonly marketId: number;
  readonly reserve: number;
  readonly stock: number;
  /** Units already on the way to the market (`getInboundTradeUnits()`). */
  readonly inbound: number;
  /** The reserve and a cycle's demand for each day of the shortest pipeline from a market with stock to spare. */
  readonly leastTarget: number;
}

export type TradeReserveObserver = (event: TradeReserveEvent) => void;

let reserveObserver: TradeReserveObserver | null = null;

export function setTradeReserveObserver(next: TradeReserveObserver | null): void {
  reserveObserver = next;
}

export function getTradeReserveObserver(): TradeReserveObserver | null {
  return reserveObserver;
}
