/** What a market has free, and how much its fleet carries. */

import { getMerchantTransportLedgers } from "@/extensions/economy/economyContext";
import { getDraftAnimalType } from "../caravanMovement";
import type { MerchantWaterAssetReference, TradeRouteSegment, TransportAllocation } from "../marketTypes";
import { seaDepartureMarketId } from "../seaRoutePorts";
import { getLandTransportDefinition, RIVER_BARGE_TRANSPORT } from "../tradeCargo";
import { getShipDefinition, hullCapacity, isFreeAt } from "./hulls";
import { hireCap } from "./landHire";
import { ensureLedger, findLedger } from "./ledgers";
import { RIVER_BARGE_CARGO_CAPACITY_SLOTS } from "./riverBarges";

export type MerchantTransportAssetAvailability = {
  assetId: string;
  assetName: string;
  cargoCapacitySlots: number;
  available: number;
  reserved: number;
  inTransit: number;
  maintenance: number;
  total: number;
};

/** Cargo slots of one vehicle behind the given beasts. */
function landVehicleCapacity(
  definition: NonNullable<ReturnType<typeof getLandTransportDefinition>>,
  animal: ReturnType<typeof getDraftAnimalType>
): number {
  return Math.min(definition.cargoCapacitySlots, definition.requiredDraftAnimals * animal.towCapacitySlots);
}

export function getAvailability(marketId: number): MerchantTransportAssetAvailability[] {
  const ledger = ensureLedger(marketId);
  if (!ledger) return [];
  const landAssets = ledger.landAssets.map(asset => {
    const definition = getLandTransportDefinition(asset.assetId);
    const total = asset.available + asset.reserved + asset.inTransit + asset.maintenance;
    return {
      assetId: asset.assetId,
      assetName: definition?.name ?? asset.assetId,
      cargoCapacitySlots: definition?.cargoCapacitySlots ?? 0,
      available: asset.available,
      reserved: asset.reserved,
      inTransit: asset.inTransit,
      maintenance: asset.maintenance,
      total
    };
  });
  const riverAssets = ledger.riverAssets.map(asset => ({
    assetId: asset.assetId,
    assetName: RIVER_BARGE_TRANSPORT.name,
    cargoCapacitySlots: RIVER_BARGE_CARGO_CAPACITY_SLOTS,
    available: asset.available,
    reserved: asset.reserved,
    inTransit: asset.inTransit,
    maintenance: asset.maintenance,
    total: asset.available + asset.reserved + asset.inTransit + asset.maintenance
  }));
  return [...landAssets, ...riverAssets, ...ledger.waterAssets.map(getWaterAssetAvailability)];
}

function getWaterAssetAvailability(asset: MerchantWaterAssetReference): MerchantTransportAssetAvailability {
  const definition = getShipDefinition(asset.shipClassId);
  return {
    assetId: `hull-${asset.shipHullId}`,
    assetName: `${definition?.name ?? asset.shipClassId} #${asset.shipHullId}`,
    cargoCapacitySlots: definition?.cargoCapacitySlots ?? 0,
    available: asset.state === "available" ? 1 : 0,
    reserved: asset.state === "reserved" ? 1 : 0,
    inTransit: asset.state === "inTransit" ? 1 : 0,
    maintenance: asset.state === "maintenance" ? 1 : 0,
    total: 1
  };
}

export function getAvailableLandConvoy(
  marketId: number,
  slots: number,
  draftAnimalId: string
): TransportAllocation[] | null {
  const ledger = ensureLedger(marketId);
  if (!ledger || !(slots > 0) || !Number.isFinite(slots)) return null;
  const animal = getDraftAnimalType(draftAnimalId);
  const options = ledger.landAssets
    .flatMap(balance => {
      const definition = getLandTransportDefinition(balance.assetId);
      if (!definition) return [];
      const capacity = landVehicleCapacity(definition, animal);
      return capacity > 0 ? [{ balance, definition, capacity }] : [];
    })
    .sort((a, b) => b.capacity - a.capacity);
  const allocations = new Map<string, TransportAllocation>();
  let remaining = slots;
  for (const hired of [false, true]) {
    for (const { balance, definition, capacity } of options) {
      const available = Math.max(
        0,
        Math.floor(hired ? hireCap(balance, ledger) - (balance.hired ?? 0) : balance.available)
      );
      const count = Math.min(available, Math.ceil((remaining - 0.000001) / capacity));
      if (count <= 0) continue;
      const usedSlots = Math.min(remaining, count * capacity);
      const allocation = allocations.get(definition.id) ?? {
        mode: "land",
        transportId: definition.id,
        transportName: definition.name,
        unitCount: 0,
        capacitySlots: 0,
        usedSlots: 0,
        draftAnimalId,
        requiredDraftAnimals: definition.requiredDraftAnimals
      };
      allocation.unitCount += count;
      allocation.capacitySlots += count * capacity;
      allocation.usedSlots += usedSlots;
      allocations.set(definition.id, allocation);
      remaining -= usedSlots;
      if (remaining <= 0.000001) return [...allocations.values()];
    }
  }
  return null;
}

