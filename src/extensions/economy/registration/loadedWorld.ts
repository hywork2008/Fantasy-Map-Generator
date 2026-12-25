import { isRepairAtVersion, markRepairAtVersion } from "@/simulation/loadRepairs";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { getEconomySlice } from "../context/economyApi";
import {
  getDistantRealms,
  getMarkets,
  getMetallurgAssetLedgers,
  getMilitaryResourceLedgers,
  getMineOperations,
  getMintLedgers,
  getSmelterOperations,
  getTradeSecurityLedgers,
  getWorldContext
} from "../economyContext";
import { syncBurgMarketLedgers } from "../generators/burgMarketLedgers";
import { Caravans } from "../generators/caravans";
import {
  DEVELOPMENT_POTENTIAL_LOAD_REPAIR,
  DEVELOPMENT_POTENTIAL_LOAD_REPAIR_VERSION,
  DevelopmentPotential
} from "../generators/developmentPotential";
import { rebuildEscortJobPostings } from "../generators/escortJobPostings";
import { Goods } from "../generators/goods-generator";
import { scheduleLivestockFeedPeriods } from "../generators/livestockFeedSchedule";
import {
  compactLivestockLotLedger,
  LIVESTOCK_LOT_COMPACTION_LOAD_REPAIR,
  LIVESTOCK_LOT_COMPACTION_LOAD_REPAIR_VERSION,
  mergeOldMarketLivestockLots
} from "../generators/livestockLots";
import { Markets } from "../generators/markets-generator";
import { MetallurgWork } from "../generators/metallurgWork";
import { MilitaryResources } from "../generators/militaryResources";
import { MineOperations } from "../generators/mineOperations";
import { Minting } from "../generators/minting";
import { OverseasRelations } from "../generators/overseasRelations";
import { SmelterOperations } from "../generators/smelterOperations";
import { settleStartHomeWool, settleStartProvisioning } from "../generators/startProvisioning";
import { Taxes } from "../generators/taxes-generator";
import { rebuildCullJobPostings } from "../generators/threatCullJobPostings";
import { TradeSecurity } from "../generators/tradeSecurity";
import { isUnadvancedWorld, markWorldBirthHerdsSettled, settleWorldBirthHerds } from "../generators/worldBirthHerds";
import { runLoadedWorldMigration } from "../loadedWorldMigrations";
import { ECONOMY_EXTENSION_ID, type Listen } from "./extensionEvents";

/** Compact the livestock lot ledger and record that this world's ledger is kept compact. */
export function compactLivestockLots(): void {
  mergeOldMarketLivestockLots();
  compactLivestockLotLedger();
  markRepairAtVersion(
    getWorldContext().options,
    LIVESTOCK_LOT_COMPACTION_LOAD_REPAIR,
    LIVESTOCK_LOT_COMPACTION_LOAD_REPAIR_VERSION
  );
}

