/**
 * Merchant transport: the carts, barges and ships of each market, and their bookings.
 *
 * This file is the public entry and owns whether a finite sea fleet is in force
 * (`waterAssetModeActive`); the parts in `merchantTransportAssets/` are given its value.
 */

import {
  setMerchantTransportLedgers,
  setNextTransportReservationId,
  setTransportReservations
} from "@/extensions/economy/economyContext";
import type { ShipbuildingMerchantHullSnapshot } from "@/extensions/hostTypes";
import type {
  Caravan,
  MerchantLandAssetBalance,
  MerchantTransportLedger,
  TradeRouteSegment,
  TransportAllocation,
  TransportReservation
} from "./marketTypes";
import type { MerchantTransportAssetAvailability } from "./merchantTransportAssets/availability";
import {
  getAvailability,
  getAvailableLandConvoy,
  getFleetCapacitySlots,
  getHireableLandCapacitySlots,
  getLargestAvailableLandCapacity,
  getLargestAvailableRouteCapacity
} from "./merchantTransportAssets/availability";
import type { BallastDeparture } from "./merchantTransportAssets/ballastSailings";
import { repositionIdleHulls } from "./merchantTransportAssets/ballastSailings";
import { reconcileMerchantHulls } from "./merchantTransportAssets/hullReconciliation";
import { topUpFleetsFromExportDemand } from "./merchantTransportAssets/landFleet";
import { refreshLocalCarriers, takeHiredVehicleAverage } from "./merchantTransportAssets/landHire";
import {
  addAvailableLandAssets,
  releaseIdleLandAssets,
  transferLandAssets
} from "./merchantTransportAssets/landTransfers";
import { ensureLedger, getDispatcherMarketId } from "./merchantTransportAssets/ledgers";
import type { TransportItinerary, TransportReservationResult } from "./merchantTransportAssets/reservation";
import {
  cancelReservation,
  departReservation,
  getReservation,
  reserveTransport
} from "./merchantTransportAssets/reservation";
import {
  addAvailableRiverAssets,
  recordRiverBargeShortfall,
  recordStrategicRiverShortfall,
  takeRiverBargeTarget
} from "./merchantTransportAssets/riverBarges";
import {
  ballastInboundSlotsToBurg,
  describeFreeHulls,
  getCharterableSeaCapacitySlots,
  getSeaRoomCapacitySlots,
  getSeaRoomHulls
} from "./merchantTransportAssets/seaRoom";
import {
  peekSeaShortfallByPortMarket,
  peekSeaShortfallEntries,
  peekSeaShortfallPort,
  recordSeaHullShortfall,
  recordTownSeaHullWait,
  takeSeaHullShortfall
} from "./merchantTransportAssets/seaShortfall";
import type { SettlementOutcome } from "./merchantTransportAssets/settlement";
import { recoverMaintenance, settleCaravan } from "./merchantTransportAssets/settlement";
import { requestMerchantHullSnapshot } from "./merchantTransportAssets/shipbuildingRequests";

export type { MerchantTransportAssetAvailability } from "./merchantTransportAssets/availability";
export {
  computeLandFleetNeedCounts,
  computeLandFleetSeedCounts,
  estimateMarketAnnualExportCargoSlots
} from "./merchantTransportAssets/landFleet";
export { LAND_HIRE_FREIGHT_MULTIPLIER, LAND_HIRE_SHARE } from "./merchantTransportAssets/landHire";
export type { TransportReservationResult } from "./merchantTransportAssets/reservation";
export { isOneWayRiverCraftEra, RIVER_BARGE_CARGO_CAPACITY_SLOTS } from "./merchantTransportAssets/riverBarges";

/**
 * Owns all mutation rules for durable market transport assets. Caravans only receive a
 * reservation id, so callers cannot accidentally duplicate an asset between shipments.
 */
export class MerchantTransportAssetsModule {
  /** True only while Shipbuilding has published a current merchant-hull snapshot. */
  private waterAssetModeActive = false;

  ensureLedger(marketId: number): MerchantTransportLedger | null {
    return ensureLedger(marketId);
  }

  /**
   * After A0 flow cycles accumulate, grow each market's land fleet toward measured/soft
   * annual export slots. Never reduces assets or cancels reservations.
   */
  topUpFleetsFromExportDemand(): void {
    topUpFleetsFromExportDemand();
  }

  /** Reconciles Economy references without duplicating Shipbuilding's individual hull records. */
  reconcileMerchantHulls(hulls: readonly ShipbuildingMerchantHullSnapshot[]): void {
    this.waterAssetModeActive = true;
    reconcileMerchantHulls(hulls);
  }

