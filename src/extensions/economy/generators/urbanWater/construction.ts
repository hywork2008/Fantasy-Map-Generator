import { getGoods } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { postBurgCash } from "../accounts";
import { Markets } from "../markets-generator";
import { maxInvestableTier } from "../urbanWaterTech";
import type { WaterWorksProjectKind } from "../urbanWaterTypes";
import { payBurgWorks } from "../worksPayments";
import { masonryGuildStock } from "./burgReadings";
import type { CivicSettlement, MaintenanceSettlement } from "./institutionsAndUpkeep";
import type { BurgInvestmentInputs, InvestmentDemand } from "./investmentDemand";
import {
  canStartProject,
  projectForUpgrade,
  projectMaterialNeeds,
  projectTreasuryCost,
  targetTierForProject
} from "./projects";
import { asTier, clamp01 } from "./waterMath";

/** Share of liquid burg treasury available for construction (separate from maintenance). */
export const WATER_CONSTRUCTION_BUDGET_SHARE = 0.12;

/** Works on the chosen project for a year: pays for it, and raises the tier when it is finished. */
export function settleConstruction(
  args: BurgInvestmentInputs,
  demand: InvestmentDemand,
  civic: CivicSettlement,
  upkeep: MaintenanceSettlement
) {
  const { burg, system, people } = args;
  const { demandUrgency, droughtDemand } = demand;
  const { raceBias, effectiveUrgencyThreshold } = civic;
  const { cushion } = upkeep;
  const masonryStock = masonryGuildStock(burg.i!);
  let tier = system.tier;
  let { upgradeProgress, activeProject } = chooseProject(args, masonryStock, demand, civic);
  let constructionSpend = 0;
  let liftingWorksProgress = 0;

  if (
    activeProject &&
    (demandUrgency >= effectiveUrgencyThreshold * 0.45 ||
      (activeProject === "waterLiftingWorks" && droughtDemand >= effectiveUrgencyThreshold * 0.4))
  ) {
    const treasuryCost = projectTreasuryCost(activeProject, people);
    const liquidAfterMaint = Math.max(0, burg.treasury ?? 0);
    const constructBudget = Math.max(
      0,
      Math.min(liquidAfterMaint - cushion * 0.5, liquidAfterMaint * WATER_CONSTRUCTION_BUDGET_SHARE)
    );

    const cashShare = 0.55;
    const cashBudget = constructBudget * cashShare;
    const materialBudget = constructBudget * (1 - cashShare);
    const cashProgress = treasuryCost > 0 ? clamp01(cashBudget / treasuryCost) : 0;
    const cashSpend = rn(Math.min(cashBudget, treasuryCost * Math.max(0.05, 1 - upgradeProgress)), 2);

    const marketId = burg.market ?? 0;
    const { materialProgress, spend: materialSpend } = purchaseProjectMaterials(
      marketId,
      activeProject,
      people,
      materialBudget
    );

    const laborFallback = activeProject === "openDitches" && !marketId ? 0.35 : 0.1;
    const yearProgress =
      (Math.max(cashProgress, laborFallback) * 0.55 + materialProgress * 0.45) *
      (raceBias?.constructionSpeedMultiplier ?? 1);
    const urgencyBoost = 0.85 + Math.max(demandUrgency, droughtDemand) * 0.3;
    upgradeProgress = clamp01(upgradeProgress + yearProgress * urgencyBoost);

    constructionSpend = rn(cashSpend + materialSpend, 2);
    // Materials are bought at the town's market (the market's cash takes the price); the cash
    // share pays the town's labourers and suppliers (docs/plan/money-supply-mint.md §4.2).
    if (constructionSpend > 0) postBurgCash(burg, -constructionSpend, "water.construction");
    if (cashSpend > 0) payBurgWorks(burg, cashSpend);

    if (upgradeProgress >= 0.999) {
      const target = targetTierForProject(activeProject);
      if (target !== null) {
        tier = asTier(Math.max(tier, target));
      } else if (activeProject === "waterLiftingWorks") {
        liftingWorksProgress = 1;
      }
      upgradeProgress = 0;
      activeProject = null;
    }
  }

  return { tier, upgradeProgress, activeProject, constructionSpend, liftingWorksProgress, masonryStock };
}

