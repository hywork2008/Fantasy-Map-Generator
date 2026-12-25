import {
  isShipbuildingHullMaterialOutlook,
  isShipbuildingInitialStockRequest,
  isShipbuildingKeelViabilityRequest,
  isShipbuildingMaterialRequest,
  isShipbuildingMerchantHullsSnapshot,
  isShipbuildingProcurementStatusRequest,
  isShipbuildingShipGoodStockRequest,
  isShipbuildingSurplusShipRequest
} from "@/extensions/hostTypes";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { Markets } from "../generators/markets-generator";
import { MerchantTransportAssets } from "../generators/merchantTransportAssets";
import { MerchantYardMaterials } from "../generators/merchantYardMaterials";
import { payNavyCrew, settleNavyVoyageTrade } from "../generators/navyTrade";
import { seedShipbuildingInitialStock } from "../generators/shipbuildingInitialStock";
import { answerKeelViability } from "../generators/shipViability";
import { ShipyardPriceDemand } from "../generators/shipyardPriceDemand";
import { StrategicProcurement } from "../generators/strategicProcurement";
import { recordMerchantHullOwnership } from "../generators/vesselOwnership";
import { noteYardMaterialWait } from "../generators/yardMaterialReach";
import { ECONOMY_EXTENSION_ID, type Listen } from "./extensionEvents";

/** Answers Shipbuilding: materials, ship stock, merchant hulls, procurement, voyages and navy pay. */
export function listenToShipbuilding(api: SimulationExtensionAPI, on: Listen): void {
  // Shipbuilding asks synchronously so it can only advance construction work that this
  // market can fund with every required material. No direct Shipbuilding import: the
  // mutable CustomEvent detail is the extension boundary.
  on("fmg:shipbuilding-materials-requested", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (e as CustomEvent<unknown>).detail;
    if (!isShipbuildingMaterialRequest(detail)) return;
    detail.result = Markets.tryConsumeShipbuildingMaterials(
      detail.marketId,
      detail.materials,
      detail.timberCellId,
      detail.payerBurgId,
      detail.payerStateId,
      { yardBurgId: detail.burgId, owner: detail.owner, personMonths: detail.shipwrightPersonMonths ?? 0 }
    );
    // The days the yards wait for a material tell whether it reaches the market (shipyard-nails-supply.md §3 option D).
    if (detail.result.status === "insufficientMaterials")
      noteYardMaterialWait(detail.marketId, detail.owner, Object.keys(detail.result.missing));
  });

  on("fmg:shipbuilding-ship-good-stock-request", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (e as CustomEvent<unknown>).detail;
    if (!isShipbuildingShipGoodStockRequest(detail)) return;
    detail.result = Markets.getShipGoodStock(detail.marketId);
  });

  on("fmg:shipbuilding-keel-viability", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (e as CustomEvent<unknown>).detail;
    if (!isShipbuildingKeelViabilityRequest(detail)) return;
    answerKeelViability(detail);
  });

  on("fmg:shipbuilding-surplus-ship-completed", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (e as CustomEvent<unknown>).detail;
    if (!isShipbuildingSurplusShipRequest(detail)) return;
    detail.result = Markets.addSurplusShipStock(detail.marketId, detail.shipClassId, detail.burgId);
  });

  on("fmg:shipbuilding-merchant-hulls-snapshot", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (e as CustomEvent<unknown>).detail;
    if (!isShipbuildingMerchantHullsSnapshot(detail)) return;
    MerchantTransportAssets.reconcileMerchantHulls(detail.hulls);
    for (const hull of detail.hulls) recordMerchantHullOwnership(hull.id, hull.ownerId);
  });

  on("fmg:shipbuilding-merchant-hull-changed", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (e as CustomEvent<unknown>).detail;
    if (!isShipbuildingMerchantHullsSnapshot({ hulls: [detail] })) return;
    MerchantTransportAssets.requestMerchantHullSnapshot();
  });

  on("fmg:shipbuilding-merchant-hulls-unavailable", () => MerchantTransportAssets.setWaterAssetModeActive(false));
  MerchantTransportAssets.requestMerchantHullSnapshot();

  // Shipbuilding only reports its hulls, once a calendar month. Economy owns policy, payment, Deal,
  // Caravan, and delivery lifecycle after this extension boundary.
  on("fmg:shipbuilding-hull-material-outlook", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (e as CustomEvent<unknown>).detail;
    if (!isShipbuildingHullMaterialOutlook(detail)) return;
    StrategicProcurement.handleShipbuildingHullOutlook(detail);
    // Hulls the State does not own become their market's material demand (merchant-yard-material-supply.md §4).
    MerchantYardMaterials.update(detail.yards ?? []);
    // Every yard's coming month enters its market's price (shipyard-material-pricing.md).
    ShipyardPriceDemand.update(detail.hulls, detail.yards ?? []);
  });

  // New-map initial-stock warm-up only (§4.6). Unlike the reactive demand handler above, this
  // never spends treasury or spawns Caravans — it seeds market stock directly, once, from a
  // microtask Shipbuilding schedules right after this same fmg:generate-post-core pass generates
  // Goods/Markets/Production.
  on("fmg:shipbuilding-initial-stock-request", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (e as CustomEvent<unknown>).detail;
    if (!isShipbuildingInitialStockRequest(detail)) return;
    seedShipbuildingInitialStock(detail.demands);
  });

  on("fmg:shipbuilding-strategic-procurement-status-request", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const detail = (e as CustomEvent<unknown>).detail;
    if (!isShipbuildingProcurementStatusRequest(detail)) return;
    detail.result = StrategicProcurement.getShipbuildingProcurementStatus(detail.stateId, detail.destinationMarketId);
  });

  // Shipbuilding reports state ships trading on patrol and their crews; the goods and money move
  // here (navyTrade.ts, docs/plan/initial-wealth-calibration.md §8). Both run inside Shipbuilding's
  // tick, synchronously, so the money flows are attributed to that step.
  on("fmg:shipbuilding-voyage-trade", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const { stateId, homeBurgId, buildPoints, deltaYears } = (e as CustomEvent).detail as {
      stateId: number;
      homeBurgId: number;
      buildPoints: number;
      deltaYears: number;
    };
    if (stateId) settleNavyVoyageTrade(stateId, homeBurgId, buildPoints, deltaYears);
  });
  on("fmg:shipbuilding-navy-payroll", e => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const { stateId, homeBurgId, crew, deltaYears } = (e as CustomEvent).detail as {
      stateId: number;
      homeBurgId: number;
      crew: number;
      deltaYears: number;
    };
    if (stateId) payNavyCrew(stateId, homeBurgId, crew, deltaYears);
  });
}
