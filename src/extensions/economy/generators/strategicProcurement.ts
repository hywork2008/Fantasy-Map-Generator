import {
  getDeals,
  getGoods,
  getMarketById,
  getMarkets,
  getNextStrategicProcurementOrderId,
  getStrategicGoodsPolicies,
  getStrategicProcurementOrders,
  getWorldContext,
  setNextStrategicProcurementOrderId,
  setStrategicGoodsPolicies,
  setStrategicProcurementOrders
} from "@/extensions/economy/economyContext";
import {
  SHIPBUILDING_MATERIAL_IDS,
  type ShipbuildingHullMaterialOutlook,
  type ShipbuildingProcurementStatus
} from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { postExternal, postMarketCash, postStateCash, setStateCash } from "./accounts";
import { Caravans, type StrategicDispatchFailure } from "./caravans";
import { payDepartureFreight } from "./carrierFreight";
import type { Good } from "./goods-generator";
import type { Caravan, Deal, Market, TradeRouteSegment } from "./marketTypes";
import { isOneWayRiverCraftEra, MerchantTransportAssets } from "./merchantTransportAssets";
import { markRetailInventoryDirty } from "./retailInventory";
import { setStock } from "./stockMoves";
import {
  type ForeignProcurementMode,
  getMarketStateId,
  getStrategicMarketRelationship,
  rankStrategicProcurementCandidates,
  type StrategicGoodsPolicy,
  type StrategicProcurementCandidate
} from "./strategicProcurementPolicy";
import type {
  ProcurementOrder,
  ProcurementOrderBlockedReason,
  ProcurementOrderPurpose
} from "./strategicProcurementTypes";
import { registerStrategicProcurementExpense } from "./taxes-generator";
import { getTransportCost } from "./tradeOpportunityEstimator";
import { calculateRouteDurationDays, getRouteDistanceMapUnits } from "./tradeRouteDuration";
import { TradeRoutePlanner } from "./tradeRoutePlanner";
import { getRiverBargeWages } from "./transportAssetOrders";

export type {
  ProcurementOrder,
  ProcurementOrderBlockedReason,
  ProcurementOrderPurpose,
  ProcurementOrderStatus
} from "./strategicProcurementTypes";

/** A material shortage from the Metallurg queue, funded by the market's governing State. */
/** What `debugDispatch()` did, or why nothing left (docs/plan/simulation-debug-commands.md §5.6). */
export type DebugDispatchOutcome =
  | {
      orderId: number;
      caravanId: number;
      sourceMarketId: number;
      units: number;
      landedUnitPrice: number;
      treasuryTopUp: number;
    }
  | {
      reason: StrategicDispatchFailure | "noSupply" | "foreignPolicy" | "noTreasury";
      sourceMarketId?: number;
      /** The route's ways of travel (land, river, sea): which transport a `noTransport` lacked. */
      modes?: string[];
    };

export interface MetallurgMaterialProcurementDemand {
  stateId: number;
  destinationMarketId: number;
  goodId: number;
  requestedUnits: number;
}

interface ProcurementRoute {
  segments: TradeRouteSegment[];
  distance: number;
  durationDays: number;
}

interface CandidateWithRoute extends StrategicProcurementCandidate {
  route: ProcurementRoute;
  /** The carrier's freight in `landedUnitPrice`. */
  freightPerUnit: number;
}

const DEFAULT_POLICY: Omit<StrategicGoodsPolicy, "stateId" | "goodIds"> = {
  foreignProcurement: "alliesAndNeutral",
  enemyTrade: "prohibited",
  targetReserveDays: 365,
  domesticPurchasePremium: 0,
  maxProcurementDays: 90
};
const SUPPLIER_SAFETY_RESERVE_FACTOR = 0.2;
const EPSILON = 0.000001;

function hasPurpose(order: ProcurementOrder, purpose: ProcurementOrderPurpose): boolean {
  return (order.purpose ?? "shipbuilding") === purpose;
}

export class StrategicProcurementModule {
  private get worldContext() {
    return getWorldContext();
  }

  getOrders(): readonly ProcurementOrder[] {
    return getStrategicProcurementOrders();
  }