/** The project to work on: the running one while it still makes sense, else the one the demand calls for. */
function chooseProject(
  args: BurgInvestmentInputs,
  masonryStock: number,
  demand: InvestmentDemand,
  civic: CivicSettlement
) {
  const { system, geography, people } = args;
  const { demandUrgency, droughtDemand } = demand;
  const { administrationBonus, effectiveUrgencyThreshold, institutions } = civic;
  const tier = system.tier;
  let upgradeProgress = system.upgradeProgress;
  let activeProject = system.activeProject;

  const maxTier = maxInvestableTier({
    waterLifting: system.waterLifting,
    municipalSanitation: Math.max(system.municipalSanitation, institutions.connectionPermitCoverage),
    sanitaryEngineering: system.sanitaryEngineering,
    connectionPermitCoverage: institutions.connectionPermitCoverage,
    dischargeRegulation: institutions.dischargeRegulation,
    administrationBonus
  });
  const suggested = projectForUpgrade(tier, maxTier);

  // Prefer water-lifting works under drought when supply is weak and stock is low.
  const preferLifting =
    droughtDemand >= effectiveUrgencyThreshold &&
    system.waterLifting < 0.45 &&
    system.serviceWaterCapacity < 0.55 &&
    canStartProject({
      project: "waterLiftingWorks",
      geography,
      masonryStock,
      people,
      waterLifting: system.waterLifting,
      municipalSanitation: system.municipalSanitation,
      sanitaryEngineering: system.sanitaryEngineering,
      connectionPermitCoverage: institutions.connectionPermitCoverage,
      dischargeRegulation: institutions.dischargeRegulation,
      administrationBonus
    });

  if (activeProject) {
    const target = targetTierForProject(activeProject);
    if (target !== null && tier >= target) {
      activeProject = null;
      upgradeProgress = 0;
    } else if (activeProject === "waterLiftingWorks" && system.waterLifting >= 0.85) {
      activeProject = null;
      upgradeProgress = 0;
    } else if (demandUrgency < effectiveUrgencyThreshold * 0.5 && !preferLifting) {
      // freeze
    }
  } else if (preferLifting) {
    activeProject = "waterLiftingWorks";
    upgradeProgress = 0;
  } else if (suggested && demandUrgency >= effectiveUrgencyThreshold) {
    if (
      canStartProject({
        project: suggested,
        geography,
        masonryStock,
        people,
        waterLifting: system.waterLifting,
        municipalSanitation: Math.max(system.municipalSanitation, institutions.connectionPermitCoverage),
        sanitaryEngineering: system.sanitaryEngineering,
        connectionPermitCoverage: institutions.connectionPermitCoverage,
        dischargeRegulation: institutions.dischargeRegulation,
        administrationBonus
      })
    ) {
      activeProject = suggested;
      upgradeProgress = 0;
    }
  }

  return { upgradeProgress, activeProject };
}

/**
 * Spend burg treasury on market goods for construction (Stone / Tools / Brick).
 * Returns fraction of requested materials obtained (cash-limited separately).
 */
function purchaseProjectMaterials(
  marketId: number,
  project: WaterWorksProjectKind,
  people: number,
  materialBudget: number
): { materialProgress: number; spend: number } {
  if (!marketId || materialBudget <= 0) return { materialProgress: 0, spend: 0 };
  const needs = projectMaterialNeeds(project, people);
  const goods = getGoods();
  const stone = goods.find(g => g.name === "Stone");
  const tools = goods.find(g => g.name === "Tools");
  const brick = goods.find(g => g.name === "Brick");

  const lines: Array<{ goodId: number; units: number }> = [];
  if (stone && needs.stone > 0) lines.push({ goodId: stone.i, units: needs.stone });
  if (tools && needs.tools > 0) lines.push({ goodId: tools.i, units: needs.tools });
  if (brick && needs.brick > 0) lines.push({ goodId: brick.i, units: needs.brick });
  if (!lines.length) return { materialProgress: 1, spend: 0 };

  const totalUnits = lines.reduce((sum, line) => sum + line.units, 0);
  let spend = 0;
  let obtained = 0;
  let remainingBudget = materialBudget;

  for (const line of lines) {
    const share = line.units / totalUnits;
    const lineBudget = remainingBudget * share;
    const { units, cost } = Markets.consumeForMarketInvestment(marketId, line.goodId, line.units, lineBudget);
    obtained += units;
    spend += cost;
    remainingBudget = Math.max(0, remainingBudget - cost);
  }

  return {
    materialProgress: clamp01(obtained / totalUnits),
    spend: rn(spend, 2)
  };
}