export function getLargestAvailableLandCapacity(marketId: number, draftAnimalId: string): number {
  const draftAnimal = getDraftAnimalType(draftAnimalId);
  const ledger = findLedger(marketId);
  // A kind with none of its own free can still be hired while the carriers have some to lend (§3).
  const canHire = (assetId: string) => {
    const balance = ledger?.landAssets.find(asset => asset.assetId === assetId);
    return balance ? (balance.hired ?? 0) < hireCap(balance, ledger) : false;
  };
  return getAvailability(marketId).reduce((largest, asset) => {
    if (asset.available <= 0 && !canHire(asset.assetId)) return largest;
    const definition = getLandTransportDefinition(asset.assetId);
    if (!definition) return largest;
    const capacity = landVehicleCapacity(definition, draftAnimal);
    return Math.max(largest, capacity);
  }, 0);
}

export function getHireableLandCapacitySlots(marketId: number, draftAnimalId: string): number {
  const ledger = ensureLedger(marketId);
  if (!ledger) return 0;
  const draftAnimal = getDraftAnimalType(draftAnimalId);
  return ledger.landAssets.reduce((sum, asset) => {
    const definition = getLandTransportDefinition(asset.assetId);
    if (!definition) return sum;
    const capacity = landVehicleCapacity(definition, draftAnimal);
    return sum + capacity * hireCap(asset, ledger);
  }, 0);
}

export function getFleetCapacitySlots(marketId: number, mode: "land" | "sea", draftAnimalId: string): number {
  const ledger = ensureLedger(marketId);
  if (!ledger) return 0;
  if (mode === "sea") {
    return ledger.waterAssets
      .filter(asset => asset.state !== "maintenance")
      .reduce((sum, asset) => sum + hullCapacity(asset), 0);
  }
  const draftAnimal = getDraftAnimalType(draftAnimalId);
  return ledger.landAssets.reduce((sum, asset) => {
    const definition = getLandTransportDefinition(asset.assetId);
    if (!definition) return sum;
    const capacity = landVehicleCapacity(definition, draftAnimal);
    return sum + capacity * (asset.available + asset.reserved + asset.inTransit);
  }, 0);
}

export function getLargestAvailableRouteCapacity(
  marketId: number,
  routeSegments: readonly TradeRouteSegment[],
  draftAnimalId: string,
  options: { awaitVessel?: boolean },
  waterAssetModeActive: boolean
): number {
  const modes = new Set(routeSegments.map(segment => segment.type));
  const capacities: number[] = [];
  if (modes.has("land")) capacities.push(getLargestAvailableLandCapacity(marketId, draftAnimalId));
  if ((modes.has("sea") || modes.has("water")) && waterAssetModeActive) {
    const { largest, afloat } = getLargestHulls(seaDepartureMarketId(routeSegments) ?? marketId);
    capacities.push(largest > 0 || !options.awaitVessel ? largest : afloat);
  }
  if (modes.has("river")) {
    const free = getAvailability(marketId)
      .filter(asset => asset.assetId === "river-barge" && asset.available > 0)
      .reduce((largest, asset) => Math.max(largest, asset.cargoCapacitySlots), 0);
    capacities.push(free > 0 || !options.awaitVessel ? free : RIVER_BARGE_CARGO_CAPACITY_SLOTS);
  }
  return capacities.length ? Math.min(...capacities) : Number.POSITIVE_INFINITY;
}

/** The largest free hull, of any owner, lying at the port the sea leg leaves from (§10.6), and the largest in service anywhere. */
function getLargestHulls(portMarketId: number): { largest: number; afloat: number } {
  let largest = 0;
  let afloat = 0;
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? []) {
      const slots = hullCapacity(asset);
      if (isFreeAt(asset, portMarketId)) largest = Math.max(largest, slots);
      if (asset.state !== "maintenance") afloat = Math.max(afloat, slots);
    }
  return { largest, afloat };
}