  getShipbuildingProcurementStatus(stateId: number, destinationMarketId: number): ShipbuildingProcurementStatus[] {
    const { pack } = this.worldContext;
    const goods = getGoods();
    return SHIPBUILDING_MATERIAL_IDS.map(material => {
      const good = goods.find(candidate => candidate.name === material);
      const matchingOrders = good
        ? this.getOrders().filter(
            order =>
              order.stateId === stateId &&
              order.destinationMarketId === destinationMarketId &&
              order.goodId === good.i &&
              hasPurpose(order, "shipbuilding")
          )
        : [];
      const inTransitOrders = matchingOrders.filter(order => order.status === "inTransit");
      const latestBlockedOrder = matchingOrders
        .filter(order => order.status === "blocked")
        .toSorted((a, b) => b.id - a.id)[0];
      const sourceStateId =
        inTransitOrders.length > 0 && inTransitOrders[0].sourceMarketId !== undefined
          ? getMarketStateId(getMarketById(inTransitOrders[0].sourceMarketId) ?? { centerBurgId: -1 }, pack.burgs)
          : null;

      return {
        material,
        inTransit: rn(
          inTransitOrders.reduce((sum, order) => sum + order.requestedUnits - order.fulfilledUnits, 0),
          2
        ),
        sourceStateId,
        blockedReason: latestBlockedOrder?.blockedReason
      };
    });
  }

  clear(): void {
    setStrategicProcurementOrders([]);
    setStrategicGoodsPolicies([]);
    setNextStrategicProcurementOrderId(0);
  }

  /**
   * The monthly outlook of the State hulls on the slip (docs/plan/shipyard-hull-material-orders.md
   * §3.2). Per (State, destination market, material): the materials of the next `targetReserveDays`
   * of work at every yard there — the rest of the hull on the slip, then hulls of the same class —
   * less the market's stock and what is already on order, bought once. A river shipment too small
   * to pay for its barge is raised, up to what the hulls on the slip still draw. Blocked shipbuilding orders
   * whose shortfall is gone, or whose yards are, are dropped.
   */
  handleShipbuildingHullOutlook(outlook: ShipbuildingHullMaterialOutlook): void {
    const { pack } = this.worldContext;
    const goods = getGoods();
    const needs = new Map<
      string,
      { stateId: number; destination: Market; good: Good; units: number; currentHullUnits: number }
    >();
    for (const hull of outlook.hulls) {
      const state = pack.states[hull.stateId];
      const destination = getMarketById(hull.destinationMarketId);
      if (!state || state.removed || !destination) continue;
      const policy = this.getOrCreatePolicy(hull.stateId, []);
      const work = (hull.workPointsPerYear * policy.targetReserveDays) / 365;
      const currentShare = hull.remainingWorkPoints > EPSILON ? Math.min(1, work / hull.remainingWorkPoints) : 0;
      // The hulls after it stop at the State's fleet target (shipyard-build-speed.md §5.4).
      const nextWork =
        hull.hullWorkPoints > EPSILON
          ? Math.min(
              Math.max(0, work - hull.remainingWorkPoints),
              (hull.nextHullsAllowed ?? Number.POSITIVE_INFINITY) * hull.hullWorkPoints
            )
          : 0;
      for (const material of SHIPBUILDING_MATERIAL_IDS) {
        const good = goods.find(candidate => candidate.name === material);
        if (!good) continue;
        const nextHulls = nextWork > 0 ? (nextWork * hull.hullMaterials[material]) / hull.hullWorkPoints : 0;
        const units = hull.remainingMaterials[material] * currentShare + nextHulls;
        if (!(units > EPSILON)) continue;
        const key = this.getOrderKey(hull.stateId, destination.i, good.i, "shipbuilding");
        const need = needs.get(key);
        const currentHullUnits = hull.remainingMaterials[material];
        if (need) {
          need.units += units;
          need.currentHullUnits += currentHullUnits;
        } else needs.set(key, { stateId: hull.stateId, destination, good, units, currentHullUnits });
      }
    }

    const stillShort = new Set<string>();
    for (const [key, { stateId, destination, good, units, currentHullUnits }] of needs) {
      const policy = this.getOrCreatePolicy(stateId, [good.i]);
      this.refreshOpenOrderPriority(stateId, destination.i, good.i, "shipbuilding");
      if (!destination.goods[good.i]) destination.goods[good.i] = { stock: 0, price: good.value };
      const onHand =
        destination.goods[good.i].stock + this.getAssignedUnits(stateId, destination.i, good.i, "shipbuilding");
      const remainingUnits = units - onHand;
      if (remainingUnits <= EPSILON) continue;
      const unmet = this.procureUnits({
        stateId,
        destination,
        good,
        requestedUnits: remainingUnits,
        policy,
        purpose: "shipbuilding",
        // A river shipment may grow to the barge minimum, but not past the hulls on the slip: the
        // class of the hulls after them is not settled yet (§3.3).
        riverTopUpUnits: Math.max(0, currentHullUnits - onHand)
      });
      if (unmet > EPSILON) stillShort.add(key);
    }
    this.pruneBlockedShipbuildingOrders(stillShort);
  }

