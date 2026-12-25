import { buildWorldRoster } from "@/extensions/characters/roster/build";
import { measureTickStep, measureTickStepAsync } from "@/extensions/hostUtils";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { getMarketCellColumn, getWorldContext } from "../economyContext";
import { reconcileAnnualBasicEmploymentWorkers } from "../generators/basicEmployment";
import { syncBurgMarketLedgers } from "../generators/burgMarketLedgers";
import { reanchorBurgWorks } from "../generators/burgWorksMarkets";
import { ConstructionOperations } from "../generators/constructionEmployment";
import { DamSites } from "../generators/damSites";
import { Dams } from "../generators/dams";
import { DevelopmentPotential } from "../generators/developmentPotential";
import {
  clearEconomyForInitialization,
  closeEconomyInitialization,
  type EconomyInitialization
} from "../generators/economyInitialization";
import { rebuildEscortJobPostings } from "../generators/escortJobPostings";
import { updateAnnualFaunaCohorts } from "../generators/faunaPopulation";
import { FoodProduction } from "../generators/foodProduction";
import { settleForestGlasshouses } from "../generators/forestGlasshouses";
import { settleForestTarKilns } from "../generators/forestTarKilns";
import { FortificationMastery } from "../generators/fortificationMastery";
import { Goods } from "../generators/goods-generator";
import { GuildChapters } from "../generators/guildChapters";
import { GuildKnowledge } from "../generators/guildKnowledge";
import { GuildSuccession } from "../generators/guildSuccession";
import { GuildTreasury } from "../generators/guildTreasury";
import { settleMonthlyHeating } from "../generators/heating";
import type { IncrementalBatchOptions } from "../generators/incrementalBatching";
import { InnFacilities } from "../generators/innFacilities";
import { InnStays } from "../generators/innStays";
import { LeveeSites } from "../generators/leveeSites";
import { Levees } from "../generators/levees";
import { invalidateLivestockBodyPolicyCache } from "../generators/livestockBodyPolicy";
import { Markets } from "../generators/markets-generator";
import { syncMarketMerchantPortfolios } from "../generators/merchantPortfolios";
import { MerchantTransportAssets } from "../generators/merchantTransportAssets";
import { MetallurgWork } from "../generators/metallurgWork";
import { MilitaryResources } from "../generators/militaryResources";
import { MineOperations } from "../generators/mineOperations";
import { MineralResources } from "../generators/mineralResources";
import { foundMiningTownsForOperations, getOperationsSince } from "../generators/miningTownFounding";
import { Minting } from "../generators/minting";
import { OverseasRelations } from "../generators/overseasRelations";
import { initializeRosterCash } from "../generators/personalCash";
import { Production } from "../generators/production-generator";
import { clearPublicWorksSettlements } from "../generators/publicWorks";
import { QuarryOperations } from "../generators/quarryOperations";
import { RegionalWaterAuthority } from "../generators/regionalWaterAuthority";
import { planRetailReplenishment, planRetailReplenishmentIncrementally } from "../generators/retailInventory";
import { SaltLogistics } from "../generators/saltLogistics";
import { SmelterOperations } from "../generators/smelterOperations";
import { settleStartMoney } from "../generators/startMoney";
import { settleStartHomeWool, settleStartProvisioning } from "../generators/startProvisioning";
import { clearStateFiscalReports } from "../generators/stateFiscalReport";
import { StrategicProcurement } from "../generators/strategicProcurement";
import { clearStrategicProcurementExpenses, clearVoyageIncome, Taxes } from "../generators/taxes-generator";
import { rebuildCullJobPostings } from "../generators/threatCullJobPostings";
import { TradeAnimation } from "../generators/trade-animation";
import { TradeSecurity } from "../generators/tradeSecurity";
import { clearTreasuryAllocationSnapshots } from "../generators/treasuryAllocation";
import { UrbanWater } from "../generators/urbanWaterSystem";
import { VolcanicOperations } from "../generators/volcanicOperations";
import { settleWorldBirthHerds } from "../generators/worldBirthHerds";
import { markLoadedWorldMigrationsCurrent } from "../loadedWorldMigrations";

/** Refresh the player-commerce projection after a market topology or stock source changes. */
export function synchronizePlayerCommerce(): void {
  measureTickStep("production:merchantPortfolios", () => syncMarketMerchantPortfolios());
  // planRetailReplenishment already reconciles once; do not call reconcile separately.
  measureTickStep("production:planRetail", () => planRetailReplenishment());
}

