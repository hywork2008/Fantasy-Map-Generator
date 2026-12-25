import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import {
  BRIDGE_SKEW_TECHNOLOGY_GATES,
  type BridgeSkewTier,
  type BridgeStructure,
  bridgeSkewLimitForTier,
  bridgeSkewTierForPeriod
} from "@/utils/bridgeSkewPolicy";
import { isGunpowderEraEnabled } from "@/utils/gunpowderEra";
import { continuousLivestockTechStageEffect } from "@/utils/livestockHusbandryPolicy";
import { isTechnologyStageAtLeast, progressKey } from "../technologyTypes";
import {
  getProgressIndex,
  getTechnologyAdoptionShare,
  getTechnologyStage,
  getTechnologyState,
  isTechnologyAtLeast
} from "./stageQueries";
import { getTechnologyPath } from "./technologyPath";

/** Uptake of a practice in a state: a single trial, normal use, or use everywhere. */
function workingUptake(technologyId: string, stateId: number): number {
  const stage = getTechnologyStage(technologyId, stateId);
  if (stage === "diffused") return 1;
  if (stage === "adopted") return 0.75;
  if (stage === "demonstrated") return 0.35;
  return 0;
}

/**
 * Multiplier on military gunpowder demand (lower = more efficient chemistry/logistics).
 * Pre-demonstration programs waste powder; adopted corned powder / mass firearms improve on baseline.
 */
export function getGunpowderDemandTechMultiplier(stateId: number): number {
  if (!isGunpowderEraEnabled(worldContext.options)) return 0;
  const black = getTechnologyStage("blackPowder", stateId);
  const corned = getTechnologyStage("cornedPowder", stateId);
  const mass = getTechnologyStage("massFirearms", stateId);
  if (isTechnologyStageAtLeast(mass, "adopted")) return 0.85;
  if (isTechnologyStageAtLeast(corned, "adopted")) return 0.9;
  if (isTechnologyStageAtLeast(corned, "demonstrated")) return 0.95;
  if (isTechnologyStageAtLeast(black, "adopted")) return 1;
  if (isTechnologyStageAtLeast(black, "demonstrated")) return 1.1;
  if (isTechnologyStageAtLeast(black, "known")) return 1.25;
  return 1.4;
}

/** Whether a state has the minimum technical knowledge to produce distilled liquor. */
export function isDistillationKnown(stateId: number): boolean {
  return isTechnologyAtLeast("distillation", stateId, "known");
}

/**
 * Highest ship class tier (0 sloop / 1 caravel / 2 galleon) allowed by the tech graph.
 * Tech points still apply separately in Shipbuilding.
 */
export function getMaxShipClassTierForState(stateId: number): number {
  if (isTechnologyAtLeast("coastalSteamNavigation", stateId, "demonstrated")) return 3;
  const hulls = getTechnologyStage("oceanGoingHulls", stateId);
  const navigation = getTechnologyStage("oceanNavigation", stateId);
  if (isTechnologyStageAtLeast(hulls, "adopted") && isTechnologyStageAtLeast(navigation, "known")) {
    return 2;
  }
  if (isTechnologyStageAtLeast(hulls, "demonstrated")) {
    return 1;
  }
  return 0;
}

/**
 * Local uptake of four-course rotation. Demonstration represents a limited trial,
 * while adoption and diffusion make the clover ley part of the normal field plan.
 */
export function getFourCourseRotationEffect(stateId: number): number {
  return workingUptake("fourCourseRotation", stateId);
}

function getContinuousLivestockNodeEffect(technologyId: string, stateId: number): number {
  if (!(stateId > 0)) return 0;
  const entry = getProgressIndex(getTechnologyState().progress).get(progressKey(technologyId, "state", stateId));
  return entry ? continuousLivestockTechStageEffect(entry.stage, entry.diffusion) : 0;
}

/**
 * Target livestock husbandry progress in [0, 2] driven by state agrarian/breeding practices:
 * Tier 0->1 from fourCourseRotation and Tier 1->2 from selectiveLivestockBreeding (gated on
 * fourCourseRotation reaching adopted). Tier 2->3 is driven by real market fertilizer stocks in the
 * economy layer rather than technology flags (docs/plan/economy/livestock-era-and-tech-hybrid.md §4.1-4.3).
 */
export function getStateLivestockTechTarget(stateId: number): number {
  if (!(stateId > 0)) return 0;
  const t1 = getContinuousLivestockNodeEffect("fourCourseRotation", stateId);
  const t2 = t1 >= 0.5 ? getContinuousLivestockNodeEffect("selectiveLivestockBreeding", stateId) : 0;
  return t1 + t2;
}

/**
 * How much atmospheric steam pumping supplements a state's mine drainage (0..1).
 * Demonstration is a single trial engine; adoption/diffusion are working installations.
 */
export function getAtmosphericSteamPumpingEffect(stateId: number): number {
  return workingUptake("atmosphericSteamPumping", stateId);
}