  /** Drops blocked shipbuilding orders whose (State, market, material) is not short after this month's outlook. */
  private pruneBlockedShipbuildingOrders(stillShort: ReadonlySet<string>): void {
    const orders = this.getOrders();
    const kept = orders.filter(
      order =>
        !hasPurpose(order, "shipbuilding") ||
        order.status !== "blocked" ||
        stillShort.has(this.getOrderKey(order.stateId, order.destinationMarketId, order.goodId, "shipbuilding"))
    );
    if (kept.length !== orders.length) setStrategicProcurementOrders(kept);
  }

  /**
   * Converts an outstanding Metallurg material shortage into its own state-funded purchase order.
   * It shares routes and caravans with other public procurement, but never coalesces with
   * shipbuilding orders, so both queues retain their own reason and priority history.
   */
  handleMetallurgMaterialDemand(demand: MetallurgMaterialProcurementDemand): void {
    if (!(demand.requestedUnits > EPSILON)) return;
    const { pack } = this.worldContext;
    const state = pack.states[demand.stateId];
    const destination = getMarketById(demand.destinationMarketId);
    const good = getGoods().find(candidate => candidate.i === demand.goodId);
    if (!state || state.removed || !destination || !good) return;

    const policy = this.getOrCreatePolicy(demand.stateId, [good.i]);
    this.refreshOpenOrderPriority(demand.stateId, destination.i, good.i, "metallurg");
    this.procureExactUnits({
      stateId: demand.stateId,
      destination,
      good,
      requestedUnits: demand.requestedUnits,
      policy,
      purpose: "metallurg"
    });
  }

  /**
   * Removes blocked Metallurg requests that no longer belong to an unfinished State order and
   * collapses historical retries to one request per State, market, and material. Burg tool
   * maintenance deliberately has no public-procurement budget, so retaining its old blocked
   * requests would both misstate military demand and keep save files needlessly large.
   */
  pruneBlockedMetallurgOrders(demands: readonly MetallurgMaterialProcurementDemand[]): void {
    const activeDemandKeys = new Set(
      demands.map(demand => this.getOrderKey(demand.stateId, demand.destinationMarketId, demand.goodId, "metallurg"))
    );
    const retainedOrders: ProcurementOrder[] = [];
    const blockedByKey = new Map<string, ProcurementOrder>();
    let changed = false;

    for (const order of this.getOrders()) {
      if (!hasPurpose(order, "metallurg") || order.status !== "blocked") {
        retainedOrders.push(order);
        continue;
      }

      const key = this.getOrderKey(order.stateId, order.destinationMarketId, order.goodId, "metallurg");
      if (!activeDemandKeys.has(key)) {
        changed = true;
        continue;
      }

      const existing = blockedByKey.get(key);
      if (!existing) {
        blockedByKey.set(key, order);
        retainedOrders.push(order);
        continue;
      }

      // Keep the newest blocked record, carrying forward the largest request and its history.
      const kept = existing.id > order.id ? existing : order;
      const discarded = kept === existing ? order : existing;
      kept.requestedUnits = rn(Math.max(kept.requestedUnits, discarded.requestedUnits), 2);
      kept.priorityCycles = Math.max(kept.priorityCycles ?? 1, discarded.priorityCycles ?? 1);
      if (kept === order) {
        const index = retainedOrders.indexOf(existing);
        retainedOrders[index] = order;
        blockedByKey.set(key, order);
      }
      changed = true;
    }

    if (changed) setStrategicProcurementOrders(retainedOrders);
  }

  reconcileCaravans(arrived: readonly Caravan[], lost: readonly Caravan[]): void {
    const orders = this.getOrders();
    for (const caravan of arrived) this.reconcileCaravan(caravan, orders, "fulfilled");
    for (const caravan of lost) this.reconcileCaravan(caravan, orders, "blocked");
  }

  private reconcileCaravan(
    caravan: Caravan,
    orders: readonly ProcurementOrder[],
    outcome: "fulfilled" | "blocked"
  ): void {
    for (const payload of caravan.payload) {
      const orderId = payload.strategicProcurementOrderId;
      if (orderId === undefined) continue;
      const order = orders.find(candidate => candidate.id === orderId);
      if (!order || order.caravanId !== caravan.i || order.status !== "inTransit") continue;

      if (outcome === "fulfilled") {
        order.fulfilledUnits = rn(order.fulfilledUnits + payload.units, 2);
        order.status = "fulfilled";
        order.blockedReason = undefined;
        if (hasPurpose(order, "shipbuilding")) this.sellToMarket(order, payload.units, "procurement.shipbuildingSale");
        // A forge's inputs too: the town's workshop buys them from the market's stock
        // (docs/plan/market-stock-draw-payments.md §3.3).
        else if (hasPurpose(order, "metallurg")) this.sellToMarket(order, payload.units, "procurement.metallurgSale");
      } else {
        order.status = "blocked";
        order.blockedReason = "noRoute";
      }
    }
  }

