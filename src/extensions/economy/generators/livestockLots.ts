/** Provenance overlay for recorded market movements; never changes physical stock or cash. */
import { getEconomySlice } from "@/extensions/economy/context/economyApi";
import type { FaunaCohorts } from "./faunaPopulationTypes";
import type { GoodFlowRecord } from "./goodFlowTypes";
import { animalsPerMarketHead } from "./liveAnimalScale";
import { livestockDispatchPeriod } from "./livestockFeedState";
import type { OwnedLiveLot } from "./slaughterTransactions";

export interface LivestockLot extends OwnedLiveLot {
  sourceCellId: number | null;
  marketId: number;
  status: "market" | "owned" | "transit";
}
export interface LivestockLotLedger {
  nextId: number;
  shipments: Record<
    string,
    {
      /** Null for an aggregate shipment made by merging old market lots. */
      sourceCellId: number | null;
      species: string;
      marketId: number;
      period: number;
      heads: number;
      cohortHeads?: FaunaCohorts | null;
    }
  >;

  lots: Record<string, LivestockLot>;
  /** Movements by origin; transport splits and arrivals are bookkeeping, not physical losses. */
  exits: Record<string, Record<string, number>>;
  reconciledUnknownHeads: number;
}
export function getLivestockLotLedger(): LivestockLotLedger | null {
  return (getEconomySlice()?.livestockLots as LivestockLotLedger | undefined) ?? null;
}
/**
 * Runtime lookup of lot ids by market/species and owner/species, in insertion order so FIFO
 * matches Object.values(ledger.lots). Not saved; rebuilt whenever the lots object is replaced
 * (load, ownedSlaughter's copy-on-write). Every lookup re-checks the lot's fields.
 */
interface LotIndex {
  buckets: Map<string, Set<string>>;
  keyOf: Map<string, string>;
}
const lotIndexes = new WeakMap<object, LotIndex>();
function bucketKey(lot: LivestockLot): string {
  return lot.status === "owned"
    ? `owned|${lot.ownerId}|${lot.species}`
    : `${lot.status}|${lot.marketId}|${lot.species}`;
}
function getLotIndex(ledger: LivestockLotLedger): LotIndex {
  let index = lotIndexes.get(ledger.lots);
  if (!index) {
    index = { buckets: new Map(), keyOf: new Map() };
    lotIndexes.set(ledger.lots, index);
    for (const lot of Object.values(ledger.lots)) indexLot(ledger, lot);
  }
  return index;
}
/** Call after creating a lot or changing its status, market, owner or species. */
function indexLot(ledger: LivestockLotLedger, lot: LivestockLot): void {
  const index = getLotIndex(ledger);
  const key = bucketKey(lot);
  const previous = index.keyOf.get(lot.id);
  if (previous === key) return;
  if (previous !== undefined) index.buckets.get(previous)?.delete(lot.id);
  let bucket = index.buckets.get(key);
  if (!bucket) {
    bucket = new Set();
    index.buckets.set(key, bucket);
  }
  bucket.add(lot.id);
  index.keyOf.set(lot.id, key);
}
function unindexLot(ledger: LivestockLotLedger, id: string): void {
  const index = lotIndexes.get(ledger.lots);
  const key = index?.keyOf.get(id);
  if (!index || key === undefined) return;
  index.buckets.get(key)?.delete(id);
  index.keyOf.delete(id);
}
function lotsInBucket(ledger: LivestockLotLedger, key: string, accept: (lot: LivestockLot) => boolean): LivestockLot[] {
  const ids = getLotIndex(ledger).buckets.get(key);
  const result: LivestockLot[] = [];
  for (const id of ids ?? []) {
    const lot = ledger.lots[id];
    if (lot && accept(lot)) result.push(lot);
  }
  return result;
}

/**
 * Publish a staged copy of one lot (or its removal) in place. The lots object keeps its identity,
 * so the runtime index survives; copying the whole record set per call would rebuild it.
 */
export function replaceLivestockLot(ledger: LivestockLotLedger, id: string, lot: LivestockLot | null): void {
  if (lot) {
    ledger.lots[id] = lot;
    indexLot(ledger, lot);
  } else {
    delete ledger.lots[id];
    unindexLot(ledger, id);
  }
}

