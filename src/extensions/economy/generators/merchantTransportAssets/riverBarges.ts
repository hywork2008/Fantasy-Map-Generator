/** River barges: how long a craft serves, what it leaves behind and how many are wanted. */

import { getCaravans, getGoods, getMarketById, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { isTechnologyAtLeast } from "@/generators/technologyProgress";
import { recordGoodFlow } from "../goodsBalanceLedger";
import type { MerchantRiverAssetBalance, MerchantTransportLedger } from "../marketTypes";
import {
  RIVER_BARGE_ROPE_RECOVERY_SHARE,
  RIVER_BARGE_SALVAGE_WOOD_SHARE,
  RIVER_BARGE_WOOD_UNITS
} from "../riverBargeMaterials";
import { stageSegments } from "../seaRoutePorts";
import { postStock } from "../stockMoves";
import { RIVER_BARGE_TRANSPORT } from "../tradeCargo";
import { makeRiverBalance } from "./balances";
import { ensureLedger, findLedger, getDispatcherMarketId } from "./ledgers";

export const RIVER_BARGE_CARGO_CAPACITY_SLOTS = RIVER_BARGE_TRANSPORT.cargoCapacitySlots;

/** Weight of the latest cycle in the smoothed barge departures. */
const RIVER_DEPARTURE_SMOOTHING = 0.2;

/** A market keeps barges built ahead only once it sends at least this many a cycle. */
const RIVER_PREBUILD_MIN_DEPARTURES_PER_CYCLE = 1;

/**
 * Until steam can tow a craft back, a river barge is built for one trip downstream and broken
 * up where it lands: the Ulm boats on the Danube were sold as timber and firewood at Vienna, Rhine
 * and Black Forest rafts were the timber they carried, and flatboats were dismantled at New
 * Orleans. Steam towing made craft worth bringing back, so from coastal steam navigation (adopted)
 * an arriving barge joins the destination market's fleet instead.
 */
export function isOneWayRiverCraftEra(marketId: number): boolean {
  const market = getMarketById(marketId);
  const stateId = market ? (getWorldContext().pack.burgs[market.centerBurgId]?.state ?? 0) : 0;
  return !(stateId > 0 && isTechnologyAtLeast("coastalSteamNavigation", stateId, "adopted"));
}

/**
 * Takes the rope bound in `barges` of a market's barges out of its ledger, each barge carrying an
 * even share of the rope its barges were built with (none for barges built without rope).
 */
export function takeBargeRope(balance: MerchantRiverAssetBalance, barges: number): number {
  const pool = balance.ropeCoils ?? 0;
  if (!(pool > 0) || !(barges > 0)) return 0;
  const total = balance.available + balance.reserved + balance.inTransit + balance.maintenance;
  const taken = total > 0 ? Math.min(pool, (pool * barges) / total) : pool;
  balance.ropeCoils = rn(pool - taken, 6);
  return taken;
}

/** Breaks up arrived one-way barges at `marketId`: their recoverable wood and rope go to its stock. */
export function salvageRiverBarges(marketId: number | undefined, barges: number, ropeCoils: number): void {
  if (!(barges > 0) || typeof marketId !== "number") return;
  const market = getMarketById(marketId);
  if (!market) return;
  const salvage = (name: string, units: number) => {
    const good = getGoods().find(candidate => candidate.name === name);
    if (!good || !(units > 0)) return;
    const row = market.goods[good.i] ?? { stock: 0, price: good.value };
    market.goods[good.i] = row;
    postStock(row, good.i, units, "transport.bargeSalvage", null);
    recordGoodFlow({ direction: "source", category: "vesselSalvage", goodId: good.i, units, marketId });
  };
  salvage("Wood", barges * RIVER_BARGE_WOOD_UNITS * RIVER_BARGE_SALVAGE_WOOD_SHARE);
  salvage("Ropes", ropeCoils * RIVER_BARGE_ROPE_RECOVERY_SHARE);
}

export function recordRiverBargeShortfall(marketId: number, cargoSlots: number): void {
  if (!(cargoSlots > 0)) return;
  const ledger = ensureLedger(marketId);
  if (!ledger) return;
  ledger.riverShortfallSlots = (ledger.riverShortfallSlots ?? 0) + cargoSlots;
}

export function recordStrategicRiverShortfall(marketId: number, requestKey: string, cargoSlots: number): void {
  if (!(cargoSlots > 0)) return;
  const ledger = ensureLedger(marketId);
  if (!ledger) return;
  const shortfalls = ledger.strategicRiverShortfallSlots ?? {};
  ledger.strategicRiverShortfallSlots = shortfalls;
  shortfalls[requestKey] = Math.max(shortfalls[requestKey] ?? 0, cargoSlots);
}

export function takeRiverBargeTarget(marketId: number): number {
  const ledger = findLedger(marketId);
  if (!ledger) return 0;
  const smoothed = smoothRiverDepartures(ledger);
  const loading = countLoadingBarges(marketId);
  // Each strategic request sails in its own barge, as a loading shipment does.
  let strategic = 0;
  for (const slots of Object.values(ledger.strategicRiverShortfallSlots ?? {}))
    strategic += Math.max(1, Math.ceil(slots / RIVER_BARGE_CARGO_CAPACITY_SLOTS - 0.000001));
  const shortfall =
    Math.ceil((ledger.riverShortfallSlots ?? 0) / RIVER_BARGE_CARGO_CAPACITY_SLOTS - 0.000001) + loading + strategic;
  ledger.riverShortfallSlots = undefined;
  ledger.strategicRiverShortfallSlots = undefined;
  const prebuilt =
    isOneWayRiverCraftEra(marketId) && smoothed >= RIVER_PREBUILD_MIN_DEPARTURES_PER_CYCLE ? Math.floor(smoothed) : 0;
  const balance = ledger.riverAssets.find(asset => asset.assetId === "river-barge");
  const ready = (balance?.available ?? 0) + (balance?.maintenance ?? 0);
  return Math.max(0, shortfall + prebuilt - ready);
}

/** Takes the cycle's barge departures into the smoothed count and starts a new cycle. */
function smoothRiverDepartures(ledger: MerchantTransportLedger): number {
  const departures = ledger.riverDeparturesThisCycle ?? 0;
  const smoothed =
    (ledger.riverDeparturesPerCycle ?? 0) * (1 - RIVER_DEPARTURE_SMOOTHING) + departures * RIVER_DEPARTURE_SMOOTHING;
  ledger.riverDeparturesPerCycle = smoothed > 0.01 ? smoothed : undefined;
  ledger.riverDeparturesThisCycle = undefined;
  return smoothed;
}

/** Barges for the shipments loading at the landing. */
function countLoadingBarges(marketId: number): number {
  let loading = 0;
  for (const caravan of getCaravans()) {
    if (caravan.state !== "loading" || caravan.transportReservationId !== undefined) continue;
    if (!stageSegments(caravan).some(segment => segment.type === "river")) continue;
    if ((caravan.transportDispatcherMarketId ?? getDispatcherMarketId(caravan)) !== marketId) continue;
    // Each shipment sails in its own barge, however little it fills.
    const slots = caravan.payload.reduce((sum, item) => sum + item.units * (item.cargoSlotsPerUnit ?? 1), 0);
    loading += Math.max(1, Math.ceil(slots / RIVER_BARGE_CARGO_CAPACITY_SLOTS - 0.000001));
  }
  return loading;
}

export function addAvailableRiverAssets(marketId: number, quantity: number, ropeCoils = 0): void {
  if (!(quantity > 0)) return;
  const ledger = ensureLedger(marketId);
  if (!ledger) return;
  let balance = ledger.riverAssets.find(asset => asset.assetId === "river-barge");
  if (balance) balance.available += quantity;
  else {
    balance = makeRiverBalance(quantity);
    ledger.riverAssets.push(balance);
  }
  if (ropeCoils > 0) balance.ropeCoils = rn((balance.ropeCoils ?? 0) + ropeCoils, 6);
}