  private procureExactUnits({
    stateId,
    destination,
    good,
    requestedUnits,
    policy,
    purpose
  }: {
    stateId: number;
    destination: Market;
    good: Good;
    requestedUnits: number;
    policy: StrategicGoodsPolicy;
    purpose: ProcurementOrderPurpose;
  }): void {
    this.consolidateBlockedOrder(stateId, destination.i, good.i, purpose);
    const assignedUnits = this.getAssignedUnits(stateId, destination.i, good.i, purpose);
    const remainingUnits = requestedUnits - assignedUnits;
    if (remainingUnits <= EPSILON) return;
    this.procureUnits({ stateId, destination, good, requestedUnits: remainingUnits, policy, purpose });
  }

  private getAssignedUnits(
    stateId: number,
    destinationMarketId: number,
    goodId: number,
    purpose: ProcurementOrderPurpose
  ): number {
    return this.getOrders()
      .filter(
        order =>
          order.stateId === stateId &&
          order.destinationMarketId === destinationMarketId &&
          order.goodId === goodId &&
          hasPurpose(order, purpose) &&
          (order.status === "open" || order.status === "assigned" || order.status === "inTransit")
      )
      .reduce((sum, order) => sum + Math.max(0, order.requestedUnits - order.fulfilledUnits), 0);
  }

  private procureUnits({
    stateId,
    destination,
    good,
    requestedUnits,
    policy,
    purpose,
    riverTopUpUnits = 0
  }: {
    stateId: number;
    destination: Market;
    good: Good;
    requestedUnits: number;
    policy: StrategicGoodsPolicy;
    purpose: ProcurementOrderPurpose;
    /**
     * How many units this call may buy in all when a river shipment is raised to the barge minimum
     * (docs/plan/shipyard-hull-material-orders.md §3.3); 0 never raises one.
     */
    riverTopUpUnits?: number;
  }): number {
    let remainingUnits = requestedUnits;

    const candidates = this.buildCandidates(destination, good, policy);
    const ranked = rankStrategicProcurementCandidates(candidates, policy.foreignProcurement) as CandidateWithRoute[];
    if (!ranked.length) {
      this.createBlockedOrder({
        stateId,
        destinationMarketId: destination.i,
        goodId: good.i,
        requestedUnits: remainingUnits,
        reason: this.getBlockedReason(candidates, policy.foreignProcurement),
        purpose
      });
      return remainingUnits;
    }

    let remainingBlockedReason: ProcurementOrderBlockedReason | undefined;
    for (const candidate of ranked) {
      if (remainingUnits <= EPSILON) break;
      let units = Math.min(remainingUnits, candidate.availableUnits);
      if (this.isBelowRiverCargoMinimum(candidate, units)) {
        const minimumUnits = this.getRiverCargoMinimumUnits(candidate);
        // Ship more of what the hull will draw anyway, up to the barge minimum, if the hull needs it.
        const allowedUnits = Math.min(candidate.availableUnits, riverTopUpUnits - (requestedUnits - remainingUnits));
        if (minimumUnits > allowedUnits + EPSILON) {
          remainingBlockedReason = "belowRiverCargoMinimum";
          continue;
        }
        units = minimumUnits;
      }
      const order = this.createOrder({
        stateId,
        destinationMarketId: destination.i,
        goodId: good.i,
        requestedUnits: units,
        maxLandedUnitPrice: candidate.landedUnitPrice,
        sourceMarketId: candidate.sourceMarketId,
        purpose
      });

      const treasury = this.worldContext.pack.states[stateId]?.treasury ?? 0;
      const totalCost = candidate.landedUnitPrice * units;
      if (treasury + EPSILON < totalCost) {
        this.discardOrder(order.id);
        remainingBlockedReason = "insufficientTreasury";
        break;
      }

      const source = getMarketById(candidate.sourceMarketId);
      const sourceGood = source?.goods[good.i];
      if (!source || !sourceGood || sourceGood.stock + EPSILON < units) {
        this.discardOrder(order.id);
        remainingBlockedReason = "noDomesticSupply";
        continue;
      }

      // A caravan that could not leave (a river leg with no free barge, most often) makes no deal.
      // The order is still discarded rather than never made, so order ids run as before.
      const ready = Caravans.checkStrategicDispatch({
        sourceMarketId: source.i,
        destinationMarketId: destination.i,
        goodId: good.i,
        units,
        routeSegments: candidate.route.segments
      });
      const spawned =
        "ready" in ready
          ? Caravans.spawnStrategicProcurementWithReason(
              this.createDeal({
                source,
                destination,
                good,
                units,
                landedUnitPrice: candidate.landedUnitPrice,
                order,
                purpose
              }),
              candidate.route.segments
            )
          : ready;
      if (!("caravan" in spawned)) {
        // Ask the dispatching market for a barge, as trade cargo that found none does.
        if (spawned.riverShortfall)
          MerchantTransportAssets.recordStrategicRiverShortfall(
            spawned.riverShortfall.marketId,
            `${destination.i}:${good.i}:${purpose}`,
            spawned.riverShortfall.cargoSlots
          );
        if ("ready" in ready) getDeals().pop();
        this.discardOrder(order.id);
        remainingBlockedReason = spawned.riverShortfall ? "noRiverBarge" : "noRoute";
        continue;
      }

      setStock(sourceGood, good.i, rn(Math.max(0, sourceGood.stock - units), 2), "procurement.strategicDispatch");
      markRetailInventoryDirty(source.i);
      const state = this.worldContext.pack.states[stateId];
      if (state)
        this.payForProcurement(
          state,
          stateId,
          source,
          sourceGood.price,
          units,
          totalCost,
          candidate.freightPerUnit,
          spawned.caravan
        );
      registerStrategicProcurementExpense(stateId, totalCost);
      order.status = "inTransit";
      order.caravanId = spawned.caravan.i;
      remainingUnits -= units;
    }

    if (remainingUnits > EPSILON) {
      this.createBlockedOrder({
        stateId,
        destinationMarketId: destination.i,
        goodId: good.i,
        requestedUnits: remainingUnits,
        reason: remainingBlockedReason ?? "noDomesticSupply",
        purpose
      });
    }
    return Math.max(0, remainingUnits);
  }