/** Load repair id/version (simulation/loadRepairs.ts) for compacting ledgers saved before compaction. */
export const LIVESTOCK_LOT_COMPACTION_LOAD_REPAIR = "economy.livestockLotCompaction";
export const LIVESTOCK_LOT_COMPACTION_LOAD_REPAIR_VERSION = 2; // 2: old market lots merged

/**
 * Market lots whose shipment is at least this many feed periods (months) old lose their individual
 * origin and merge per market location and species. Nothing reads a market lot's origin cell; only
 * the existence of a shipment record matters (owned slaughter), which the merged lot keeps.
 */
export const LIVESTOCK_LOT_MERGE_AGE_PERIODS = 12;

/**
 * Merge old market lots into one lot per market location and species, kept at the position of the
 * oldest so FIFO still consumes the old stock first. The merged lot points at a new aggregate
 * shipment (no source cell) so a later live sale stays slaughter-eligible. The shipments it
 * replaces become unreferenced and are retired by compactLivestockLotLedger. Markets whose stock
 * outgrows sales (horses, camels) otherwise keep one lot per monthly harvest forever.
 */
export function mergeOldMarketLivestockLots(
  ledger: LivestockLotLedger | null = getLivestockLotLedger(),
  currentPeriod = livestockDispatchPeriod()
): number {
  if (!ledger) return 0;
  const groups = new Map<string, LivestockLot[]>();
  for (const lot of Object.values(ledger.lots)) {
    if (lot.status !== "market" || lot.ownerId !== null) continue;
    const period = lot.shipmentId ? ledger.shipments[lot.shipmentId]?.period : undefined;
    if (period !== undefined && currentPeriod - period < LIVESTOCK_LOT_MERGE_AGE_PERIODS) continue;
    const key = `${lot.marketId}|${lot.locationId}|${lot.species}`;
    const group = groups.get(key);
    if (group) group.push(lot);
    else groups.set(key, [lot]);
  }
  let merged = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [keep] = group;
    let heads = 0;
    let latest = -Infinity;
    const cohorts = group.every(lot => lot.cohortProvenance === "aggregate" && lot.cohortHeads)
      ? { young: 0, breeding: 0, old: 0 }
      : null;
    for (const lot of group) {
      heads += lot.heads;
      const period = lot.shipmentId ? ledger.shipments[lot.shipmentId]?.period : undefined;
      if (period !== undefined && period > latest) latest = period;
      if (cohorts && lot.cohortHeads)
        for (const age of ["young", "breeding", "old"] as const) cohorts[age] += lot.cohortHeads[age];
    }
    const shipmentId = `shipment-${ledger.nextId++}`;
    ledger.shipments[shipmentId] = {
      sourceCellId: null,
      species: keep.species,
      marketId: keep.marketId,
      period: Number.isFinite(latest) ? latest : currentPeriod,
      heads,
      cohortHeads: cohorts ? { ...cohorts } : null
    };
    keep.heads = heads;
    keep.shipmentId = shipmentId;
    keep.sourceCellId = null;
    keep.cohortProvenance = cohorts ? "aggregate" : "unknown";
    if (cohorts) keep.cohortHeads = cohorts;
    else delete keep.cohortHeads;
    for (let i = 1; i < group.length; i++) replaceLivestockLot(ledger, group[i].id, null);
    merged += group.length - 1;
  }
  return merged;
}

/** Prefix of the `exits` keys that hold the folded totals of retired shipments, by shipment period. */
export const RETIRED_EXITS_PREFIX = "retired:";

/**
 * Retire shipments no live lot references any more: drop the shipment record and fold its
 * `exits` totals into one per-period aggregate. Live lots, their shipments and exits are kept
 * unchanged, so FIFO allocation, ownership and slaughter provenance checks see the same data.
 * Without this both records grow by one entry per rural harvest forever (save size).
 */
