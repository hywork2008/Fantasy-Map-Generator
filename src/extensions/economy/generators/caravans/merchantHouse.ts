/** The merchant house that sends a caravan. */

import { getMerchantOrganizations } from "@/extensions/economy/economyContext";

export function resolveMerchantOrganizationId(dispatcherMarketId: number | null | undefined): number | undefined {
  if (dispatcherMarketId === null || dispatcherMarketId === undefined) return undefined;
  return getMerchantOrganizations().find(organization => organization.homeMarketId === dispatcherMarketId)?.i;
}
