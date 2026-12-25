import { resolveFastAdvanceRates } from "@/extensions/hostCore";
import { measureTickStep } from "@/extensions/hostUtils";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { registerClimateDebugCommands } from "../debug/climateDebugCommands";
import { registerMarketDebugCommands } from "../debug/marketDebugCommands";
import { registerMineDebugCommands } from "../debug/mineDebugCommands";
import { getMineOperations } from "../economyContext";
import { reconcileAnnualBasicEmploymentWorkers } from "../generators/basicEmployment";
import { ConstructionOperations } from "../generators/constructionEmployment";
import { DamSites } from "../generators/damSites";
import { Dams } from "../generators/dams";
import { DevelopmentPotential } from "../generators/developmentPotential";
import { applyFastForwardEconomySettlement } from "../generators/fastAdvanceEconomy";
import { updateAnnualFaunaCohorts } from "../generators/faunaPopulation";
import { FoodProduction } from "../generators/foodProduction";
import { Goods } from "../generators/goods-generator";
import { LeveeSites } from "../generators/leveeSites";
import { Levees } from "../generators/levees";
import { regenerateMarketNetwork } from "../generators/marketRegeneration";
import { MetallurgWork } from "../generators/metallurgWork";
import { MineOperations } from "../generators/mineOperations";
import { MineralResources } from "../generators/mineralResources";
import { Minting } from "../generators/minting";
import { Production } from "../generators/production-generator";
import { canRegenerateProduction, PRODUCTION_REGENERATION_AFTER_START } from "../generators/productionRegeneration";
import { QuarryOperations } from "../generators/quarryOperations";
import { closeSettlementPeriod, restartSettlementPeriod } from "../generators/settlementReport";
import { clearPrepaidStapleBills } from "../generators/slaughter";
import { SmelterOperations } from "../generators/smelterOperations";
import { refreshStateEconomySummaries } from "../generators/stateEconomySummary";
import { Taxes } from "../generators/taxes-generator";
import { VolcanicOperations } from "../generators/volcanicOperations";
import { parseSettlementRequest, runFoodCalendarMonths, runMonthlySettlement } from "../monthlySettlement";
import { foundMiningTownsSince, initializeEconomy, synchronizePlayerCommerce } from "./economyGeneration";
import { ECONOMY_EXTENSION_ID } from "./extensionEvents";
import { refreshEconomyForGunpowderEraData, requestMetallurgMaterials } from "./gunpowderEra";
import { compactLivestockLots } from "./loadedWorld";
import { isEconomyRegenerationRequest } from "./payloads";

