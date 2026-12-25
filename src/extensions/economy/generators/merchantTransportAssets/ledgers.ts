/** The transport ledger of each market. */

import {
  getMarketById,
  getMerchantOrganizations,
  getMerchantTransportLedgers,
  getWorldContext,
  setMerchantTransportLedgers
} from "@/extensions/economy/economyContext";
import type { Caravan, MerchantTransportLedger } from "../marketTypes";
import { createLandAssets } from "./landFleet";

function getOrganizationId(marketId: number): number | undefined {
  return getMerchantOrganizations().find(organization => organization.homeMarketId === marketId)?.i;
}

export function findLedger(marketId: number): MerchantTransportLedger | undefined {
  return getMerchantTransportLedgers().find(ledger => ledger.marketId === marketId);
}

export function ensureLedger(marketId: number): MerchantTransportLedger | null {
  if (!getMarketById(marketId)) return null;
  const existing = findLedger(marketId);
  if (existing) {
    existing.organizationId = getOrganizationId(marketId);
    existing.waterAssets ??= [];
    existing.riverAssets ??= [];
    return existing;
  }

  const ledger: MerchantTransportLedger = {
    marketId,
    organizationId: getOrganizationId(marketId),
    landAssets: createLandAssets(marketId),
    riverAssets: [],
    waterAssets: [],
    lastReconciledTick: 0
  };
  const ledgers = getMerchantTransportLedgers();
  ledgers.push(ledger);
  setMerchantTransportLedgers(ledgers);
  return ledger;
}

export function getDispatcherMarketId(caravan: Pick<Caravan, "seller" | "sellerType">): number | null {
  if (caravan.sellerType === "market") return getMarketById(caravan.seller) ? caravan.seller : null;
  const burg = getWorldContext().pack.burgs?.[caravan.seller];
  const marketId = burg?.market;
  return typeof marketId === "number" && getMarketById(marketId) ? marketId : null;
}