  /**
   * Debug commands `debug.procurement.order` (`pay`) and `debug.trade.dispatch` in caravan mode
   * (docs/plan/simulation-debug-commands.md §5.6): one order of purpose `debug` and one caravan,
   * through the same route, deal and caravan as a shipbuilding order. The whole source stock may
   * go (no safety reserve); `units` is cut to it. `ignorePolicy` lifts the foreign-procurement
   * mode, the enemy embargo and the day limit. `ignoreTreasury` tops the treasury up by the
   * shortfall from outside (channel `debug`) after the caravan has left. Without `pay` no money
   * moves. Nothing is written when it fails; the reason says where it stopped.
   */
  debugDispatch(input: {
    stateId: number;
    destination: Market;
    good: Good;
    units: number;
    sourceMarketId?: number;
    pay: boolean;
    ignoreTreasury?: boolean;
    ignorePolicy?: boolean;
  }): DebugDispatchOutcome {
    const { stateId, destination, good } = input;
    const stored = getStrategicGoodsPolicies().find(policy => policy.stateId === stateId);
    const base: StrategicGoodsPolicy = stored ?? { stateId, goodIds: [], ...DEFAULT_POLICY };
    const policy: StrategicGoodsPolicy = input.ignorePolicy
      ? { ...base, foreignProcurement: "unrestricted", maxProcurementDays: Number.POSITIVE_INFINITY }
      : base;
    const stockOf = (candidate: CandidateWithRoute) =>
      getMarketById(candidate.sourceMarketId)?.goods[good.i]?.stock ?? 0;
    const candidates = this.buildCandidates(destination, good, policy).filter(
      candidate => input.sourceMarketId === undefined || candidate.sourceMarketId === input.sourceMarketId
    );
    const stocked = candidates.filter(candidate => stockOf(candidate) > EPSILON);
    const permitted = input.ignorePolicy
      ? stocked.toSorted((a, b) => a.landedUnitPrice - b.landedUnitPrice || a.sourceMarketId - b.sourceMarketId)
      : (rankStrategicProcurementCandidates(stocked, policy.foreignProcurement) as CandidateWithRoute[]);
    const candidate = permitted[0];
    if (!candidate) {
      if (stocked.length) return { reason: "foreignPolicy" };
      const sources =
        input.sourceMarketId === undefined
          ? getMarkets().filter(market => market.i !== destination.i)
          : [getMarketById(input.sourceMarketId)].filter((market): market is Market => !!market);
      const anyStock = sources.some(market => (market.goods[good.i]?.stock ?? 0) > EPSILON);
      return { reason: anyStock ? "noRoute" : "noSupply" };
    }

    const source = getMarketById(candidate.sourceMarketId)!;
    const sourceGood = source.goods[good.i];
    const units = rn(Math.min(input.units, sourceGood.stock), 2);
    if (!(units > EPSILON)) return { reason: "noSupply", sourceMarketId: source.i };
    const state = this.worldContext.pack.states[stateId];
    const treasury = state?.treasury ?? 0;
    const totalCost = candidate.landedUnitPrice * units;
    const topUp = input.pay && treasury + EPSILON < totalCost ? rn(totalCost - treasury, 2) : 0;
    if (topUp > 0 && !input.ignoreTreasury) return { reason: "noTreasury", sourceMarketId: source.i };

    const order = this.createOrder({
      stateId,
      destinationMarketId: destination.i,
      goodId: good.i,
      requestedUnits: units,
      maxLandedUnitPrice: candidate.landedUnitPrice,
      sourceMarketId: source.i,
      purpose: "debug"
    });
    const deal = this.createDeal({
      source,
      destination,
      good,
      units,
      landedUnitPrice: candidate.landedUnitPrice,
      order,
      purpose: "debug"
    });
    const spawned = Caravans.spawnStrategicProcurementWithReason(deal, candidate.route.segments);
    if (!("caravan" in spawned)) {
      getDeals().pop();
      this.discardOrder(order.id);
      setNextStrategicProcurementOrderId(order.id);
      return {
        reason: spawned.reason,
        sourceMarketId: source.i,
        modes: [...new Set(candidate.route.segments.map(segment => segment.type))]
      };
    }

    setStock(
      sourceGood,
      good.i,
      rn(Math.max(0, sourceGood.stock - units), 2),
      input.pay ? "procurement.strategicDispatch" : "debug.dispatch"
    );
    markRetailInventoryDirty(source.i);
    if (input.pay && state) {
      if (topUp > 0) {
        setStateCash(state, rn(treasury + topUp, 2), "debug");
        postExternal(-topUp, "debug");
      }
      this.payForProcurement(
        state,
        stateId,
        source,
        sourceGood.price,
        units,
        totalCost,
        candidate.freightPerUnit,
        spawned.caravan
      );
      registerStrategicProcurementExpense(stateId, totalCost);
    }
    order.status = "inTransit";
    order.caravanId = spawned.caravan.i;
    return {
      orderId: order.id,
      caravanId: spawned.caravan.i,
      sourceMarketId: source.i,
      units,
      landedUnitPrice: rn(candidate.landedUnitPrice, 2),
      treasuryTopUp: topUp
    };
  }