/**
 * After the catchments are redrawn outside the month's settlement (an editor command, a promoted town): quarries,
 * volcanic works, builders and mines trade on their site's market at once. Otherwise the January hiring review and
 * the inns, which run before the month's settlement re-anchors them, would price on the old (or a removed) market.
 */
export function reanchorWorksToCatchments(): void {
  reanchorBurgWorks();
  if (MineOperations.reanchorOperations()) SmelterOperations.generate();
}

/**
 * The economy's part of a town core founded after the markets were drawn (a promoted settlement, a seaborne
 * beachhead, a mining town): its bonus product, its market and catchment, and the works re-anchored to them.
 * `syncCommerce` refreshes the ledgers and the player commerce; generation leaves it to its own later steps.
 * `openMarket` false joins the market of the town's cell without founding one: a mining town trades where its
 * mine did, and a market of its own could not crew the mine (docs/plan/mineral-earth-composition.md §4.5).
 * Several towns founded together (the mining towns of one generation or survey) share one redraw of the
 * catchments, one re-anchoring of the works and one refresh of the commerce.
 */
export function enrichFoundedSettlements(
  towns: readonly { cellId: number; burgId: number }[],
  { syncCommerce = true, openMarket = true } = {}
): void {
  if (!towns.length) return;
  const { burgs } = getWorldContext().pack;
  let assignedGood = false;
  let createdMarket = false;
  for (const { cellId, burgId } of towns) {
    assignedGood = Goods.assignBiomeProduct(cellId) !== null || assignedGood;
    // Frontier polities share one market with their founding merchants. A new
    // village joins that catchment; only a state that still has no market
    // (typically a seaborne beachhead that founded a new polity) opens one.
    if (burgs[burgId] && openMarket)
      createdMarket = Boolean(Markets.addMarket(burgId, { spaced: true })) || createdMarket;
  }
  if (createdMarket || Markets.usesStateBoundedTerritories()) Markets.expandTerritories();
  const marketColumn = getMarketCellColumn();
  for (const { cellId, burgId } of towns) if (burgs[burgId]) burgs[burgId].market = marketColumn[cellId] || 0;
  // A new catchment can also cover an already-opened mine that was still paying labour
  // and delivering Ore to the old capital hinterland.
  reanchorWorksToCatchments();

  // A changed bonus product and a new urban worker both reach production at the next
  // calendar month's settlement; no settlement of its own (see settlementMonthsDue).
  if (assignedGood) Markets.invalidateRuralProductionCache();
  if (!syncCommerce) return;
  syncBurgMarketLedgers();
  synchronizePlayerCommerce();
}

/**
 * Founds the mining towns of the mines opened since `previousCount` operations and enriches them together
 * (docs/plan/mineral-earth-composition.md §4.5). Returns the towns founded.
 */
export function foundMiningTownsSince(previousCount: number, options?: { syncCommerce?: boolean }) {
  const towns = foundMiningTownsForOperations(getOperationsSince(previousCount));
  enrichFoundedSettlements(towns, { ...options, openMarket: false });
  return towns;
}

/** Runs one step of the economy's generation; the map-ready task times and logs each. */
type GenerationStep = <T>(label: string, fn: () => T) => T;

/**
 * The economy's generation up to the first production: the same steps for a new map (the "Preparing economy"
 * map-ready task) and for the economy's initialization (initializeEconomy, docs/plan/economy/regeneration-balance.md
 * §14). `seedMissingTreasuries` gives the start reserve to the States whose treasury the initialization cleared.
 */