export function compactLivestockLotLedger(ledger: LivestockLotLedger | null = getLivestockLotLedger()): {
  shipments: number;
  exits: number;
} {
  if (!ledger) return { shipments: 0, exits: 0 };
  const referenced = new Set<string>();
  for (const lot of Object.values(ledger.lots)) if (lot.shipmentId) referenced.add(lot.shipmentId);
  let retiredExits = 0;
  for (const [key, totals] of Object.entries(ledger.exits)) {
    if (key === "unknown" || key.startsWith(RETIRED_EXITS_PREFIX) || referenced.has(key)) continue;
    const period = ledger.shipments[key]?.period;
    const target = `${RETIRED_EXITS_PREFIX}${period ?? "unknown"}`;
    ledger.exits[target] ??= {};
    const folded = ledger.exits[target];
    for (const [reason, heads] of Object.entries(totals)) folded[reason] = (folded[reason] ?? 0) + heads;
    delete ledger.exits[key];
    retiredExits++;
  }
  let retiredShipments = 0;
  for (const key of Object.keys(ledger.shipments)) {
    if (referenced.has(key)) continue;
    delete ledger.shipments[key];
    retiredShipments++;
  }
  return { shipments: retiredShipments, exits: retiredExits };
}

function getOrCreateLedger(): LivestockLotLedger | null {
  const slice = getEconomySlice();
  if (!slice) return null;
  slice.livestockLots ??= { nextId: 1, shipments: {}, lots: {}, exits: {}, reconciledUnknownHeads: 0 };
  return slice.livestockLots as LivestockLotLedger;
}
function addLot(
  ledger: LivestockLotLedger,
  species: string,
  marketId: number,
  heads: number,
  sourceCellId: number | null,
  shipmentId = "",
  ownerId: string | null = null,
  status: "market" | "owned" | "transit" = "market"
) {
  const id = `live-${ledger.nextId++}`;
  ledger.lots[id] = {
    id,
    shipmentId,
    species,
    marketId,
    sourceCellId,
    ownerId,
    status,
    locationId: `market:${marketId}`,
    heads,
    cohortProvenance: "unknown"
  };
  indexLot(ledger, ledger.lots[id]);
  return ledger.lots[id];
}
function terminal(ledger: LivestockLotLedger, lot: LivestockLot, heads: number, reason: string) {
  const key = lot.shipmentId || "unknown";
  ledger.exits[key] ??= {};
  const totals = ledger.exits[key];
  totals[reason] = (totals[reason] ?? 0) + heads;
  if (lot.cohortHeads) {
    const share = heads / lot.heads;
    for (const age of ["young", "breeding", "old"] as const) lot.cohortHeads[age] *= 1 - share;
  }
  lot.heads -= heads;
  if (lot.heads <= 1e-12) {
    delete ledger.lots[lot.id];
    unindexLot(ledger, lot.id);
  }
}

/**
 * Called after a stock mutation. Reconcile the pre-movement pool first so legacy opening
 * stocks and uninstrumented movements never acquire invented origin or ownership.
 * FIFO is an accounting allocation, not identification of individual animals.
 */