  /** Debug command `debug.procurement.setPolicy`: the State's foreign-procurement mode (a new policy gets the defaults). */
  setForeignProcurementForDebug(stateId: number, mode: ForeignProcurementMode): boolean {
    const policy = this.getOrCreatePolicy(stateId, []);
    const changed = policy.foreignProcurement !== mode;
    policy.foreignProcurement = mode;
    // A slice without the array hands out a fresh one: store it.
    setStrategicGoodsPolicies(getStrategicGoodsPolicies().includes(policy) ? getStrategicGoodsPolicies() : [policy]);
    return changed;
  }

  private buildCandidates(destination: Market, good: Good, policy: StrategicGoodsPolicy): CandidateWithRoute[] {
    const { pack } = this.worldContext;
    const candidates: CandidateWithRoute[] = [];

    // A market winding down to be dissolved takes no new trade (market-founding-viability.md §3.2).
    if (destination.dissolving) return candidates;
    for (const source of getMarkets()) {
      if (source.i === destination.i || source.dissolving) continue;
      const sourceGood = source.goods[good.i];
      if (!sourceGood) continue;

      const relationship = getStrategicMarketRelationship(destination, source, pack.burgs, pack.states);
      const availableUnits = Math.max(0, sourceGood.stock * (1 - SUPPLIER_SAFETY_RESERVE_FACTOR));
      const route = this.getRoute(source, destination);
      if (!route || route.durationDays > policy.maxProcurementDays) continue;

      const sourceBurg = pack.burgs[source.centerBurgId];
      const salesTax = sourceBurg?.state ? (pack.states[sourceBurg.state]?.salesTax ?? 0) : 0;
      const freightPerUnit = getTransportCost(route.distance * this.worldContext.distanceScale, good, route.segments);
      const landedUnitPrice = sourceGood.price + sourceGood.price * salesTax + freightPerUnit;
      candidates.push({
        sourceMarketId: source.i,
        sourceStateId: getMarketStateId(source, pack.burgs),
        relationship,
        landedUnitPrice,
        durationDays: route.durationDays,
        availableUnits,
        route,
        freightPerUnit
      });
    }

    return candidates;
  }

  private getRoute(source: Market, destination: Market): ProcurementRoute | null {
    const { pack } = this.worldContext;
    const sourceBurg = pack.burgs[source.centerBurgId];
    const destinationBurg = pack.burgs[destination.centerBurgId];
    if (!sourceBurg || !destinationBurg || sourceBurg.i === destinationBurg.i) return null;

    const routePath = TradeRoutePlanner.findRoutePath(sourceBurg.cell, destinationBurg.cell);
    const segments: TradeRouteSegment[] = routePath?.segments?.length
      ? routePath.segments.map(segment => ({
          type: segment.type,
          points: segment.points.map(([x, y]) => [x, y]),
          pavedShare: segment.pavedShare
        }))
      : [
          {
            type: "land",
            points: [
              [sourceBurg.x, sourceBurg.y],
              [destinationBurg.x, destinationBurg.y]
            ]
          }
        ];
    const distance = getRouteDistanceMapUnits(segments);
    if (distance <= 0) return null;
    return { segments, distance, durationDays: calculateRouteDurationDays(segments, this.worldContext.distanceScale) };
  }

