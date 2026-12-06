import {
  getBurgMarketLedgers,
  getMarkets,
  getMerchantOrganizations,
  getMerchantVesselOwnerships,
  getWorldContext,
  setMerchantVesselOwnerships
} from "@/extensions/economy/economyContext";
import type { MerchantVesselOwnership } from "./vesselOwnershipTypes";

export function recordMerchantHullOwnership(shipHullId: number, burgId: number): void {
  const ownerships = getMerchantVesselOwnerships();
  if (ownerships.some(ownership => ownership.shipHullId === shipHullId)) return;

  // The market whose centre is the home port, else the one that serves it: a town's id is not a market's.
  const homeMarketId = getWorldContext().pack.burgs?.[burgId]?.market;
  const market =
    getMarkets().find(candidate => candidate.centerBurgId === burgId) ??
    getMarkets().find(candidate => candidate.i === homeMarketId);
  const organization = market
    ? getMerchantOrganizations().find(candidate => candidate.homeMarketId === market.i)
    : undefined;
  const dominantMerchant = getBurgMarketLedgers()
    .find(ledger => ledger.burgId === burgId)
    ?.merchants.toSorted((left, right) => right.share - left.share)[0];
  const ownership: MerchantVesselOwnership | undefined = organization
    ? { shipHullId, ownerKind: "merchantOrganization", ownerId: organization.i }
    : dominantMerchant
      ? { shipHullId, ownerKind: "merchant", ownerId: dominantMerchant.characterId }
      : market
        ? { shipHullId, ownerKind: "market", ownerId: market.i }
        : undefined;
  if (!ownership) return;
  setMerchantVesselOwnerships([...ownerships, ownership]);
}

export function clearMerchantHullOwnerships(): void {
  setMerchantVesselOwnerships([]);
}