export function recordLivestockLotFlow(flow: GoodFlowRecord, species: string, closingUnits: number): void {
  if (flow.marketId === undefined || flow.direction === "transfer") return;
  const ledger = getOrCreateLedger();
  if (!ledger) return;
  if (flow.direction === "sink" && flow.category !== "exportDeparture" && flow.livestockCargoIds) {
    discardLivestockCargo(flow.livestockCargoIds, flow.units * animalsPerMarketHead(species), flow.category);
    return;
  }
  const scale = animalsPerMarketHead(species);
  const moved = flow.units * scale;
  const closing = Math.max(0, closingUnits * scale);
  const opening = Math.max(0, closing + (flow.direction === "sink" ? moved : -moved));
  const matching = () =>
    lotsInBucket(
      ledger,
      `market|${flow.marketId}|${species}`,
      lot => lot.status === "market" && lot.marketId === flow.marketId && lot.species === species
    );
  const tracked = matching().reduce((sum, lot) => sum + lot.heads, 0);
  if (opening > tracked + 1e-9) {
    const missing = opening - tracked;
    addLot(ledger, species, flow.marketId, missing, null);
    ledger.reconciledUnknownHeads += missing;
  } else if (tracked > opening + 1e-9) {
    // Attribution is lost if an unrecorded withdrawal could have taken any of the lots.
    for (const lot of matching()) terminal(ledger, lot, lot.heads, "unattributedReconciliation");
    if (opening > 0) addLot(ledger, species, flow.marketId, opening, null);
    ledger.reconciledUnknownHeads += opening;
  }
  if (flow.direction === "source" && flow.livestockCargoIds) {
    let remaining = moved;
    for (const id of flow.livestockCargoIds) {
      const cargo = ledger.lots[id];
      if (cargo?.status !== "transit" || cargo.species !== species) continue;
      const heads = Math.min(remaining, cargo.heads);
      if (!(heads > 0)) continue;
      const arrived = copyLotShare(ledger, cargo, heads, "market", flow.marketId);
      arrived.ownerId = null;
      indexLot(ledger, arrived);
      terminal(ledger, cargo, heads, "transportArrival");
      remaining -= heads;
    }
    if (remaining > 1e-9) addLot(ledger, species, flow.marketId, remaining, null);
    return;
  }
  if (flow.direction === "source" && flow.livestockSellerId) {
    moveOwnedLivestock({
      species,
      units: flow.units,
      fromOwnerId: flow.livestockSellerId,
      fromLocationId: flow.livestockOwnerLocationId,
      openingUnits: flow.livestockOwnerOpeningUnits,
      marketId: flow.marketId,
      locationId: `market:${flow.marketId}`
    });
    return;
  }
  if (flow.direction === "source") {
    const cell = flow.livestockSourceCellId ?? null;
    const known = flow.category === "ruralHarvest" && cell !== null;
    const shipmentId = known ? `shipment-${ledger.nextId}` : "";
    if (known)
      ledger.shipments[shipmentId] = {
        sourceCellId: cell,
        species,
        marketId: flow.marketId,
        period: livestockDispatchPeriod(),
        heads: moved,
        cohortHeads: flow.livestockCohorts ? { ...flow.livestockCohorts } : null
      };
    const lot = addLot(ledger, species, flow.marketId, moved, known ? cell : null, shipmentId);
    if (known && flow.livestockCohorts) {
      lot.cohortHeads = { ...flow.livestockCohorts };
      lot.cohortProvenance = "aggregate";
    }
    return;
  }
  let remaining = moved;
  for (const lot of matching()) {
    const heads = Math.min(lot.heads, remaining);
    if (!(heads > 0)) continue;
    // Recipe purchases are consumed by the legacy processing path, not reusable live property.
    // Only an explicitly identified live buyer creates an owned lot.
    if (flow.livestockBuyerId) {
      const owned = copyLotShare(ledger, lot, heads, "owned", flow.marketId);
      owned.ownerId = flow.livestockBuyerId;
      indexLot(ledger, owned);
      owned.locationId = flow.livestockOwnerLocationId ?? owned.locationId;
    }
    if (flow.category === "exportDeparture" && flow.livestockCargoIds) {
      const cargo = copyLotShare(ledger, lot, heads, "transit", flow.marketId);
      cargo.locationId = "transport";
      flow.livestockCargoIds.push(cargo.id);
    }
    terminal(ledger, lot, heads, flow.livestockBuyerId ? "liveSale" : flow.category);
    remaining -= heads;
    if (remaining <= 1e-12) break;
  }
}

/** Split only aggregate age allocations; never assert individual calf eligibility. */
function copyLotShare(
  ledger: LivestockLotLedger,
  source: LivestockLot,
  heads: number,
  status: LivestockLot["status"],
  marketId: number
): LivestockLot {
  const lot = addLot(
    ledger,
    source.species,
    marketId,
    heads,
    source.sourceCellId,
    source.shipmentId,
    source.ownerId,
    status
  );
  lot.cohortProvenance = source.cohortProvenance;
  if (source.cohortHeads)
    lot.cohortHeads = {
      young: (source.cohortHeads.young * heads) / source.heads,
      breeding: (source.cohortHeads.breeding * heads) / source.heads,
      old: (source.cohortHeads.old * heads) / source.heads
    };
  return lot;
}