  setWaterAssetModeActive(active: boolean): void {
    this.waterAssetModeActive = active;
  }

  /** True while Shipbuilding has published a merchant-hull snapshot (finite sea fleet mode). */
  isWaterAssetModeActive(): boolean {
    return this.waterAssetModeActive;
  }

  requestMerchantHullSnapshot(): void {
    if (!requestMerchantHullSnapshot()) this.waterAssetModeActive = false;
  }

  getDispatcherMarketId(caravan: Pick<Caravan, "seller" | "sellerType">): number | null {
    return getDispatcherMarketId(caravan);
  }

  reserve(
    dispatcherMarketId: number,
    caravanId: number,
    allocations: readonly TransportAllocation[],
    itinerary?: TransportItinerary
  ): TransportReservationResult | null {
    return reserveTransport(dispatcherMarketId, caravanId, allocations, itinerary, this.waterAssetModeActive);
  }

  depart(reservationId: number): void {
    departReservation(reservationId);
  }

  cancel(reservationId: number): void {
    cancelReservation(reservationId);
  }

  /**
   * Ends a caravan's use of its vehicles. Arrived, they are free again; lost on the way (its cargo
   * spoiled away), they come home through repair. Raided by bandits or soldiers (TradeSecurity),
   * the market's own convoys are gone with the horses it paid for: raiders drove off the teams and
   * kept or burnt the carts (port-freight-queue-and-warehouses.md §10.21). Hired vehicles were their
   * carriers' loss. A raided barge is gone too; a raided hull goes to repair as a lost one does.
   */
  settleCaravan(
    caravan: Pick<Caravan, "transportReservationId"> & Partial<Pick<Caravan, "buyer" | "buyerType">>,
    outcome: SettlementOutcome
  ): void {
    settleCaravan(caravan, outcome);
  }

  recoverMaintenance(deltaDays: number): void {
    recoverMaintenance(deltaDays);
  }

  getAvailability(marketId: number): MerchantTransportAssetAvailability[] {
    return getAvailability(marketId);
  }

  /** Plan a port consignment's road convoy from free vehicles first, then remaining hire capacity. */
  getAvailableLandConvoy(marketId: number, slots: number, draftAnimalId: string): TransportAllocation[] | null {
    return getAvailableLandConvoy(marketId, slots, draftAnimalId);
  }

  /** Largest single ready land vehicle for a route; callers use it to form a shippable partial manifest. */
  getLargestAvailableLandCapacity(marketId: number, draftAnimalId: string): number {
    return getLargestAvailableLandCapacity(marketId, draftAnimalId);
  }

  /**
   * Counts the carts and teams the market's countryside and towns lend for hire: the burg floor
   * that used to be handed to the merchants free, or more where the countryside is large (§10.14),
   * and how many of them field work leaves free this month (§10.27).
   */
  refreshLocalCarriers(marketId: number): void {
    refreshLocalCarriers(marketId);
  }

  /** Cargo slots of the land vehicles the market may hire at once (`hireCap` of each kind). */
  getHireableLandCapacitySlots(marketId: number, draftAnimalId: string): number {
    return getHireableLandCapacitySlots(marketId, draftAnimalId);
  }

  /**
   * Cargo slots the market's whole fleet of one mode carries at once, out on the road or not;
   * vehicles in repair do not count (long-distance-merchant-reach-capital.md §17).
   */
  getFleetCapacitySlots(marketId: number, mode: "land" | "sea", draftAnimalId: string): number {
    return getFleetCapacitySlots(marketId, mode, draftAnimalId);
  }

  /**
   * Cargo slots of other markets' free hulls lying at the ports of `portMarketId` (by default the
   * market's own). A merchant without a ship of his own paid freight on whatever ship lay in port
   * (port-freight-queue-and-warehouses.md §4.2); a market without a port charters at the port its
   * cargo sails from (§10.7).
   */
  getCharterableSeaCapacitySlots(marketId: number, portMarketId: number = marketId): number {
    return getCharterableSeaCapacitySlots(marketId, portMarketId);
  }

  /**
   * Cargo slots of the hulls an exporter can load at the port its sea leg leaves from now (§4.2,
   * §10.6): free hulls of any owner lying there, and its own hulls coming in — sailing there in
   * ballast, or lying free within a month's passage, as they sail home for its cargo. A hull at sea
   * with cargo does not count: she ends her voyage at the far port and serves the cargo there or
   * comes back in ballast. Its own hulls lying farther off serve the cargo where they lie.
   */
  getSeaRoomCapacitySlots(marketId: number, portMarketId: number = marketId, portBurgId?: number): number {
    return getSeaRoomCapacitySlots(marketId, portMarketId, portBurgId);
  }