  private getOrCreatePolicy(stateId: number, goodIds: number[]): StrategicGoodsPolicy {
    const policies = getStrategicGoodsPolicies();
    const existing = policies.find(policy => policy.stateId === stateId);
    if (existing) {
      existing.goodIds = Array.from(new Set([...existing.goodIds, ...goodIds]));
      return existing;
    }

    const policy: StrategicGoodsPolicy = { stateId, goodIds: [...goodIds], ...DEFAULT_POLICY };
    policies.push(policy);
    return policy;
  }

  private createOrder(order: Omit<ProcurementOrder, "id" | "fulfilledUnits" | "status">): ProcurementOrder {
    const orders = getStrategicProcurementOrders();
    const nextId = getNextStrategicProcurementOrderId();
    setNextStrategicProcurementOrderId(nextId + 1);
    const created: ProcurementOrder = { id: nextId, fulfilledUnits: 0, status: "open", priorityCycles: 1, ...order };
    orders.push(created);
    return created;
  }

  private refreshOpenOrderPriority(
    stateId: number,
    destinationMarketId: number,
    goodId: number,
    purpose: ProcurementOrderPurpose
  ): void {
    for (const order of this.getOrders()) {
      if (
        order.stateId !== stateId ||
        order.destinationMarketId !== destinationMarketId ||
        order.goodId !== goodId ||
        !hasPurpose(order, purpose) ||
        (order.status !== "open" &&
          order.status !== "assigned" &&
          order.status !== "inTransit" &&
          order.status !== "blocked")
      ) {
        continue;
      }
      order.priorityCycles = (order.priorityCycles ?? 1) + 1;
    }
  }

  private createBlockedOrder({
    stateId,
    destinationMarketId,
    goodId,
    requestedUnits,
    reason,
    purpose
  }: {
    stateId: number;
    destinationMarketId: number;
    goodId: number;
    requestedUnits: number;
    reason: ProcurementOrderBlockedReason;
    purpose: ProcurementOrderPurpose;
  }): ProcurementOrder {
    const existing = this.consolidateBlockedOrder(stateId, destinationMarketId, goodId, purpose);
    if (existing) {
      existing.requestedUnits = rn(Math.max(0, requestedUnits), 2);
      existing.blockedReason = reason;
      return existing;
    }

    const order = this.createOrder({
      stateId,
      destinationMarketId,
      goodId,
      requestedUnits: rn(Math.max(0, requestedUnits), 2),
      maxLandedUnitPrice: 0,
      blockedReason: reason,
      purpose
    });
    order.status = "blocked";
    return order;
  }

  private getOrderKey(
    stateId: number,
    destinationMarketId: number,
    goodId: number,
    purpose: ProcurementOrderPurpose
  ): string {
    return `${stateId}:${destinationMarketId}:${goodId}:${purpose}`;
  }

  /** Returns the single retained blocked order for a demand tuple, if one exists. */
  private consolidateBlockedOrder(
    stateId: number,
    destinationMarketId: number,
    goodId: number,
    purpose: ProcurementOrderPurpose
  ): ProcurementOrder | undefined {
    const matches = this.getOrders().filter(
      order =>
        order.stateId === stateId &&
        order.destinationMarketId === destinationMarketId &&
        order.goodId === goodId &&
        hasPurpose(order, purpose) &&
        order.status === "blocked"
    );
    if (!matches.length) return undefined;

    const retained = matches.toSorted((left, right) => right.id - left.id)[0];
    if (matches.length === 1) return retained;

    for (const order of matches) {
      if (order === retained) continue;
      retained.requestedUnits = rn(Math.max(retained.requestedUnits, order.requestedUnits), 2);
      retained.priorityCycles = Math.max(retained.priorityCycles ?? 1, order.priorityCycles ?? 1);
    }
    setStrategicProcurementOrders(this.getOrders().filter(order => !matches.includes(order) || order === retained));
    return retained;
  }