export function generateEconomyBeforeProduction(step: GenerationStep, { seedMissingTreasuries = false } = {}): void {
  // A new map reuses state ids from 0 — any voyage income buffered against the
  // previous map's states must not carry over.
  step("clearVoyageIncome", () => clearVoyageIncome());
  step("clearStrategicProcurementExpenses", () => clearStrategicProcurementExpenses());
  step("clearTreasuryAllocationSnapshots", () => clearTreasuryAllocationSnapshots());
  step("clearPublicWorksSettlements", () => clearPublicWorksSettlements());
  step("clearStateFiscalReports", () => clearStateFiscalReports());
  step("StrategicProcurement.clear", () => StrategicProcurement.clear());
  step("TradeAnimation.clearRouteCache", () => TradeAnimation.clearRouteCache());
  step("MineralResources.generate", () => MineralResources.generate());
  // Deterministic river-siting scan (docs/plan/dam-flood-control-and-hydropower.md §3).
  step("DamSites.generate", () => DamSites.generate());
  step("Dams.clear", () => Dams.clear());
  // Same rationale (docs/plan/river-levee-and-flood-damage.md §3.2).
  step("LeveeSites.generate", () => LeveeSites.generate());
  step("Levees.clear", () => Levees.clear());
  // Goods before DevelopmentPotential (2026-08-07, docs/plan/fauna-biome-realism.md §3 Phase
  // B follow-up): DevelopmentPotential.generate() -> storeAgriculture() ->
  // allocateRuralOccupations() calls calculateHusbandryDemand()/calculateViticultureDemand(),
  // both of which read getGoods() to find Cattle/Sheep/.../Grapes. Running DevelopmentPotential
  // first meant getGoods() was still empty on every fresh generation, so husbandryRequiredWorkers/
  // viticultureRequiredWorkers (and so every grazed-species fauna stock and Grapes/Wine output)
  // were silently 0 for the map's entire first year, self-correcting only once
  // updateAnnualAgriculture() re-ran on the first "Advance Time" tick (found via live-map
  // verification while diagnosing "Cattle/Sheep never appear").
  step("Goods.generate", () => Goods.generate());
  // A new catalog and the economy made after it are in the current shape (loadedWorldMigrations.ts).
  step("markLoadedWorldMigrationsCurrent", () => markLoadedWorldMigrationsCurrent());
  step("DevelopmentPotential.generate", () => DevelopmentPotential.generate());
  step("Markets.generate", () => Markets.generate());
  step("SaltLogistics.generate", () => SaltLogistics.generate());
  // Seed every eligible cell's fauna stock now rather than waiting for the first annual
  // tick (2026-08-07, docs/plan/fauna-biome-realism.md §3 Phase G): without this, a stock
  // entry only gets created lazily on that cell's first hunting/husbandry draw, so cells
  // that hadn't been assigned a hunter yet showed "Wild: 0" in CellInfo next to same-biome
  // neighbors already in the thousands — an artifact of allocation order, not ecology. This
  // call unconditionally seeds every land cell at ~60% of its actual carrying capacity
  // (initializeStock(), same as the annual update does), matching what the first Advance
  // Time tick would have produced anyway.
  step("updateAnnualFaunaCohorts", () => updateAnnualFaunaCohorts());
  // Pasture, herders and herds start settled together, like towns and people
  // (docs/plan/livestock-world-birth-herds.md, B1).
  step("settleWorldBirthHerds", () => settleWorldBirthHerds(() => DevelopmentPotential.replanWorldBirth()));
  step("MerchantTransportAssets.requestMerchantHullSnapshot", () =>
    MerchantTransportAssets.requestMerchantHullSnapshot()
  );
  step("MineOperations.generate", () => MineOperations.generate());
  step("foundMiningTowns", () => foundMiningTownsSince(0, { syncCommerce: false }));
  step("SmelterOperations.generate", () => SmelterOperations.generate());
  step("QuarryOperations.generate", () => QuarryOperations.generate());
  step("VolcanicOperations.generate", () => VolcanicOperations.generate());
  step("ConstructionOperations.generate", () => ConstructionOperations.generate());
  step("settleStartProvisioning", () => settleStartProvisioning());
  step("Minting.generate", () => Minting.generate());
  step("MilitaryResources.generate", () => MilitaryResources.generate());
  step("TradeSecurity.generate", () => TradeSecurity.generate());
  step("OverseasRelations.generate", () => OverseasRelations.generate());
  step("Taxes.defineTaxRates", () => Taxes.defineTaxRates({ seedMissingTreasuries }));
  step("FoodProduction.seedFoodLedgerBootstrap", () => FoodProduction.seedFoodLedgerBootstrap());
}

/** The economy's generation between the first production and the player commerce's first sync. */
export function generateEconomyAfterProduction(step: GenerationStep): void {
  // Fresh maps have mines/craft already staffed, but administration, construction, and
  // the basic/service employment summary only exist after this reconcile. Use the
  // initial path so a settled starting world is not 75% urban-unemployed on day one.
  step("reconcileAnnualBasicEmploymentWorkers", () => reconcileAnnualBasicEmploymentWorkers({ initial: true }));
  // After the first production has settled the farm homes' wool need (start-provisioning).
  step("settleStartHomeWool", () => settleStartHomeWool());
  step("settleMonthlyHeating", () => settleMonthlyHeating());
  step("settleForestGlasshouses", () => settleForestGlasshouses());
  step("settleForestTarKilns", () => settleForestTarKilns());
  step("Taxes.collectTaxes", () => Taxes.collectTaxes());
  step("MetallurgWork.generate", () => MetallurgWork.generate());
  step("MetallurgWork.settleMonthly", () => MetallurgWork.settleMonthly());
  // Production has now observed this map's real metallurgy practitioners. Bootstrap the
  // first guild masters immediately rather than waiting for the player's first Advance
  // Time action; GuildTreasury then gives every new master both workshop capital and a
  // personal starting purse in this same generation transaction.
  step("GuildKnowledge.settleAnnual", () => GuildKnowledge.settleAnnual());
  const guildSuccessions = step("GuildSuccession.settleAnnual", () => GuildSuccession.settleAnnual());
  step("GuildTreasury.seedNewGuildWorkingCapital", () => {
    for (const { burgId, domain } of guildSuccessions) {
      GuildTreasury.seedNewGuildWorkingCapital(burgId, domain);
    }
  });
  step("FortificationMastery.generate", () => FortificationMastery.generate());
}

