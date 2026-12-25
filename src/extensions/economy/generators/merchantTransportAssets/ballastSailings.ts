/** Sends idle hulls in ballast to the ports where cargo waits, or home. */

import { getMerchantTransportLedgers, getWorldContext } from "@/extensions/economy/economyContext";
import type { MerchantWaterAssetReference } from "../marketTypes";
import { isSeaClosed } from "../seaSeason";
import { ballastPassageDays, berthMarketId, hullCapacity } from "./hulls";

/**
 * Days a free hull the port's own demand does not need lies there before she sails in ballast, home
 * for her owner's cargo or to another port where cargo waits or is expected. A master looked for a
 * freight where he lay, so a ship carried cargo round a triangle rather than in ballast (§4.5,
 * §10.6, §10.8, §10.10).
 */
const BALLAST_MIN_IDLE_DAYS = 14;

/**
 * Days a free hull lies idle at a foreign port, with no freight there or anywhere she might sail
 * for, before she goes home to lie up: ships were laid up where their owners could tend them
 * (port-freight-queue-and-warehouses.md §10.10).
 */
const LAY_UP_MIN_IDLE_DAYS = 60;

export type BallastDeparture = { hullId: number; marketId: number; burgId: number; days: number };

export function repositionIdleHulls(
  demandSlots: ReadonlyMap<number, number>,
  portOf: (marketId: number) => number | undefined
): BallastDeparture[] {
  const releasable = findReleasableHulls(demandSlots);
  const need = new Map<number, number>();
  for (const [marketId, slots] of demandSlots) {
    const lying = freeSlotsLyingAt(marketId) + ballastInboundSlots(marketId);
    const left = slots - lying;
    if (left > 0 && portOf(marketId) !== undefined) need.set(marketId, left);
  }
  const departures: BallastDeparture[] = [];
  const sail = (asset: MerchantWaterAssetReference, marketId: number, burgId: number, days: number) => {
    asset.state = "inTransit";
    asset.ballast = { toBurgId: burgId, daysLeft: days };
    delete asset.berthBurgId;
    delete asset.idleDays;
    departures.push({ hullId: asset.shipHullId, marketId, burgId, days });
    const left = (need.get(marketId) ?? 0) - hullCapacity(asset);
    if (left > 0) need.set(marketId, left);
    else need.delete(marketId);
  };

  for (const ledger of getMerchantTransportLedgers()) {
    const home = portOf(ledger.marketId);
    // A hull laid up for the winter or iced in stays where she lies until the port opens (§10.27).
    const ready = (ledger.waterAssets ?? []).filter(
      asset =>
        releasable.has(asset) && (asset.idleDays ?? 0) >= BALLAST_MIN_IDLE_DAYS && !isSeaClosed(asset.berthBurgId)
    );
    const isAbroad = (asset: MerchantWaterAssetReference) => berthMarketId(asset) !== ledger.marketId;
    // While her owner has demand, a hull abroad sails home, the nearest first.
    if (home !== undefined && need.has(ledger.marketId)) {
      const homeward = ready
        .filter(isAbroad)
        .map(asset => ({ asset, days: ballastPassageDays(asset.berthBurgId as number, home) }))
        .filter(entry => Number.isFinite(entry.days))
        .sort((left, right) => left.days - right.days);
      for (const { asset, days } of homeward) {
        if (!need.has(ledger.marketId)) break;
        sail(asset, ledger.marketId, home, days);
      }
      if (need.has(ledger.marketId)) continue;
    }
    for (const asset of ready) {
      if (asset.ballast) continue;
      const best = need.size ? findBestPort(asset, need, portOf) : null;
      if (best) sail(asset, best.marketId, best.burgId, best.days);
      else if (home !== undefined && isAbroad(asset) && (asset.idleDays ?? 0) >= LAY_UP_MIN_IDLE_DAYS) {
        // Nowhere to sail for: home to lie up.
        const days = ballastPassageDays(asset.berthBurgId as number, home);
        if (Number.isFinite(days)) sail(asset, ledger.marketId, home, days);
      }
    }
  }
  return departures;
}

/** Free hulls beyond what the demand of the port they lie at fills; each port keeps the rest. */
function findReleasableHulls(demandSlots: ReadonlyMap<number, number>): Set<MerchantWaterAssetReference> {
  const releasable = new Set<MerchantWaterAssetReference>();
  for (const [marketId, list] of groupHullsByPort()) {
    list.sort(
      (left, right) =>
        Number(right.owner === marketId) - Number(left.owner === marketId) ||
        (left.asset.idleDays ?? 0) - (right.asset.idleDays ?? 0) ||
        left.asset.shipHullId - right.asset.shipHullId
    );
    let kept = 0;
    const demand = demandSlots.get(marketId) ?? 0;
    for (const { asset } of list) {
      if (kept < demand) kept += hullCapacity(asset);
      else releasable.add(asset);
    }
  }
  return releasable;
}

type LyingHull = { asset: MerchantWaterAssetReference; owner: number };

/** Free hulls by the market of the port they lie at. */
function groupHullsByPort(): Map<number, LyingHull[]> {
  const lyingByMarket = new Map<number, LyingHull[]>();
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? []) {
      if (asset.state !== "available" || asset.ballast || asset.berthBurgId === undefined) continue;
      const at = berthMarketId(asset);
      if (at === null) continue;
      const list = lyingByMarket.get(at) ?? [];
      list.push({ asset, owner: ledger.marketId });
      lyingByMarket.set(at, list);
    }
  return lyingByMarket;
}

/** The nearer of two waiting ports wins unless the farther waits for much more. */
function findBestPort(
  asset: MerchantWaterAssetReference,
  need: ReadonlyMap<number, number>,
  portOf: (marketId: number) => number | undefined
) {
  let best: { marketId: number; burgId: number; days: number; score: number } | null = null;
  for (const [marketId, left] of need) {
    const burgId = portOf(marketId);
    if (burgId === undefined || berthMarketId(asset) === marketId) continue;
    const days = ballastPassageDays(asset.berthBurgId as number, burgId);
    if (!Number.isFinite(days)) continue;
    const score = left / (days + 30);
    if (!best || score > best.score || (score === best.score && marketId < best.marketId))
      best = { marketId, burgId, days, score };
  }
  return best;
}

/** Cargo slots of hulls already sailing in ballast to this market's ports. */
function ballastInboundSlots(marketId: number): number {
  const burgs = getWorldContext().pack.burgs ?? [];
  let slots = 0;
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? [])
      if (asset.ballast && burgs[asset.ballast.toBurgId]?.market === marketId) slots += hullCapacity(asset);
  return slots;
}

/** Cargo slots of every free hull, of any owner, lying at the market's ports. */
function freeSlotsLyingAt(marketId: number): number {
  let slots = 0;
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? [])
      if (asset.state === "available" && berthMarketId(asset) === marketId) slots += hullCapacity(asset);
  return slots;
}