  /** Physical hulls behind booking room; shared hull IDs prevent two exporters booking one ship. */
  getSeaRoomHulls(marketId: number, portMarketId: number = marketId, portBurgId?: number) {
    return getSeaRoomHulls(marketId, portMarketId, portBurgId);
  }

  /**
   * Hired vehicles of one kind the market kept on the road on average since the last call, and
   * resets the count. The market orders that many of its own (§3.2).
   */
  takeHiredVehicleAverage(marketId: number, assetId: MerchantLandAssetBalance["assetId"], cycleDays: number): number {
    return takeHiredVehicleAverage(marketId, assetId, cycleDays);
  }

  /**
   * Free hulls set out in ballast for the ports where sea cargo waits or is expected, as tramp ships
   * went where freight ran high, and to the ports a harvest or a season's trade was known to fill
   * (§4.5, §10.10). `demandSlots` gives each market's sea cargo, by the market whose port it sails
   * from: what waits for a ship, or about a month's usual departures where that is more.
   *
   * A hull takes cargo only where she lies (§10.6), and one that can find a freight where she lies
   * takes it first: a port keeps as many of its free hulls as its own demand fills, its owner's own
   * first, and only the rest may sail. A hull lying at a foreign port for two weeks sails home if
   * her owner has demand, or else to the port with the most demand for its distance, so ships that
   * delivered where no freight offers do not pile up there (§10.8). A laid-up hull at her home
   * port, beyond what the port's demand keeps, puts out the same way once freight offers. One that
   * finds nowhere to go for two months goes home to lie up. Runs every day. The passage takes its
   * days and the hull is out of use meanwhile. Ownership and home port stay. Returns the departures.
   */
  repositionIdleHulls(
    demandSlots: ReadonlyMap<number, number>,
    portOf: (marketId: number) => number | undefined
  ): BallastDeparture[] {
    if (!this.waterAssetModeActive) return [];
    return repositionIdleHulls(demandSlots, portOf);
  }

  /**
   * Free hulls, of any owner, lying at the port town `burgId` and at any port of `portMarketId`
   * (where the sea leg may take them, `isFreeAt`). For the hull-wait diagnosis (shipbuilding-viability.md §9.7 4).
   */
  describeFreeHulls(
    burgId: number | undefined,
    portMarketId: number | undefined
  ): Record<"freeAtBurg" | "freeAtMarket", { count: number; slots: number; largest: number }> {
    return describeFreeHulls(burgId, portMarketId);
  }

  /** Cargo slots of hulls sailing in ballast to the port town `burgId` (shipbuilding-viability.md §3). */
  ballastInboundSlotsToBurg(burgId: number): number {
    return ballastInboundSlotsToBurg(burgId);
  }

  /** Whether sea legs need one of the market's own hulls (Shipbuilding publishes a finite fleet). */
  needsOwnHulls(): boolean {
    return this.waterAssetModeActive;
  }

  /**
   * Sea cargo that could not be booked for want of hulls since the last replenishment (§17), and
   * the port burg its sea leg leaves from when known (§10.7).
   */
  recordSeaHullShortfall(marketId: number, cargoSlots: number, portBurgId?: number): void {
    recordSeaHullShortfall(marketId, cargoSlots, portBurgId);
  }

  /** Town cargo that waited in port for a hull: it orders one as trade's shortfall does (§9.7 3). */
  recordTownSeaHullWait(marketId: number, cargoSlots: number, portBurgId: number): void {
    recordTownSeaHullWait(marketId, cargoSlots, portBurgId);
  }

  /**
   * The sea shortfall recorded since the last replenishment, left in place, by the market whose
   * port the cargo sails from. Shortfall with no known port stays with the exporting market.
   */
  peekSeaShortfallByPortMarket(): Map<number, number> {
    return peekSeaShortfallByPortMarket();
  }

  /** The sea shortfall left in place, by exporting market and, when known, the port it sails from. */
  peekSeaShortfallEntries(): { marketId: number; portBurgId?: number; slots: number }[] {
    return peekSeaShortfallEntries();
  }

  /** The port burg most of the market's unbooked sea cargo, and town cargo waiting for a hull, would have sailed from. */
  peekSeaShortfallPort(marketId: number): number | undefined {
    return peekSeaShortfallPort(marketId);
  }