/** The monthly settlement and the Tools regenerations. Returns what removes each. */
export function registerProductionCommands(api: SimulationExtensionAPI): (() => void)[] {
  return [
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "production.settle",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to settle production");
        }
        const request = parseSettlementRequest(value);
        if (!request) throw new Error("economy.production.settle needs a settlement request ({ kind })");
        // Fast-Forward path (docs/plan/advance-time-fast-forward.md §4.3(b), §4.5): one request kind
        // on the same command, rather than a parallel `production.settleFastForward`.
        // Replaces Production.produce()/MetallurgWork.*/Taxes.collectTaxes() with a flat annual
        // rate. The food calendar still runs for real, month by month, and so do
        // refreshStateEconomySummaries()/synchronizePlayerCommerce(), so Overview dialogs reflect the
        // new treasury/stock (§4.6).
        const settlementHost = { synchronizePlayerCommerce, requestMetallurgMaterials, compactLivestockLots };
        if (request.kind === "fastForward") {
          runFoodCalendarMonths(request, settlementHost);
          clearPrepaidStapleBills();
          measureTickStep("production:fastForward", () =>
            applyFastForwardEconomySettlement(request.monthsElapsed, resolveFastAdvanceRates(), api.appServices.rng)
          );
          measureTickStep("production:stateSummaries", () => refreshStateEconomySummaries());
          measureTickStep("production:playerCommerce", () => synchronizePlayerCommerce());
          closeSettlementPeriod(request);
          return { changed: true };
        }

        // The steps and their order: MONTHLY_SETTLEMENT_STEPS (monthlySettlement.ts).
        runMonthlySettlement(request, settlementHost);
        // The settlement report's period ends here (generators/settlementReport.ts; nothing while not recording).
        closeSettlementPeriod(request);
        return { changed: true };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "regenerate",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID))
          throw new Error("Economy must be enabled to regenerate data");
        if (!isEconomyRegenerationRequest(value)) throw new Error("economy.regenerate received an invalid target");
        if (value.target === "production" && !canRegenerateProduction()) {
          throw new Error(PRODUCTION_REGENERATION_AFTER_START);
        }

        if (value.target === "economy") {
          initializeEconomy(api);
          return { changed: true, result: { target: value.target } };
        }
        // Goods before DevelopmentPotential — see the matching comment at the main generation call
        // site (2026-08-07, docs/plan/fauna-biome-realism.md §3 Phase B follow-up): DevelopmentPotential
        // reads getGoods() (via calculateHusbandryDemand()/calculateViticultureDemand()) to find
        // Cattle/Sheep/.../Grapes, which is empty on the very first "economy" regenerate before Goods
        // has ever been generated.
        if (value.target === "goods") Goods.generate();
        if (value.target === "minerals") {
          MineralResources.generate();
          DevelopmentPotential.generate();
          // See the matching comment at the main generation call site — reseeds any cell whose fauna
          // stock hadn't been created yet instead of leaving it to appear lazily on first draw.
          updateAnnualFaunaCohorts();
          // Same "one-time deterministic geography scan" shape as MineralResources; no dedicated
          // regenerate target exists for river siting, so it rides along with "minerals".
          // docs/plan/dam-flood-control-and-hydropower.md §3.
          DamSites.generate();
          Dams.clear(); // Discard Dams built on the old site ids before they're regenerated.
          // Same rationale as DamSites (docs/plan/river-levee-and-flood-damage.md §3.2).
          LeveeSites.generate();
          Levees.clear(); // Discard Levees built on the old site ids before they're regenerated.
        }
        const repartition = value.target === "markets" ? regenerateMarketNetwork() : undefined;
        if (value.target === "minerals") MineOperations.generate();
        if (value.target === "minerals") SmelterOperations.generate();
        // Quarries are a separate site model from ore (docs/plan/urban-construction-industry.md
        // §3.2, decision D3) but regenerate together with the other physical extraction sites.
        if (value.target === "minerals") QuarryOperations.generate();
        // Depends on MineralResources' "volcanic" GeologicalProvinceKind cells, regenerated just
        // above under the same target gate (docs/plan/urban-construction-industry.md §3.4,
        // docs/plan/volcanic-biome-goods.md §3.3).
        if (value.target === "minerals") VolcanicOperations.generate();
        // Construction depends on QuarryOperations' hasQuarryAccess snapshot, so it regenerates
        // right after (docs/plan/urban-construction-industry.md §3.3).
        if (value.target === "minerals") ConstructionOperations.generate();
        if (value.target === "currency") Minting.generate();
        if (value.target === "production") {
          FoodProduction.seedFoodLedgerBootstrap();
          Production.produce();
          reconcileAnnualBasicEmploymentWorkers({ initial: true });
          Taxes.collectTaxes();
          MetallurgWork.fulfillFromMarkets();
          MetallurgWork.settleMonthly();
          requestMetallurgMaterials();
          MetallurgWork.refreshMaterialForecasts();
        }
        synchronizePlayerCommerce();
        // The markets' re-partition moves money and goods through the ledgers: the report keeps it (regeneration-balance.md §4.2).
        if (value.target !== "markets") restartSettlementPeriod();
        return { changed: true, result: { target: value.target, ...(repartition ? { repartition } : {}) } };
      }
    })
  ];
}

/** The gunpowder refresh, the debug commands and prospecting. Returns what removes each. */
export function registerRefreshAndDebugCommands(api: SimulationExtensionAPI): (() => void)[] {
  return [
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "refreshGunpowderEra",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to refresh gunpowder-era data");
        }
        if (value !== undefined) throw new Error("economy.refreshGunpowderEra does not accept a payload");

        const beforeTime = canRegenerateProduction();
        refreshEconomyForGunpowderEraData(beforeTime);
        if (beforeTime) restartSettlementPeriod();
        return { changed: true };
      }
    }),
    // docs/plan/simulation-debug-commands.md §5.3, §5.4.
    registerMineDebugCommands(command => api.registerExtensionCommand(command)),
    // docs/plan/simulation-debug-commands.md §5.5, §5.6.
    registerMarketDebugCommands(command => api.registerExtensionCommand(command)),
    // docs/plan/famine-relief-and-discontent.md §7 (P0).
    registerClimateDebugCommands(command => api.registerExtensionCommand(command)),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "mines.prospect",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) throw new Error("Economy must be enabled to prospect mines");
        if (value !== undefined) throw new Error("economy.mines.prospect does not accept a payload");

        const reanchoredOperations = MineOperations.reanchorOperations();
        const operationCount = getMineOperations().length;
        const result = MineOperations.prospect();
        foundMiningTownsSince(operationCount);
        if (result.discovered || reanchoredOperations) SmelterOperations.generate();
        return {
          changed: result.discovered > 0 || result.upgraded > 0 || reanchoredOperations > 0,
          result
        };
      }
    })
  ];
}