  /**
   * Shipbuilding and forge materials a State brought in go into the market's stock, from which its yard
   * or the town's workshop buys them (Markets.tryConsumeShipbuildingMaterials, the workshops' recipe
   * purchases): the market buys them of the State on arrival at its own price, as far as its cash goes
   * (docs/plan/unpaid-payments.md §3.4, market-stock-draw-payments.md §3.3).
   */
  private sellToMarket(order: ProcurementOrder, units: number, channel: string): void {
    const state = this.worldContext.pack.states[order.stateId];
    const market = getMarketById(order.destinationMarketId);
    const price = market?.goods[order.goodId]?.price ?? 0;
    if (!state || state.removed || !market?.marketTreasury || !(units > 0) || !(price > 0)) return;
    const paid = rn(Math.min(units * price, Math.max(0, market.marketTreasury.balance)), 2);
    if (!(paid > 0)) return;
    postMarketCash(market.marketTreasury, -paid, channel);
    postStateCash(state, paid, channel);
  }

  /**
   * The State pays for what it bought as the caravan leaves: the goods to the selling market,
   * whose stock they were, and the carriage to whoever carries them (docs/plan/unpaid-payments.md
   * §3.2). The order was priced, and the treasury checked, at the landed price, so the State pays
   * all of it; the sales tax in it is the Deal's, settled with the seller's State (taxes-generator).
   */
  private payForProcurement(
    state: { treasury?: number },
    stateId: number,
    source: Market,
    unitPrice: number,
    units: number,
    totalCost: number,
    freightPerUnit: number,
    caravan: Caravan
  ): void {
    const freight = freightPerUnit * units;
    setStateCash(state, rn(Math.max(0, (state.treasury ?? 0) - (totalCost - freight)), 2), "procurement.strategic");
    source.marketTreasury ??= { balance: 0 };
    postMarketCash(source.marketTreasury, unitPrice * units, "procurement.strategic");
    payDepartureFreight(caravan, { stateId, freightUnitCost: freightPerUnit });
  }

  private discardOrder(orderId: number): void {
    setStrategicProcurementOrders(this.getOrders().filter(order => order.id !== orderId));
  }

  private createDeal({
    source,
    destination,
    good,
    units,
    landedUnitPrice,
    order,
    purpose
  }: {
    source: Market;
    destination: Market;
    good: Good;
    units: number;
    landedUnitPrice: number;
    order: ProcurementOrder;
    purpose: ProcurementOrderPurpose;
  }): Deal {
    const sourceBurg = this.worldContext.pack.burgs[source.centerBurgId];
    const salesTax = sourceBurg?.state ? (this.worldContext.pack.states[sourceBurg.state]?.salesTax ?? 0) : 0;
    const deals = getDeals();
    const deal: Deal = {
      i: deals.length,
      seller: source.i,
      sellerType: "market",
      buyer: destination.i,
      buyerType: "market",
      good: good.i,
      units: rn(units, 2),
      price: rn(landedUnitPrice, 2),
      tax: rn(source.goods[good.i].price * salesTax * units, 2),
      purpose:
        purpose === "metallurg"
          ? "metallurgProcurement"
          : purpose === "debug"
            ? "debugProcurement"
            : "strategicProcurement",
      payerStateId: order.stateId,
      strategicProcurementOrderId: order.id
    };
    deals.push(deal);
    return deal;
  }

  /**
   * Before steam a river barge is built for the trip and broken up downstream, so a shipment by
   * river waits until its freight at least pays the wrights who build the barge.
   */
  private isBelowRiverCargoMinimum(candidate: CandidateWithRoute, units: number): boolean {
    const source = this.getOneWayRiverSource(candidate);
    return !!source && candidate.freightPerUnit * units + EPSILON < getRiverBargeWages(source);
  }

  /** The fewest units whose freight pays the barge, rounded up to the two decimals of market stock. */
  private getRiverCargoMinimumUnits(candidate: CandidateWithRoute): number {
    const source = this.getOneWayRiverSource(candidate);
    if (!source) return 0;
    if (!(candidate.freightPerUnit > 0)) return Number.POSITIVE_INFINITY;
    return Math.ceil((getRiverBargeWages(source) / candidate.freightPerUnit) * 100 - EPSILON) / 100;
  }

  /** The dispatching market when the route has a river leg and its barges are built for one trip. */
  private getOneWayRiverSource(candidate: CandidateWithRoute): Market | undefined {
    if (!candidate.route.segments.some(segment => segment.type === "river")) return undefined;
    const source = getMarketById(candidate.sourceMarketId);
    return source && isOneWayRiverCraftEra(source.i) ? source : undefined;
  }

  private getBlockedReason(
    candidates: readonly CandidateWithRoute[],
    foreignProcurement: ForeignProcurementMode
  ): ProcurementOrderBlockedReason {
    if (candidates.some(candidate => candidate.relationship === "enemy")) return "foreignPolicy";
    if (candidates.length) return "noDomesticSupply";
    if (foreignProcurement === "domesticOnly") return "noDomesticSupply";
    return "noRoute";
  }
}

export const StrategicProcurement = new StrategicProcurementModule();
