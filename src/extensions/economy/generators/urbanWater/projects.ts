import { rn } from "@/extensions/hostUtils";
import {
  canStartAdvancedProject,
  projectForUpgrade as projectForUpgradeTech,
  projectMaterialNeedsPhase4,
  projectTreasuryCostPhase4,
  targetTierForProject as targetTierForProjectTech
} from "../urbanWaterTech";
import { MAX_INVESTABLE_TIER, type WaterSanitationTier, type WaterWorksProjectKind } from "../urbanWaterTypes";
import type { BurgWaterGeography } from "./geography";
import { clamp01 } from "./waterMath";

/** Masonry guild stock needed before covered culverts (tier 3) may start. */
export const COVERED_CULVERT_MASONRY_STOCK_MIN = 0.15;

/** Project that raises tier from `fromTier` toward `maxTier` (tech-gated). */
export function projectForUpgrade(
  fromTier: WaterSanitationTier,
  maxTier: WaterSanitationTier = MAX_INVESTABLE_TIER
): WaterWorksProjectKind | null {
  return projectForUpgradeTech(fromTier, maxTier);
}

export function targetTierForProject(project: WaterWorksProjectKind): WaterSanitationTier | null {
  return targetTierForProjectTech(project);
}

/** Whether a project is eligible given geography, guild skill, tech stocks, and outfall. */
export function canStartProject(args: {
  project: WaterWorksProjectKind;
  geography: BurgWaterGeography;
  masonryStock: number;
  people: number;
  waterLifting?: number;
  municipalSanitation?: number;
  sanitaryEngineering?: number;
  connectionPermitCoverage?: number;
  dischargeRegulation?: number;
  administrationBonus?: number;
}): boolean {
  const { project, geography, masonryStock, people } = args;
  if (people < 80 && project !== "openDitches" && project !== "waterLiftingWorks") return false;
  switch (project) {
    case "openDitches":
      return geography.slopeAdvantage >= 0.05 || geography.hasRiver || geography.isWetland || geography.isCoastal;
    case "stoneDrains":
      return geography.slopeAdvantage >= 0.08 || geography.hasRiver || geography.isCoastal;
    case "coveredCulverts":
      return (
        masonryStock >= COVERED_CULVERT_MASONRY_STOCK_MIN &&
        (geography.hasRiver || geography.isCoastal) &&
        (geography.slopeAdvantage >= 0.1 || geography.isWetland)
      );
    case "managedSewers":
    case "sanitarySeparation":
    case "waterLiftingWorks":
      return canStartAdvancedProject({
        project,
        masonryStock,
        waterLifting: args.waterLifting ?? 0,
        municipalSanitation: args.municipalSanitation ?? 0,
        sanitaryEngineering: args.sanitaryEngineering ?? 0,
        connectionPermitCoverage: args.connectionPermitCoverage ?? 0,
        dischargeRegulation: args.dischargeRegulation ?? 0,
        administrationBonus: args.administrationBonus ?? 1,
        hasRiver: geography.hasRiver,
        hasOutfall: geography.hasRiver || geography.isCoastal,
        people
      });
  }
}

/** Treasury cash cost to fully complete a project (materials charged separately). */
export function projectTreasuryCost(project: WaterWorksProjectKind, people: number): number {
  const late = projectTreasuryCostPhase4(project, people);
  if (late > 0) return late;
  const scale = 0.55 + clamp01(people / 15000) * 1.45;
  switch (project) {
    case "openDitches":
      return rn(40 * scale, 2);
    case "stoneDrains":
      return rn(120 * scale, 2);
    case "coveredCulverts":
      return rn(280 * scale, 2);
    default:
      return 0;
  }
}

/** Material units requested for a full project (Stone / Tools / Brick). */
export function projectMaterialNeeds(
  project: WaterWorksProjectKind,
  people: number
): {
  stone: number;
  tools: number;
  brick: number;
} {
  const late = projectMaterialNeedsPhase4(project, people);
  if (late.stone + late.tools + late.brick > 0) return late;
  const scale = 0.5 + clamp01(people / 15000);
  switch (project) {
    case "openDitches":
      return { stone: rn(2 * scale, 2), tools: rn(4 * scale, 2), brick: 0 };
    case "stoneDrains":
      return { stone: rn(18 * scale, 2), tools: rn(8 * scale, 2), brick: rn(4 * scale, 2) };
    case "coveredCulverts":
      return { stone: rn(36 * scale, 2), tools: rn(12 * scale, 2), brick: rn(14 * scale, 2) };
    default:
      return { stone: 0, tools: 0, brick: 0 };
  }
}