/** The economy's generation after the player commerce's first sync, ending with the start money. */
export function generateEconomyAfterCommerce(step: GenerationStep): void {
  step("GuildChapters.seedAfterGenerate", () => GuildChapters.seedAfterGenerate());
  step("InnFacilities.generate", () => InnFacilities.generate());
  step("InnStays.clear", () => InnStays.clear());
  step("UrbanWater.generate", () => UrbanWater.generate());
  step("RegionalWaterAuthority.generate", () => RegionalWaterAuthority.generate());
  // Threat cull / pest job board (docs/plan/player-threat-cull-jobs.md PR-2).
  step("rebuildCullJobPostings", () => rebuildCullJobPostings({ clearAll: true }));
  // Escort (護衛) job board — all culture sets.
  step("rebuildEscortJobPostings", () => rebuildEscortJobPostings({ clearAll: true }));
  // Last of the generation money: guild capital, chapters and the first production are seeded above.
  step("settleStartMoney", () => settleStartMoney());
}

/**
 * The economy's initialization (`初期化`, docs/plan/economy/regeneration-balance.md §4.3, §14): Tools' Economy in a
 * world that already has an economy. Everything the economy holds is cleared and made again with the steps a new map
 * takes, the map, towns, States and people staying. The money removed and made, and the stock, are posted to the
 * ledgers (economyInitialization.ts), so the settlement period runs on: Balance History shows the initialization.
 */
export function initializeEconomy(api: SimulationExtensionAPI): void {
  finishEconomyInitialization(api, beginEconomyInitialization());
}

/** The initialization's first half: the economy cleared, its money posted as going to `external`. */
export function beginEconomyInitialization(): EconomyInitialization {
  invalidateLivestockBodyPolicyCache();
  return clearEconomyForInitialization();
}

/** The initialization's second half: the economy made again with a new map's steps, its money from `external`. */
export function finishEconomyInitialization(api: SimulationExtensionAPI, initialization: EconomyInitialization): void {
  const step: GenerationStep = (_label, fn) => fn();
  generateEconomyBeforeProduction(step, { seedMissingTreasuries: true });
  Production.produce();
  generateEconomyAfterProduction(step);
  synchronizePlayerCommerce();
  generateEconomyAfterCommerce(step);
  // The personal cash map-ready task's work: the people's purses, paid from the towns' households.
  if (api.isExtensionEnabled("characters")) initializeRosterCash(buildWorldRoster());
  closeEconomyInitialization(initialization);
}

/**
 * Same refresh as synchronizePlayerCommerce() (identical output — planRetailReplenishment's
 * cost dwarfs syncMarketMerchantPortfolios' in every profiled run), but awaits
 * planRetailReplenishmentIncrementally() so the browser stays responsive between market
 * batches. Used only by the "Preparing economy" Map Ready task's initial pass — every other
 * caller (job board / market / goods edit handlers, "economy.production.settle") keeps calling
 * the synchronous synchronizePlayerCommerce(), since they need an immediately-consistent result.
 */
export async function synchronizePlayerCommerceIncrementally(options: IncrementalBatchOptions): Promise<boolean> {
  const portfoliosStartedAt = performance.now();
  measureTickStep("production:merchantPortfolios", () => syncMarketMerchantPortfolios());
  console.log(
    `[Preparing economy] syncMarketMerchantPortfolios: ${Math.round(performance.now() - portfoliosStartedAt)} ms`
  );
  const retailStartedAt = performance.now();
  const replenished = await measureTickStepAsync("production:planRetail", () =>
    planRetailReplenishmentIncrementally(undefined, undefined, options)
  );
  console.log(
    `[Preparing economy] planRetailReplenishmentIncrementally: ${Math.round(performance.now() - retailStartedAt)} ms`
  );
  return replenished;
}
