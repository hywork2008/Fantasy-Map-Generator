import { resetContextFallbacks } from "./context/economyApi";
import { clearFarmToolsFloor } from "./generators/farmToolsFloor";
import { clearMarketBuyerFactors } from "./generators/footwearDemand";
import { clearHorseIronwareBudget } from "./generators/horseIronwareBudget";
import { clearIronToolsDemandShares } from "./generators/ironToolsDemand";
import { invalidateLivestockBodyPolicyCache } from "./generators/livestockBodyPolicy";
import { Markets } from "./generators/markets-generator";
import { MerchantYardMaterials } from "./generators/merchantYardMaterials";
import { clearPortWarehouseCache } from "./generators/portWarehouses";
import { clearPublicWorksSettlements } from "./generators/publicWorks";
import { resetRetailInventoryCaches } from "./generators/retailInventory";
import { clearSaltRouteCache } from "./generators/saltFinance";
import { clearSeaRoutePorts } from "./generators/seaRoutePorts";
import { clearSeaSeasonCache } from "./generators/seaSeason";
import { clearAgriculturalClimateReaders } from "./generators/seasonalCropClimate";
import { ShipyardPriceDemand } from "./generators/shipyardPriceDemand";
import { SmelterOreDemand } from "./generators/smelterOreDemand";
import { clearStateFiscalReports } from "./generators/stateFiscalReport";
import { clearStrategicProcurementExpenses, clearVoyageIncome } from "./generators/taxes-generator";
import { clearTownBrickFloor } from "./generators/townBrickFloor";
import { TradeAnimation } from "./generators/trade-animation";
import { clearTreasuryAllocationSnapshots } from "./generators/treasuryAllocation";

/**
 * Economy's module state that must not reach the next world (docs/plan/world-teardown.md): caches checked only
 * against objects a world replace keeps (`pack`, the world) or the date, the last settlement's reports, and the
 * buffers between settlements. Each reset returns the module to a fresh page's state and leaves the saved slice
 * alone, so a world continued in this page advances as it would after a reload.
 */
export function teardownEconomyWorldState(): void {
  clearMarketBuyerFactors();
  clearHorseIronwareBudget();
  clearFarmToolsFloor();
  clearTownBrickFloor();
  clearIronToolsDemandShares();
  clearPortWarehouseCache();
  Markets.clearTradeRouteCache();
  // Keyed by start and end cells only.
  TradeAnimation.clearRouteCache();
  clearSeaRoutePorts();
  clearSaltRouteCache();
  clearSeaSeasonCache();
  clearAgriculturalClimateReaders();
  invalidateLivestockBodyPolicyCache();
  resetRetailInventoryCaches();
  clearVoyageIncome();
  clearStrategicProcurementExpenses();
  clearPublicWorksSettlements();
  // The previous world's furnace demand; the loaded one brings its own on the Economy slice.
  SmelterOreDemand.clear();
  // Not saved: the yards report their outlook on the first of the month, before anything reads it.
  ShipyardPriceDemand.clear();
  MerchantYardMaterials.clear();
  // The Treasury Overview shows the new world's first settlement, not the previous world's last one.
  clearStateFiscalReports();
  clearTreasuryAllocationSnapshots();
  resetContextFallbacks();
}