/** Move a proportional share of transit lots into a new, independently consumable cargo. */
export function splitLivestockCargo(ids: string[] | undefined, share: number): string[] | undefined {
  const ledger = getLivestockLotLedger();
  if (!ids || !ledger) return undefined;
  const result: string[] = [];
  for (const id of ids) {
    const lot = ledger.lots[id];
    if (lot?.status !== "transit") continue;
    const heads = lot.heads * Math.max(0, Math.min(1, share));
    if (!(heads > 0)) continue;
    const split = copyLotShare(ledger, lot, heads, "transit", lot.marketId);
    split.locationId = "transport";
    terminal(ledger, lot, heads, "transportSplit");
    result.push(split.id);
  }
  return result;
}

export function discardLivestockCargo(ids: string[] | undefined, heads = Infinity, reason = "transportLoss"): void {
  const ledger = getLivestockLotLedger();
  if (!ids || !ledger) return;
  let remaining = heads;
  for (const id of ids) {
    const lot = ledger.lots[id];
    if (lot?.status !== "transit") continue;
    const taken = Math.min(lot.heads, remaining);
    terminal(ledger, lot, taken, reason);
    remaining -= taken;
    if (remaining <= 1e-12) break;
  }
}

/** Move only attribution; the caller owns the matching physical inventory update. */
export function moveOwnedLivestock(input: {
  species: string;
  units: number;
  fromOwnerId: string;
  fromLocationId?: string;
  toOwnerId?: string;
  openingUnits?: number;
  destinationOpeningUnits?: number;
  marketId?: number;
  locationId: string;
}): void {
  if (!Number.isFinite(input.units) || input.units <= 0) return;
  const ledger = getOrCreateLedger();
  if (!ledger) return;
  const scale = animalsPerMarketHead(input.species);
  const heads = input.units * scale;
  const matching = () =>
    lotsInBucket(
      ledger,
      `owned|${input.fromOwnerId}|${input.species}`,
      lot =>
        lot.status === "owned" &&
        lot.ownerId === input.fromOwnerId &&
        lot.species === input.species &&
        (input.fromLocationId === undefined || lot.locationId === input.fromLocationId)
    );
  const reconcile = (ownerId: string, locationId: string | undefined, openingUnits: number | undefined) => {
    if (openingUnits === undefined || !Number.isFinite(openingUnits)) return;
    const rows = () =>
      lotsInBucket(
        ledger,
        `owned|${ownerId}|${input.species}`,
        lot =>
          lot.status === "owned" &&
          lot.ownerId === ownerId &&
          lot.species === input.species &&
          (locationId === undefined || lot.locationId === locationId)
      );
    const opening = Math.max(0, openingUnits * scale);
    if (rows().reduce((sum, lot) => sum + lot.heads, 0) > opening + 1e-9) {
      for (const lot of rows()) terminal(ledger, lot, lot.heads, "unattributedOwnerReconciliation");
    }
    const retained = rows().reduce((sum, lot) => sum + lot.heads, 0);
    if (opening > retained + 1e-9) {
      const unknown = addLot(
        ledger,
        input.species,
        input.marketId ?? 0,
        opening - retained,
        null,
        "",
        ownerId,
        "owned"
      );
      unknown.locationId = locationId ?? ownerId;
    }
  };
  reconcile(input.fromOwnerId, input.fromLocationId, input.openingUnits);
  if (input.toOwnerId) reconcile(input.toOwnerId, input.locationId, input.destinationOpeningUnits);
  let remaining = heads;
  for (const lot of matching()) {
    const taken = Math.min(lot.heads, remaining);
    if (!(taken > 0)) continue;
    const moved = copyLotShare(
      ledger,
      lot,
      taken,
      input.toOwnerId ? "owned" : "market",
      input.marketId ?? lot.marketId
    );
    moved.ownerId = input.toOwnerId ?? null;
    indexLot(ledger, moved);
    moved.locationId = input.locationId;
    terminal(ledger, lot, taken, input.toOwnerId ? "ownershipTransfer" : "ownedReturn");
    remaining -= taken;
    if (remaining <= 1e-12) break;
  }
  // A physical legacy owner inventory may exist without a provenance ledger.
  if (remaining > 1e-9) {
    const unknown = addLot(
      ledger,
      input.species,
      input.marketId ?? 0,
      remaining,
      null,
      "",
      input.toOwnerId ?? null,
      input.toOwnerId ? "owned" : "market"
    );
    unknown.locationId = input.locationId;
  }
}