  /** Reads and resets the sea shortfall recorded since the last replenishment. */
  takeSeaHullShortfall(marketId: number): number {
    return takeSeaHullShortfall(marketId);
  }

  /**
   * The largest shipment that can be assigned without bypassing a physical mode's capacity. With
   * `awaitVessel`, sea and river cargo is packed for a vessel even when none is free now: it goes
   * down to the port or landing and waits there, as cargo lay on the quay for the next sailing.
   * Waiting sea cargo draws idle hulls to the port, and waiting river cargo has a barge built for
   * it (port-freight-queue-and-warehouses.md §4.1, §10.11). The load is then sized to the largest
   * merchant hull afloat, or to a barge.
   */
  getLargestAvailableRouteCapacity(
    marketId: number,
    routeSegments: readonly TradeRouteSegment[],
    draftAnimalId: string,
    options: { awaitVessel?: boolean } = {}
  ): number {
    return getLargestAvailableRouteCapacity(marketId, routeSegments, draftAnimalId, options, this.waterAssetModeActive);
  }

  getReservation(reservationId: number | undefined): TransportReservation | undefined {
    return getReservation(reservationId);
  }

  /**
   * Lets go a share of the vehicles that stood free at home every day since the last call, above
   * the fleet the market's measured trade needs, once some have stood so for
   * IDLE_LAND_ASSET_RELEASE_CYCLES calls in a row, and restarts the count. A kind the market hired
   * since the last call, or `isStillWanted` says it is building, is kept: its trade ran short on
   * some day even if a few stood free on all of them. Returns how many of each kind went, and
   * the horses (market heads) that went with them, a share of the heads the market paid for.
   */
  releaseIdleLandAssets(
    marketId: number,
    isStillWanted: (assetId: MerchantLandAssetBalance["assetId"]) => boolean = () => false
  ): Partial<Record<MerchantLandAssetBalance["assetId"], { count: number; draftAnimalHeads: number }>> {
    return releaseIdleLandAssets(marketId, isStillWanted);
  }

  /**
   * Hands free vehicles from one market's fleet to another's, as a carrier sold his cart and team
   * where the load was delivered (§10.13). Returns how many moved.
   */
  transferLandAssets(
    fromMarketId: number,
    toMarketId: number,
    assetId: MerchantLandAssetBalance["assetId"],
    quantity: number
  ): number {
    return transferLandAssets(fromMarketId, toMarketId, assetId, quantity);
  }

  /** Credits completed land assets directly to the durable ledger, bypassing saleable market stock. */
  addAvailableLandAssets(
    marketId: number,
    assetId: MerchantLandAssetBalance["assetId"],
    quantity: number,
    draftAnimalHeads = 0
  ): void {
    addAvailableLandAssets(marketId, assetId, quantity, draftAnimalHeads);
  }

  /** A loading pass found river cargo but no free barge at `marketId` (§10: barges are built to demand). */
  recordRiverBargeShortfall(marketId: number, cargoSlots: number): void {
    recordRiverBargeShortfall(marketId, cargoSlots);
  }

  /**
   * A strategic procurement request found no free barge for its river leg at `marketId`. Barges
   * built for trade are taken by the trade cargo waiting at the landing, so without this the
   * request never saw one (docs/plan/simulation-debug-commands.md §16).
   */
  recordStrategicRiverShortfall(marketId: number, requestKey: string, cargoSlots: number): void {
    recordStrategicRiverShortfall(marketId, requestKey, cargoSlots);
  }

  /**
   * Barges a market should have built or building this cycle: enough for the river cargo that
   * waited for one or is loading at the landing for one, plus — while craft are one-way — about a
   * cycle's usual departures built ahead where the river trade is steady. Resets the cycle's
   * shortfall and departure counts.
   */
  takeRiverBargeTarget(marketId: number): number {
    return takeRiverBargeTarget(marketId);
  }

  /** Credits completed shallow-draft vessels, and the rope they are bound with, to Economy's aggregate river-asset ledger. */
  addAvailableRiverAssets(marketId: number, quantity: number, ropeCoils = 0): void {
    addAvailableRiverAssets(marketId, quantity, ropeCoils);
  }

  clear(): void {
    this.waterAssetModeActive = false;
    setMerchantTransportLedgers([]);
    setTransportReservations([]);
    setNextTransportReservationId(0);
  }
}

export const MerchantTransportAssets = new MerchantTransportAssetsModule();
