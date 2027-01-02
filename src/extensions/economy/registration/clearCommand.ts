import type { SimulationExtensionAPI } from "@/types/extension-api";
import { clearNavyWagesOwed } from "../context/navyWages";
import {
  ANNUAL_GATE,
  clearAnnualGateYear,
  getWorldContext,
  setBurgMarketLedgers,
  setCaravans,
  setDeals,
  setGoodCellColumn,
  setGoods,
  setGreatLibraryNextId,
  setGreatLibraryProjects,
  setGuildChapters,
  setIndividualSkills,
  setMarketCellColumn,
  setMarkets,
  setSmithingWorkshopLedgers
} from "../economyContext";
import { clearBurgMarketLedgers } from "../generators/burgMarketLedgers";
import { ConstructionOperations } from "../generators/constructionEmployment";
import { clearConstructionHireState } from "../generators/constructionHire";
import { DamSites } from "../generators/damSites";
import { Dams } from "../generators/dams";
import { DevelopmentPotential } from "../generators/developmentPotential";
import { clearEscortHiringSession } from "../generators/escortHire";
import { clearEscortHireState } from "../generators/escortJobPostings";
import { ExportStaging } from "../generators/exportStaging";
import { dismissFamineRefugees } from "../generators/famineRefugees";
import { clearFaunaPopulation } from "../generators/faunaPopulation";
import { resetEffectiveCapacities } from "../generators/foodImportNetwork";
import { InnFacilities } from "../generators/innFacilities";
import { InnStays } from "../generators/innStays";
import { LeveeSites } from "../generators/leveeSites";
import { Levees } from "../generators/levees";
import { clearLiveAnimalCatchAccumulators } from "../generators/liveAnimalCatch";
import { invalidateLivestockBodyPolicyCache } from "../generators/livestockBodyPolicy";
import { clearFlowDiagnostics } from "../generators/marketFlowDiagnostics";
import { clearMarketManagers } from "../generators/marketManagers";
import { clearMerchantOrganizations } from "../generators/merchantOrganizations";
import { clearMarketMerchantPortfolios } from "../generators/merchantPortfolios";
import { MerchantTransportAssets } from "../generators/merchantTransportAssets";
import { MerchantYardMaterials } from "../generators/merchantYardMaterials";
import { MetallurgWork } from "../generators/metallurgWork";
import { MilitaryResources } from "../generators/militaryResources";
import { MineOperations } from "../generators/mineOperations";
import { MineralResources } from "../generators/mineralResources";
import { Minting } from "../generators/minting";
import { OverseasRelations } from "../generators/overseasRelations";
import { clearPlayerMarketCommerce } from "../generators/playerCommerce";
import { clearPublicWorksSettlements } from "../generators/publicWorks";
import { QuarryOperations } from "../generators/quarryOperations";
import { RegionalWaterAuthority } from "../generators/regionalWaterAuthority";
import { clearRetailInventory } from "../generators/retailInventory";
import { SaltLogistics } from "../generators/saltLogistics";
import { ShipyardPriceDemand } from "../generators/shipyardPriceDemand";
import { SmelterOperations } from "../generators/smelterOperations";
import { SmelterOreDemand } from "../generators/smelterOreDemand";
import { StrategicProcurement } from "../generators/strategicProcurement";
import { clearStrategicProcurementExpenses } from "../generators/taxes-generator";
import { clearResearchHireState } from "../generators/technologyResearchHire";
import { clearCullHiringSession } from "../generators/threatCullHire";
import { clearCullHireState } from "../generators/threatCullJobPostings";
import { TradeSecurity } from "../generators/tradeSecurity";
import { TransportAssetOrders } from "../generators/transportAssetOrders";
import { clearTreasuryAllocationSnapshots } from "../generators/treasuryAllocation";
import { UrbanLaborIntake } from "../generators/urbanLaborIntake";
import { clearUrbanPregnancy } from "../generators/urbanPregnancy";
import { UrbanWater } from "../generators/urbanWaterSystem";
import { clearMerchantHullOwnerships } from "../generators/vesselOwnership";
import { clearViticultureAllocationShares } from "../generators/viticultureAllocation";
import { VolcanicOperations } from "../generators/volcanicOperations";
import { ECONOMY_EXTENSION_ID } from "./extensionEvents";

/** Clears the whole economy of the map. */
export function registerClearCommand(api: SimulationExtensionAPI): () => void {
  return api.registerExtensionCommand({
    extensionId: ECONOMY_EXTENSION_ID,
    name: "clear",
    execute: value => {
      if (value !== undefined) throw new Error("economy.clear does not accept a payload");

      const world = getWorldContext();
      resetEffectiveCapacities(world.pack.burgs);
      DevelopmentPotential.clear();
      dismissFamineRefugees();
      UrbanLaborIntake.clear();
      clearBurgMarketLedgers();
      clearMarketManagers();
      clearMarketMerchantPortfolios();
      clearRetailInventory();
      clearPlayerMarketCommerce();
      MineOperations.clear();
      SmelterOperations.clear();
      QuarryOperations.clear();
      SaltLogistics.clear();
      VolcanicOperations.clear();
      ConstructionOperations.clear();
      InnFacilities.clear();
      InnStays.clear();
      UrbanWater.clear();
      RegionalWaterAuthority.clear();
      clearConstructionHireState();
      clearCullHireState();
      clearCullHiringSession();
      clearEscortHireState();
      clearEscortHiringSession();
      clearResearchHireState();
      clearUrbanPregnancy();
      MineralResources.clear();
      DamSites.clear();
      Dams.clear();
      LeveeSites.clear();
      Levees.clear();
      Minting.clear();
      MilitaryResources.clear();
      TradeSecurity.clear();
      OverseasRelations.clear();
      setGoods([]);
      setMarkets([]);
      setDeals([]);
      ExportStaging.clear();
      clearFlowDiagnostics();
      setCaravans([]);
      MerchantTransportAssets.clear();
      TransportAssetOrders.clear();
      MerchantYardMaterials.clear();
      SmelterOreDemand.clear();
      ShipyardPriceDemand.clear();
      setBurgMarketLedgers([]);
      clearMerchantOrganizations();
      clearMerchantHullOwnerships();
      clearNavyWagesOwed();
      if (world.pack.cells?.i) {
        setGoodCellColumn(new Uint16Array(world.pack.cells.i.length));
        setMarketCellColumn(new Uint16Array(world.pack.cells.i.length));
      }
      clearLiveAnimalCatchAccumulators();
      clearFaunaPopulation();
      invalidateLivestockBodyPolicyCache();
      clearViticultureAllocationShares();
      clearStrategicProcurementExpenses();
      clearTreasuryAllocationSnapshots();
      clearPublicWorksSettlements();
      StrategicProcurement.clear();
      setGuildChapters([]);
      clearAnnualGateYear(ANNUAL_GATE.guildChapters);
      setGreatLibraryProjects([]);
      clearAnnualGateYear(ANNUAL_GATE.greatLibrary);
      setGreatLibraryNextId(1);
      setIndividualSkills([]);
      setSmithingWorkshopLedgers([]);
      MetallurgWork.clear();
      return { changed: true };
    }
  });
}
