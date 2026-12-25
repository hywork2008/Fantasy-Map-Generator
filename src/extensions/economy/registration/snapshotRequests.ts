import type { SimulationExtensionAPI } from "@/types/extension-api";
import {
  getBurgMarketLedgers,
  getCaravans,
  getMarkets,
  getMerchantOrganizations,
  getMerchantVesselOwnerships,
  getWorldContext
} from "../economyContext";
import { Goods } from "../generators/goods-generator";
import { getStateMountedCapacity } from "../generators/mountAvailability";
import { recordMerchantHullOwnership } from "../generators/vesselOwnership";
import { ECONOMY_EXTENSION_ID, type Listen } from "./extensionEvents";
import { isMerchantOperatorSnapshotRequest, isMountedCapacityRequest, isShipCompletedEvent } from "./payloads";

/** Answers other extensions' requests about cavalry, merchant hulls and caravan cargo, and notes finished market hulls. */
export function listenToSnapshotRequests(api: SimulationExtensionAPI, on: Listen): void {
  on("fmg:economy-mounted-capacity-request", event => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isMountedCapacityRequest(detail)) return;
    const capacity = getStateMountedCapacity(detail.stateId);
    if (capacity === undefined) return;
    detail.capacity = capacity;
    detail.handled = true;
  });

  on("fmg:economy-merchant-operator-snapshot-request", event => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isMerchantOperatorSnapshotRequest(detail)) return;
    const { pack } = getWorldContext();
    const marketByBurgId = new Map(getMarkets().map(market => [market.centerBurgId, market]));
    const organizationByMarketId = new Map(
      getMerchantOrganizations().map(organization => [organization.homeMarketId, organization])
    );
    const ledgerByBurgId = new Map(getBurgMarketLedgers().map(ledger => [ledger.burgId, ledger]));
    const charactersById = new Map((pack.characters ?? []).map(character => [character.i, character]));
    const ownershipByHullId = new Map(
      getMerchantVesselOwnerships().map(ownership => [ownership.shipHullId, ownership])
    );
    const result: Record<number, { ownerLabel: string; organizationName?: string; merchantNames: string[] }> = {};

    for (const hull of detail.hulls) {
      const burgId = hull.burgId;
      const market = marketByBurgId.get(burgId);
      const organization = market ? organizationByMarketId.get(market.i) : undefined;
      const merchantNames = (ledgerByBurgId.get(burgId)?.merchants ?? [])
        .toSorted((left, right) => right.share - left.share)
        .map(merchant => charactersById.get(merchant.characterId)?.name)
        .filter((name): name is string => Boolean(name));
      const ownership = ownershipByHullId.get(hull.id);
      const ownerLabel =
        ownership?.ownerKind === "merchantOrganization"
          ? (getMerchantOrganizations().find(candidate => candidate.i === ownership.ownerId)?.name ??
            "Unknown merchant organization")
          : ownership?.ownerKind === "merchant"
            ? (charactersById.get(ownership.ownerId)?.name ?? "Unknown merchant")
            : (pack.burgs[burgId]?.name ?? "Unnamed market");
      result[hull.id] = { ownerLabel, organizationName: organization?.name, merchantNames };
    }
    detail.result = result;
  });

  // Shipbuilding Vessel assets asks for short cargo labels for bound caravan ids (P2).
  on("fmg:economy-caravan-cargo-snapshot-request", event => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<{ caravanIds?: unknown; result?: Record<number, { label: string }> }>).detail;
    if (!detail || !Array.isArray(detail.caravanIds)) return;
    const caravanById = new Map(getCaravans().map(caravan => [caravan.i, caravan]));
    const result: Record<number, { label: string }> = {};
    for (const rawId of detail.caravanIds) {
      if (typeof rawId !== "number" || !Number.isInteger(rawId)) continue;
      const caravan = caravanById.get(rawId);
      if (!caravan) {
        result[rawId] = { label: "not found" };
        continue;
      }
      const payload = caravan.payload ?? [];
      if (payload.length === 0) {
        result[rawId] = { label: caravan.state === "loading" ? "loading (empty)" : "empty" };
        continue;
      }
      if (payload.length === 1) {
        const good = Goods.get(payload[0].goodId);
        result[rawId] = { label: good?.name ?? `Good #${payload[0].goodId}` };
        continue;
      }
      const first = Goods.get(payload[0].goodId)?.name ?? `Good #${payload[0].goodId}`;
      result[rawId] = { label: `${first} +${payload.length - 1}` };
    }
    detail.result = result;
  });

  on("fmg:shipbuilding-ship-completed", event => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (!isShipCompletedEvent(detail) || detail.owner !== "market") return;
    recordMerchantHullOwnership(detail.hullId, detail.burgId);
  });
}