/** Extra drainage credit (0..0.5) applied on top of a mine's physical drainage works. */
export function getAtmosphericSteamDrainageBonus(stateId: number): number {
  return getAtmosphericSteamPumpingEffect(stateId) * 0.5;
}

/**
 * Local uptake of mechanized spinning and weaving (docs/plan/technology-development-roadmap.md
 * §8's 機械紡績・機械織機 node). Demonstration is a single mechanized workshop; adoption/diffusion
 * are the normal way the state's textiles guild works.
 */
export function getMechanizedTextilesEffect(stateId: number): number {
  return workingUptake("mechanizedTextiles", stateId);
}

/**
 * Local uptake of the internal combustion engine (docs/plan/technology-development-roadmap.md
 * §10's 内燃機関 node). Same "1/0.35/0.75/1" stage shape as getMechanizedTextilesEffect /
 * getAtmosphericSteamPumpingEffect. Deliberately unconsumed for now — no vehicle/vessel/power
 * system yet reads it, same as getAtmosphericSteamDrainageBonus. See docs/plan/petroleum-and-
 * internal-combustion-vertical-slice.md §1 non-goal 5.
 */
export function getInternalCombustionEngineEffect(stateId: number): number {
  return workingUptake("internalCombustionEngine", stateId);
}

/**
 * Local uptake of military/signal powder rockets (docs/plan/technology-development-roadmap.md
 * §11's 軍用・信号用火薬ロケット node). Same "1/0.35/0.75/1" stage shape as
 * getInternalCombustionEngineEffect. Deliberately unconsumed — roadmap §11 explicitly defers
 * strategic-weapon effects to a separate diplomacy/military design. See docs/plan/rocket-and-
 * space-development-vertical-slice.md §1 non-goal 3.
 */
export function getMilitarySignalRocketsEffect(stateId: number): number {
  return workingUptake("militarySignalRockets", stateId);
}

/**
 * Local uptake of multi-stage rockets and orbital insertion (docs/plan/technology-development-
 * roadmap.md §11's 多段化・軌道投入 node — the terminal node of the rocketry/space chain). Same
 * "1/0.35/0.75/1" stage shape as getInternalCombustionEngineEffect. Deliberately unconsumed — no
 * communication/observation/mapping/prestige system yet reads it. See docs/plan/rocket-and-space-
 * development-vertical-slice.md §1 non-goal 3.
 */
export function getStagingAndOrbitalInsertionEffect(stateId: number): number {
  return workingUptake("stagingAndOrbitalInsertion", stateId);
}

/** Max output multiplier mechanized spinning/weaving adds on top of the textiles guild-technique bonus. */
const MECHANIZED_TEXTILES_BONUS_MAX = 0.35;

/**
 * Ready-to-multiply Cloth/Garments/Sails output bonus (1 = no bonus), same "1 + max * ratio" shape
 * as GuildKnowledge.getGuildBonus — applied alongside it at production-generator.ts's textiles-
 * domain output step, not in place of it. See docs/plan/technology-development-roadmap.md §8.
 */
export function getMechanizedTextilesOutputMultiplier(stateId: number): number {
  return 1 + MECHANIZED_TEXTILES_BONUS_MAX * getMechanizedTextilesEffect(stateId);
}

/**
 * Bridge skew allowance for a state (docs/plan/bridge-skew-policy.md): the map's starting
 * historicalPeriod sets the floor, and adopting the surveying / precision-masonry technologies
 * during play raises it. stateId 0 or unknown states use the period floor alone.
 */
export function getStateBridgeSkewTier(stateId: number): BridgeSkewTier {
  let tier = bridgeSkewTierForPeriod(worldContext.options?.historicalPeriod);
  if (stateId > 0)
    for (const gate of BRIDGE_SKEW_TECHNOLOGY_GATES)
      if (gate.tier > tier && isTechnologyAtLeast(gate.technologyId, stateId, "adopted")) tier = gate.tier;
  return tier;
}

export function getStateBridgeSkewLimit(stateId: number, structure: BridgeStructure = "stone"): number {
  return bridgeSkewLimitForTier(getStateBridgeSkewTier(stateId), structure);
}

/** What is left of the archers' levy beside the State's guns: all of it but where the map's path has guns replace bows. */
export function getArcherLevyShare(stateId: number): number {
  const replaced = getTechnologyPath(simulationContext.currentYear)?.archersReplacedByGuns ?? 0;
  if (!replaced) return 1;
  return 1 - replaced * getTechnologyAdoptionShare({ id: "massFirearms", minimum: "demonstrated" }, stateId);
}

/** Whether a state knows how to blow laboratory vessels. */
export function isLaboratoryGlasswareKnown(stateId: number): boolean {
  return isTechnologyAtLeast("laboratoryGlassware", stateId, "known");
}

/** Whether a state has institutionalized apothecary compounding. */
export function isApothecaryCompoundingAdopted(stateId: number): boolean {
  return isTechnologyAtLeast("apothecaryCompounding", stateId, "adopted");
}