/** Upgrades the economy of a loaded world. */
export function listenToWorldLoaded(api: SimulationExtensionAPI, on: Listen): void {
  // Archives from before the Ore/Ingot split retain their old Good ids. Upgrade the
  // catalog after a full world replacement so market stock becomes Ore in place and
  // newly added Ingots/Cats begin at zero stock (no duplicated wealth).
  on("fmg:world-loaded", () => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    scheduleLivestockFeedPeriods(0);
    // Migrations of the loaded Economy run once per world, by the version it records
    // (loadedWorldMigrations.ts). A `.map` load ran the first two already at fmg:map-layers-reinitialized.
    runLoadedWorldMigration("saltworksOwnership");
    Goods.sync();
    Markets.sync();
    // The previous world's fiscal reports and treasury snapshots went with the world teardown
    // (worldTeardown.ts), before the replace.
    const migratedGoodsCatalog = runLoadedWorldMigration("goodsCatalog");
    Caravans.discardFreshCargo();
    Caravans.refreshLoadingPolicies();
    if (migratedGoodsCatalog) {
      Goods.sync();
      Markets.initializeMarketPrices();
    }
    // After the crop goods: the aggregate Grain becomes this save's Wheat.
    runLoadedWorldMigration("grainInventory");
    runLoadedWorldMigration("playerGrainInventory");
    // Run after the crop migration so a loaded map immediately receives crop-specific climate,
    // soil, and field-output columns rather than waiting for its next annual tick — once per
    // formula version, so a save/load continues the saved columns (§23).
    if (
      migratedGoodsCatalog ||
      !isRepairAtVersion(
        getWorldContext().options,
        DEVELOPMENT_POTENTIAL_LOAD_REPAIR,
        DEVELOPMENT_POTENTIAL_LOAD_REPAIR_VERSION
      )
    )
      DevelopmentPotential.generate();
    else DevelopmentPotential.restoreRiverResidualFlows();
    // Archives saved before compaction carry every shipment since the start (hundreds of MB);
    // compact once so they can be saved again. Later saves are compacted monthly and marked.
    if (
      !isRepairAtVersion(
        getWorldContext().options,
        LIVESTOCK_LOT_COMPACTION_LOAD_REPAIR,
        LIVESTOCK_LOT_COMPACTION_LOAD_REPAIR_VERSION
      )
    )
      compactLivestockLots();
    // A world saved before B1 and never advanced still receives its birth herds; an advanced world
    // keeps the herds it has grown.
    if (isUnadvancedWorld()) settleWorldBirthHerds(() => DevelopmentPotential.replanWorldBirth());
    else markWorldBirthHerdsSettled();
    // Last year's salt, clothes and bedding for a world saved at birth (start-provisioning.md).
    settleStartProvisioning();
    // A world saved at birth already holds its homes' settled plan.
    settleStartHomeWool();
    // Iron long known in settled land, opened once on worlds saved before docs/plan/iron-supply.md I1.
    const openedKnownDeposits = runLoadedWorldMigration("knownSurfaceDeposits");
    // Before the furnaces are rebuilt, so they take the rescaled ores' capacity (docs/plan/iron-supply.md §26.23).
    const rescaledDeposits = runLoadedWorldMigration("depositYieldScale");
    runLoadedWorldMigration("farmToolStock");
    if (
      openedKnownDeposits ||
      rescaledDeposits ||
      MineOperations.reanchorOperations() ||
      (!getSmelterOperations().length && getMineOperations().length)
    ) {
      SmelterOperations.generate();
    }
    if (!getTradeSecurityLedgers().length) TradeSecurity.generate();
    if (!getDistantRealms().length) OverseasRelations.generate();
    // Both run: each records its version (the armoury's scale, docs/plan/arms-stockpile.md §4.5).
    const migratedMetallurg = [
      runLoadedWorldMigration("metallurgUnitScale"),
      runLoadedWorldMigration("armsStockpile")
    ].some(Boolean);
    if (!getMetallurgAssetLedgers().length) {
      MetallurgWork.generate();
      MetallurgWork.settleMonthly();
    } else if (migratedMetallurg) {
      MetallurgWork.settleMonthly();
    }
    // A save from before the boards kept a schedule gets them posted; any other goes on with its own, an empty
    // board waiting for its refresh day included (docs/analytics/reload-reproducibility-20261223.md).
    if (!getEconomySlice()?.cadencePhases) {
      rebuildCullJobPostings();
      rebuildEscortJobPostings();
    }
  });
}

export function listenToLayersReinitialized(api: SimulationExtensionAPI, on: Listen): void {
  // The view rebuilt its layers for a loaded or regenerated map; upgrade the loaded economy data.
  on("fmg:map-layers-reinitialized", () => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    // The same once-per-world migrations as fmg:world-loaded, which follows and finds them recorded.
    runLoadedWorldMigration("saltworksOwnership");
    Goods.sync();
    Markets.sync();
    const migratedGoodsCatalog = runLoadedWorldMigration("goodsCatalog");
    Caravans.discardFreshCargo();
    Caravans.refreshLoadingPolicies();
    if (migratedGoodsCatalog) {
      Goods.sync();
      Markets.initializeMarketPrices();
    }
    const rescaledDeposits = runLoadedWorldMigration("depositYieldScale");
    runLoadedWorldMigration("farmToolStock");
    if (
      rescaledDeposits ||
      MineOperations.reanchorOperations() ||
      (!getSmelterOperations().length && getMineOperations().length)
    ) {
      SmelterOperations.generate();
    }
    // No refreshEconomyForGunpowderEra() here: it used to regenerate every market and run a production
    // cycle, which reset the saved economy on each load (docs/analytics/settlement-audit-20261202.md §B).
    // Gunpowder goods are gated live by isGoodEnabled(); the refresh runs only when the setting is toggled
    // (fmg:gunpowder-era-changed).
    // Backfill sales/poll tax rates for maps saved before this feature existed (keeps set rates).
    // Not Taxes.collectTaxes(): it is the month's whole state fiscal settlement (income, stipends,
    // living costs, military upkeep, discontent), so running it on each load paid out one extra
    // month every time (docs/analytics/settlement-audit-20261202.md §B).
    Taxes.defineTaxRates();
    if (!getMintLedgers().length && getMarkets().length) Minting.generate();
    if (!getMilitaryResourceLedgers().length && getMarkets().length) MilitaryResources.generate();
    if (!getTradeSecurityLedgers().length) TradeSecurity.generate();
    if (!getDistantRealms().length) OverseasRelations.generate();
    if (getMarkets().length) syncBurgMarketLedgers();
  });
}
