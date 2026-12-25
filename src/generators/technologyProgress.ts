/**
 * Host-owned annual technology graph evaluator.
 * Design: docs/plan/technology-development-roadmap.md §12–§13 (Phases 1–3).
 *
 * Reads pack + optional extension slices as plain data (no extension module imports).
 * Effects are exposed via pure query helpers consumed by Economy / Shipbuilding.
 */

import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { getTimelineStage, TECHNOLOGY_PATHS, type TechnologyPath } from "@/data/technologyPaths";
import { pow } from "@/simulation/deterministicMath";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { getErroneousAbandonmentRate, isErroneousKnowledgeEnabled } from "@/simulation/erroneousKnowledgeSettings";
import { areTechnologyArrivalsEnabled, getTechnologyArrivalYears } from "@/simulation/technologyArrivalSettings";
import { HISTORICAL_PERIODS, historicalPeriodIndex } from "@/types/historicalPeriod";
import {
  BRIDGE_SKEW_TECHNOLOGY_GATES,
  type BridgeSkewTier,
  type BridgeStructure,
  bridgeSkewLimitForTier,
  bridgeSkewTierForPeriod
} from "@/utils/bridgeSkewPolicy";
import { getCultureKnowledgeValue } from "@/utils/cultureKnowledgeValue";
import { getCultureTradition } from "@/utils/cultureTradition";
import { isGunpowderEraEnabled } from "@/utils/gunpowderEra";
import { continuousLivestockTechStageEffect } from "@/utils/livestockHusbandryPolicy";
import {
  abandonmentInertia,
  contactMobility,
  type MedicalDoctrineShares,
  mercuryAvailability,
  nextAbandonment,
  practiceShare,
  venerealDiseasePressure
} from "@/utils/medicalDoctrinePolicy";
import { getWorldMoneyScale } from "@/utils/moneyScale";
import { isStateInActiveConflict } from "./activeConflict";
import { evaluateStateGremlinStatus } from "./gremlins";
import { getArrivedStage, getBordersFromPorts, raiseToStage } from "./technologyArrival";
import { getActiveTechnologyDefinitions, getTechnologyDefinition } from "./technologyDefinitions";
import { getTechnologyDevelopmentSpeed } from "./technologyDevelopmentSpeed";
import {
  getTechnologyRequirementEase,
  meetsTechnologyRequirement,
  type TechnologyRequirementKind
} from "./technologyRequirementEase";
import {
  createEmptyTechnologySimulationState,
  isTechnologyStageAtLeast,
  progressKey,
  type TechnologyDefinition,
  type TechnologyEraBand,
  type TechnologyProgress,
  type TechnologyScope,
  type TechnologySignalKey,
  type TechnologySignals,
  type TechnologySimulationState,
  type TechnologyStage,
  type TechnologyThresholds,
  type TechnologyWorldGates,
  technologyStageRank
} from "./technologyTypes";

/**
 * Knowledge-ratio mins a live TechnologyHint may treat as met on the known stage.
 * Counts, amounts, and physical pressures (mineDrainagePressure, sanitation, …) stay required.
 */
export const HINTABLE_KNOWN_RATIO_KEYS = [
  "experimentRecord",
  "administration",
  "printing",
  "naturalPhilosophy",
  "metallurgy",
  "woodworking",
  "masonry",
  "textiles",
  "instruments",
  "glassware",
  "medicine",
  "pyrotechnics"
] as const satisfies readonly (keyof TechnologySignals)[];

const HINTABLE_KNOWN_RATIO_KEY_SET: ReadonlySet<keyof TechnologySignals> = new Set(HINTABLE_KNOWN_RATIO_KEYS);

const DIFFUSION_ANNUAL_GAIN = 0.15;
/**
 * docs/plan/electric-power-and-telegraph.md §3.12 — an owner whose electricTelegraph has reached
 * adopted diffuses every technology up to 50% faster. Applied inside advanceStage() via the same
 * stageOf() closure prerequisitesMet() already reads, not a new TechnologySignals field.
 */
const TELEGRAPH_DIFFUSION_BONUS_MAX = 0.5;
/** Radio and electronic communication extend the telegraph-era diffusion gain. */
const RADIO_ELECTRONICS_DIFFUSION_BONUS_MAX = 0.5;
/** Demonstrated blackPowder without war can still advance if treasury demand is high. */
const WAR_OPTIONAL_TREASURY = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asStockArray(value: unknown): readonly Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}

function ensureTechnologyState(): TechnologySimulationState {
  if (!simulationContext.technology || typeof simulationContext.technology !== "object") {
    simulationContext.technology = createEmptyTechnologySimulationState();
  }
  const tech = simulationContext.technology;
  if (!Array.isArray(tech.progress)) tech.progress = [];
  if (tech.lastEvaluatedYear !== null && typeof tech.lastEvaluatedYear !== "number") {
    tech.lastEvaluatedYear = null;
  }
  return tech;
}

export function getTechnologyState(): TechnologySimulationState {
  const tech = ensureTechnologyState();
  // Older archives / mid-session loads may lack rows until the first annual tick.
  // Seed the start profile lazily so ship/gunpowder queries see medieval baselines.
  if (tech.progress.length === 0 && (worldContext.pack?.states?.length ?? 0) > 1) {
    seedTechnologyStartProfile(simulationContext.currentYear);
  }
  return tech;
}

export function resetTechnologyProgress(): void {
  simulationContext.technology = createEmptyTechnologySimulationState();
}

export function getTechnologyProgressEntries(): readonly TechnologyProgress[] {
  return getTechnologyState().progress;
}

/**
 * getTechnologyStage() is the single hottest technology read — every tech-gated Good candidate
 * in the per-burg production worker loop (production/workerLoop.ts's runWorkerLoop/
 * makeProductionDecision, via isGoodManufacturableInState) calls it once per candidate, many
 * thousand times per simulated year. `progress` has grown to (technologies × states) entries as
 * the tech graph expanded (77 technologies as of 2026-08-21, most "state"-scoped), so a linear
 * .find() over it here — repeated per candidate, per burg, per month — got measurably more
 * expensive purely from that catalogue growth (see docs/analytics/advance-year-benchmark-*.json).
 * `progress` is only ever replaced wholesale (never push/spliced in place — see the reassignments
 * in this file), so indexing it by array identity is safe: the cache rebuilds once whenever a new
 * array shows up (annual re-evaluation, map load/reset) and is reused for every read in between.
 */
let progressIndexCache: { source: TechnologyProgress[]; index: Map<string, TechnologyProgress> } | null = null;

function getProgressIndex(progress: TechnologyProgress[]): Map<string, TechnologyProgress> {
  if (progressIndexCache && progressIndexCache.source === progress) return progressIndexCache.index;
  const index = new Map(progress.map(p => [progressKey(p.technologyId, p.scope, p.ownerId), p]));
  progressIndexCache = { source: progress, index };
  return index;
}

export function getTechnologyStage(
  technologyId: string,
  ownerId: number,
  scope: TechnologyScope = "state"
): TechnologyStage {
  const progress = getTechnologyState().progress;
  const entry = getProgressIndex(progress).get(progressKey(technologyId, scope, ownerId));
  return entry?.stage ?? "locked";
}

export function isTechnologyAtLeast(
  technologyId: string,
  ownerId: number,
  minimum: TechnologyStage,
  scope: TechnologyScope = "state"
): boolean {
  return isTechnologyStageAtLeast(getTechnologyStage(technologyId, ownerId, scope), minimum);
}

/**
 * Recruitment-share multiplier (0..1) for a per-State military unit technology gate
 * (docs/plan/military-era-progression.md §3.3, MilitaryUnit.requiresTechnology). Returns 0 below
 * `gate.minimum` — military-generator.ts treats that as "this unit doesn't exist for this State
 * yet" and skips it entirely. At or above `minimum` it reuses the same "diffused=1 / adopted=0.75
 * / demonstrated=0.35 / known=0.1" ladder as getFourCourseRotationEffect() and the other
 * get*Effect() helpers above — so a unit gated at minimum:"adopted" (the common case so far)
 * necessarily opens abruptly at 0.75 (nothing between "locked to this State" and "adopted" can
 * satisfy that gate) and then keeps climbing toward 1 as adoption diffuses further; a unit gated
 * at a lower minimum (e.g. "demonstrated" or "known") eases in more gradually from 0.35 or 0.1.
 */
export function getTechnologyAdoptionShare(gate: { id: string; minimum: TechnologyStage }, stateId: number): number {
  const stage = getTechnologyStage(gate.id, stateId);
  if (!isTechnologyStageAtLeast(stage, gate.minimum)) return 0;
  if (stage === "diffused") return 1;
  if (stage === "adopted") return 0.75;
  if (stage === "demonstrated") return 0.35;
  return 0.1;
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
  const stage = getTechnologyStage("fourCourseRotation", stateId);
  if (stage === "diffused") return 1;
  if (stage === "adopted") return 0.75;
  if (stage === "demonstrated") return 0.35;
  return 0;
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
  const stage = getTechnologyStage("atmosphericSteamPumping", stateId);
  if (stage === "diffused") return 1;
  if (stage === "adopted") return 0.75;
  if (stage === "demonstrated") return 0.35;
  return 0;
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
  const stage = getTechnologyStage("mechanizedTextiles", stateId);
  if (stage === "diffused") return 1;
  if (stage === "adopted") return 0.75;
  if (stage === "demonstrated") return 0.35;
  return 0;
}

/**
 * Local uptake of the internal combustion engine (docs/plan/technology-development-roadmap.md
 * §10's 内燃機関 node). Same "1/0.35/0.75/1" stage shape as getMechanizedTextilesEffect /
 * getAtmosphericSteamPumpingEffect. Deliberately unconsumed for now — no vehicle/vessel/power
 * system yet reads it, same as getAtmosphericSteamDrainageBonus. See docs/plan/petroleum-and-
 * internal-combustion-vertical-slice.md §1 non-goal 5.
 */
export function getInternalCombustionEngineEffect(stateId: number): number {
  const stage = getTechnologyStage("internalCombustionEngine", stateId);
  if (stage === "diffused") return 1;
  if (stage === "adopted") return 0.75;
  if (stage === "demonstrated") return 0.35;
  return 0;
}

/**
 * Local uptake of military/signal powder rockets (docs/plan/technology-development-roadmap.md
 * §11's 軍用・信号用火薬ロケット node). Same "1/0.35/0.75/1" stage shape as
 * getInternalCombustionEngineEffect. Deliberately unconsumed — roadmap §11 explicitly defers
 * strategic-weapon effects to a separate diplomacy/military design. See docs/plan/rocket-and-
 * space-development-vertical-slice.md §1 non-goal 3.
 */
export function getMilitarySignalRocketsEffect(stateId: number): number {
  const stage = getTechnologyStage("militarySignalRockets", stateId);
  if (stage === "diffused") return 1;
  if (stage === "adopted") return 0.75;
  if (stage === "demonstrated") return 0.35;
  return 0;
}

/**
 * Local uptake of multi-stage rockets and orbital insertion (docs/plan/technology-development-
 * roadmap.md §11's 多段化・軌道投入 node — the terminal node of the rocketry/space chain). Same
 * "1/0.35/0.75/1" stage shape as getInternalCombustionEngineEffect. Deliberately unconsumed — no
 * communication/observation/mapping/prestige system yet reads it. See docs/plan/rocket-and-space-
 * development-vertical-slice.md §1 non-goal 3.
 */
export function getStagingAndOrbitalInsertionEffect(stateId: number): number {
  const stage = getTechnologyStage("stagingAndOrbitalInsertion", stateId);
  if (stage === "diffused") return 1;
  if (stage === "adopted") return 0.75;
  if (stage === "demonstrated") return 0.35;
  return 0;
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

type HistoricalPeriod = NonNullable<typeof worldContext.options.historicalPeriod>;

/**
 * Gunpowder-chain technologies (ERA_2, technologyDefinitions.ts) all ship with no `startStage` of
 * their own — every state begins "locked" and must organically climb known -> demonstrated ->
 * adopted via settleTechnologyAnnual()/advanceStage(), regardless of the map's historicalPeriod.
 * That means picking "Age of Exploration" never gave states credit for gunpowder chemistry and
 * cannon-founding already being established, widely known science by ~1450-1600 — a state started
 * exactly as ignorant of it as an earlyMedieval one. This only raises the starting FLOOR:
 * advanceStage() never regresses a stage (see its own comment), so a seeded "known"/"demonstrated"
 * start still lets a well-run state climb further toward "adopted"/"diffused" through play; it
 * just stops re-deriving the same secrecy premise from scratch on every map regardless of period.
 * - earlyMedieval / highMedieval: unchanged ("locked") — gunpowder weapons predate neither period
 *   in most real timelines; if gunpowderEraEnabled is manually turned on this early, it should
 *   still feel like a freshly invented, closely guarded curiosity.
 * - lateMedieval (~1300-1450): "known" — hand cannons and early bombards existed and were
 *   documented, but remained rare, crude, and far from standardized.
 * - ageOfExploration (~1450-1600, the default period): "demonstrated" — corned powder and cast
 *   bronze/iron cannon-founding were proven, widely circulated knowledge across Western Europe by
 *   this point; a state still has to invest to reach "adopted" (efficient mass production).
 */
const GUNPOWDER_ERA2_START_STAGE_BY_PERIOD: Readonly<Partial<Record<HistoricalPeriod, TechnologyStage>>> = {
  lateMedieval: "known",
  ageOfExploration: "demonstrated"
};
/**
 * Saltpeter beds were worked across Europe by the 16th century, and the powder is made from them: a step ahead of the
 * rest of the chain, but not older than the powder itself (docs/plan/technology-path-japan.md §2.4 B1).
 */
const SALTPETER_AGE_OF_EXPLORATION_STAGE: TechnologyStage = "adopted";
const GUNPOWDER_ERA2_TECHNOLOGY_IDS: ReadonlySet<string> = new Set([
  "blackPowder",
  "cornedPowder",
  "cannonFoundry",
  "artilleryTactics",
  "massFirearms",
  "gunpowderFortification"
]);

/**
 * Generalizes the GUNPOWDER_ERA2_START_STAGE_BY_PERIOD idea (above) to "ageOfExploration" and
 * the 6 historicalPeriod values added after it (optionsState.ts), each corresponding 1:1 to a
 * Technology Overview dialog Era (docs/plan/technology-development-roadmap.md §3): picking one
 * means "this world already lives in that era". Every node whose `era` is strictly below the
 * picked era is seeded "diffused" (long-settled background technology, same treatment era 0 nodes
 * always get via their own unconditional `startStage`); every node AT the picked era is seeded
 * "demonstrated" — proven and in limited use, same as ageOfExploration's era-2 treatment above,
 * leaving "adopted"/"diffused" as something a state still has to invest toward through play. Eras
 * above the picked one are untouched (fall through to `def.startStage`, i.e. stay "locked").
 * The three earlier medieval values retain their existing behavior; ageOfExploration deliberately
 * begins Era 3 so its starting caravel / galleon fleets are paired with the navigation knowledge
 * needed to use them.
 */
const HISTORICAL_PERIOD_FRONTIER_ERA: Readonly<Partial<Record<HistoricalPeriod, TechnologyEraBand>>> = {
  ageOfExploration: 3,
  maritimeEra: 3,
  preIndustrialEra: 4,
  steamEra: 5,
  industrialChemistryEra: 6,
  petroleumEra: 7,
  rocketryEra: 8
};

/**
 * Start stages for periods before the mature-medieval start profile
 * (docs/plan/classical-antiquity-historical-period.md §5.1–5.3). Era 0 nodes that did not yet
 * exist (three-field rotation, knights) start low and climb through their own thresholds in
 * technologyDefinitions.ts; Roman achievements the Middle Ages lost are expressed as head starts
 * on the existing era 1 nodes that later rebuild them (§5.2), never as new nodes.
 * hospitalMedicine is deliberately absent: at "known" it makes every state fund a trial
 * hospital, which a Roman legionary valetudinarium does not justify.
 */
const EARLY_PERIOD_START_STAGE: Readonly<Partial<Record<HistoricalPeriod, Readonly<Record<string, TechnologyStage>>>>> =
  {
    classicalAntiquity: {
      threeFieldAgriculture: "locked",
      ironToolsAndDraftAnimals: "adopted",
      waterAndWindMills: "demonstrated",
      knightlyWarfare: "locked",
      urbanCoveredDrainage: "demonstrated",
      commercialFinance: "known",
      mathAstronomyGeography: "known",
      recordReplication: "known",
      surgicalAnatomy: "known",
      // Galen's humoral medicine and its bloodletting were practised, not yet universal
      // (technology-tree-and-erroneous-knowledge.md §7.2); later periods start them diffused.
      humoralTheory: "adopted",
      therapeuticBloodletting: "adopted"
    },
    lateAntiquity: {
      threeFieldAgriculture: "known",
      ironToolsAndDraftAnimals: "adopted",
      waterAndWindMills: "adopted",
      knightlyWarfare: "known",
      literacyAndMarkets: "adopted",
      urbanCoveredDrainage: "known",
      mathAstronomyGeography: "known",
      recordReplication: "known",
      surgicalAnatomy: "known",
      // Galen's humoral medicine and its bloodletting were practised, not yet universal
      // (technology-tree-and-erroneous-knowledge.md §7.2); later periods start them diffused.
      humoralTheory: "adopted",
      therapeuticBloodletting: "adopted"
    },
    earlyMedieval: {
      threeFieldAgriculture: "demonstrated",
      ironToolsAndDraftAnimals: "adopted",
      waterAndWindMills: "adopted",
      stoneBuildingAndRoads: "adopted",
      knightlyWarfare: "demonstrated",
      literacyAndMarkets: "demonstrated"
    }
  };

/**
 * Gunpowder came from China and reached its neighbours at different times, so each East Asian
 * tradition gets its own gunpowder-chain start stages on top of the period default; Europe keeps
 * GUNPOWDER_ERA2_START_STAGE_BY_PERIOD (classical-antiquity-historical-period.md §11).
 * - China: alchemical formula 9th c., fire lances mid-10th c.; Wujing Zongyao formula 1044,
 *   fire lances in battle 1132, metal hand cannon c. 1288; firearms standard under the Ming.
 * - Mongols: took Jin/Song gunpowder engineers in the 13th c.
 * - Korea: gunpowder works under Choe Mu-seon from 1377.
 * - Japan: met Mongol bombs in 1274 but made little use of gunpowder before the arquebus of 1543,
 *   which the ageOfExploration period default already covers.
 * A later period keeps what an earlier one gave, so no tradition starts it behind its own past.
 * Only applies when the world switch is on; earlier periods default it off (gunpowderEra.ts).
 */
const GUNPOWDER_START_STAGE_BY_TRADITION: Readonly<
  Record<string, Partial<Record<HistoricalPeriod, Readonly<Record<string, TechnologyStage>>>>>
> = {
  sinitic: {
    earlyMedieval: { blackPowder: "known" },
    highMedieval: { blackPowder: "adopted", cannonFoundry: "known" },
    lateMedieval: {
      blackPowder: "diffused",
      cornedPowder: "demonstrated",
      cannonFoundry: "adopted",
      artilleryTactics: "known",
      massFirearms: "demonstrated"
    }
  },
  mongol: {
    highMedieval: { blackPowder: "demonstrated" },
    lateMedieval: { blackPowder: "adopted", cannonFoundry: "demonstrated" }
  },
  korean: {
    highMedieval: { blackPowder: "known" },
    lateMedieval: { blackPowder: "adopted", cannonFoundry: "demonstrated" }
  },
  japanese: {
    highMedieval: { blackPowder: "known" },
    lateMedieval: { blackPowder: "known" }
  }
};

function stateTraditionId(stateId: number): string | undefined {
  const state = worldContext.pack?.states?.[stateId];
  const culture = state?.culture !== undefined ? worldContext.pack?.cultures?.[state.culture] : undefined;
  return culture?.i ? getCultureTradition(culture).id : undefined;
}

function applyGunpowderTraditionBias(
  def: TechnologyDefinition,
  start: TechnologyStage | undefined,
  stateId: number,
  period: HistoricalPeriod | undefined
): TechnologyStage | undefined {
  if (!period || !GUNPOWDER_ERA2_TECHNOLOGY_IDS.has(def.id)) return start;
  const tradition = stateTraditionId(stateId);
  const stagesByPeriod = tradition ? GUNPOWDER_START_STAGE_BY_TRADITION[tradition] : undefined;
  if (!stagesByPeriod) return start;
  let best = start;
  for (const passed of HISTORICAL_PERIODS.slice(0, historicalPeriodIndex(period) + 1)) {
    const head = stagesByPeriod[passed]?.[def.id];
    if (head && (!best || technologyStageRank(head) > technologyStageRank(best))) best = head;
  }
  return best;
}

export const IRON_TOOLS_TECHNOLOGY_ID = "ironToolsAndDraftAnimals";

/**
 * Traditions whose peoples smelted no iron before contact (docs/plan/iron-distribution.md §5 J-1.8 option E2): the
 * Mesoamericans worked obsidian and some copper, the Andes copper and bronze ("metallurgy without iron", Lechtman
 * 1980), the Pacific islands no metal, the Inuit meteoritic iron and traded blades only; the elves follow the folklore
 * of fairies shunning iron. West Africa, the Swahili coast and the Mongols smelted their own and are not here.
 */
const IRONLESS_TRADITIONS: ReadonlySet<string> = new Set(["nahua", "andean", "polynesian", "arctic", "elven"]);

/**
 * The highest start stage of `ironToolsAndDraftAnimals` for an ironless tradition in the period: none before the
 * Age of Exploration, heard of in it and the maritime era (iron reached these peoples with the ships), and no cap
 * after. Undefined when the period sets no cap.
 */
function ironlessStartCap(period: HistoricalPeriod | undefined): TechnologyStage | undefined {
  const at = historicalPeriodIndex(period ?? "highMedieval");
  if (at < historicalPeriodIndex("ageOfExploration")) return "locked";
  if (at <= historicalPeriodIndex("maritimeEra")) return "known";
  return undefined;
}

function applyIronlessTraditionCap(
  def: TechnologyDefinition,
  start: TechnologyStage | undefined,
  stateId: number,
  period: HistoricalPeriod | undefined
): TechnologyStage | undefined {
  if (def.id !== IRON_TOOLS_TECHNOLOGY_ID || !start) return start;
  const tradition = stateTraditionId(stateId);
  if (!tradition || !IRONLESS_TRADITIONS.has(tradition)) return start;
  const cap = ironlessStartCap(period);
  return cap && technologyStageRank(cap) < technologyStageRank(start) ? cap : start;
}

/**
 * The stage a technology has in the map's period at its start, before any state's own bias. Land of no state has no
 * technology rows; its people are read as living the period's ways (docs/plan/iron-distribution.md §5 J-1.8 option N1).
 */
export function getPeriodStartStage(technologyId: string): TechnologyStage {
  const def = getTechnologyDefinition(technologyId);
  if (!def) return "locked";
  const { currentYear } = simulationContext;
  const timeline = getTechnologyPath(currentYear)?.timelines[technologyId];
  if (timeline) return getTimelineStage(timeline, currentYear);
  return resolveStartStage(def, worldContext.options?.historicalPeriod) ?? "locked";
}

const MARITIME_START_TECHNOLOGIES = new Set([
  "oceanNavigation",
  "oceanGoingHulls",
  "standardCharts",
  "fleetLogistics",
  "overseasTradingPosts"
]);
const MARITIME_SPECIALIST_TECHNOLOGIES = new Set(["oceanNavigation", "oceanGoingHulls", "standardCharts"]);

/**
 * A deterministic starting maritime profile. Naval states take precedence, then compact states;
 * a seed-derived bonus makes otherwise similar countries diverge without consuming generation RNG.
 * 0 = coastal, 1 = regional, 2 = oceanic.
 */
export function getStateMaritimeAptitude(stateId: number): 0 | 1 | 2 {
  const states = worldContext.pack.states ?? [];
  const state = states[stateId];
  if (!state?.i || state.removed) return 0;

  const cultureType = worldContext.pack.cultures?.[state.culture]?.type;
  if (state.type === "Naval" || cultureType === "Naval") return 2;

  const areas = states
    .filter(candidate => candidate?.i && !candidate.removed)
    .map(candidate => candidate.area ?? candidate.cells ?? 0)
    .filter(area => area > 0)
    .sort((a, b) => a - b);
  const ownArea = state.area ?? state.cells ?? 0;
  const medianArea = areas.length ? areas[Math.floor(areas.length / 2)] : 0;
  const compact = ownArea > 0 && medianArea > 0 && ownArea <= medianArea * 0.7;

  const seed = `${worldContext.seed || "world"}:maritime:${stateId}`;
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  }
  const randomBonus = ownArea > 0 && (hash >>> 0) / pow(2, 32) >= 0.72 ? 1 : 0;
  return Math.min(2, (compact ? 1 : 0) + randomBonus) as 0 | 1 | 2;
}

function applyMaritimeStartBias(
  def: TechnologyDefinition,
  start: TechnologyStage | undefined,
  stateId: number
): TechnologyStage | undefined {
  if (start !== "demonstrated" || !MARITIME_START_TECHNOLOGIES.has(def.id)) return start;
  const aptitude = getStateMaritimeAptitude(stateId);
  if (aptitude === 2 || (aptitude === 1 && MARITIME_SPECIALIST_TECHNOLOGIES.has(def.id))) return "adopted";
  return start;
}

function resolveStartStage(
  def: TechnologyDefinition,
  period: HistoricalPeriod | undefined
): TechnologyStage | undefined {
  if (GUNPOWDER_ERA2_TECHNOLOGY_IDS.has(def.id)) {
    const override = period && GUNPOWDER_ERA2_START_STAGE_BY_PERIOD[period];
    if (override) return override;
  }
  if (def.id === "saltpeterProduction" && period === "ageOfExploration") return SALTPETER_AGE_OF_EXPLORATION_STAGE;
  const early = period && EARLY_PERIOD_START_STAGE[period];
  if (early && Object.hasOwn(early, def.id)) return early[def.id];
  const frontierEra = period && HISTORICAL_PERIOD_FRONTIER_ERA[period];
  if (frontierEra !== undefined) {
    if (def.era < frontierEra) return "diffused";
    if (def.era === frontierEra) return "demonstrated";
  }
  return def.startStage;
}

/** The live map's own course of technology, where its region has one (docs/plan/technology-path-japan.md §4.1). */
function getTechnologyPath(year: number): TechnologyPath | undefined {
  const path = TECHNOLOGY_PATHS[getEconomyRegionProfile()];
  return path && year < path.until ? path : undefined;
}

/** What is left of the archers' levy beside the State's guns: all of it but where the map's path has guns replace bows. */
export function getArcherLevyShare(stateId: number): number {
  const replaced = getTechnologyPath(simulationContext.currentYear)?.archersReplacedByGuns ?? 0;
  if (!replaced) return 1;
  return 1 - replaced * getTechnologyAdoptionShare({ id: "massFirearms", minimum: "demonstrated" }, stateId);
}

/** Whether the map's region has its own course of technology, so that the period's own tables may run ahead of it. */
export function followsTechnologyPath(year = simulationContext.currentYear): boolean {
  return getTechnologyPath(year) !== undefined;
}

/** The stage a state starts with in the year: by the map's path, or by its period and the state's own bias. */
function resolveStateStartStage(def: TechnologyDefinition, stateId: number, year: number): TechnologyStage | undefined {
  const period = worldContext.options?.historicalPeriod;
  const path = getTechnologyPath(year);
  const timeline = path?.timelines[def.id];
  if (timeline) return getTimelineStage(timeline, year);
  const start = applyMaritimeStartBias(def, resolveStartStage(def, period), stateId);
  // On a map with a path every state follows it, whatever its culture.
  if (path) return start;
  return applyIronlessTraditionCap(def, applyGunpowderTraditionBias(def, start, stateId, period), stateId, period);
}

/** Seed start-profile technologies for every live political state. */
export function seedTechnologyStartProfile(year = simulationContext.currentYear): void {
  const tech = ensureTechnologyState();
  const gates = currentTechnologyWorldGates();
  const active = getActiveTechnologyDefinitions(gates);
  const states = worldContext.pack?.states ?? [];
  const byKey = new Map(tech.progress.map(p => [progressKey(p.technologyId, p.scope, p.ownerId), p]));
  const added: TechnologyProgress[] = [];

  for (const state of states) {
    if (!state?.i || state.removed) continue;
    for (const def of active) {
      if (def.scope !== "state") continue;
      const key = progressKey(def.id, "state", state.i);
      if (byKey.has(key)) continue;
      const start = resolveStateStartStage(def, state.i, year);
      const row: TechnologyProgress =
        !start || start === "locked"
          ? { technologyId: def.id, scope: "state", ownerId: state.i, stage: "locked", diffusion: 0 }
          : {
              technologyId: def.id,
              scope: "state",
              ownerId: state.i,
              stage: start,
              discoveredYear: year,
              demonstratedYear: technologyStageRank(start) >= 2 ? year : undefined,
              adoptedYear: technologyStageRank(start) >= 3 ? year : undefined,
              diffusion: start === "diffused" ? 1 : 0
            };
      byKey.set(key, row);
      added.push(row);
    }
  }

  // A practice that joins a world where its successor is already in use starts out abandoned
  // (old saves, or the setting turned on later — technology-tree-and-erroneous-knowledge.md §7.2).
  // Checked after every row exists, so the successor's own new row counts too.
  for (const row of added) {
    const def = getTechnologyDefinition(row.technologyId);
    if (!def?.supersededBy?.length) continue;
    const supersededNow = def.supersededBy.some(gate =>
      isTechnologyStageAtLeast(byKey.get(progressKey(gate.id, "state", row.ownerId))?.stage ?? "locked", gate.minimum)
    );
    if (supersededNow) {
      row.supersededYear = year;
      row.abandonment = 1;
    }
  }

  tech.progress = [...byKey.values()];
}

/**
 * Annual evaluation. Self-gates to once per simulation year.
 * Call from a host simulation system after economy knowledge stocks update.
 */
export function settleTechnologyAnnual(year = simulationContext.currentYear): boolean {
  const tech = ensureTechnologyState();
  if (tech.lastEvaluatedYear === year) return false;
  tech.lastEvaluatedYear = year;

  // Ensure every live state has rows for active definitions (new conquests / first run).
  seedTechnologyStartProfile(year);

  const gates = currentTechnologyWorldGates();
  const active = getActiveTechnologyDefinitions(gates);
  const activeIds = new Set(active.map(d => d.id));
  const signalsByState = buildStateSignals();

  // Drop progress for inactive world-gated techs and removed states.
  const liveStateIds = new Set(
    (worldContext.pack?.states ?? []).filter(s => s?.i && !s.removed).map(s => s.i as number)
  );
  tech.progress = tech.progress.filter(p => {
    if (p.scope === "state" && !liveStateIds.has(p.ownerId)) return false;
    if (!activeIds.has(p.technologyId) && !getTechnologyDefinition(p.technologyId)?.startStage) {
      // Keep start-profile rows even if somehow filtered; drop gated techs when world disables them.
      const def = getTechnologyDefinition(p.technologyId);
      if (def?.worldGates?.length) return false;
    }
    if (!activeIds.has(p.technologyId)) {
      const def = getTechnologyDefinition(p.technologyId);
      return Boolean(def && !def.worldGates?.length);
    }
    return true;
  });

  const byKey = new Map(tech.progress.map(p => [progressKey(p.technologyId, p.scope, p.ownerId), p]));
  bringTechnologiesFromAbroad(year, byKey, liveStateIds, signalsByState);
  const liveHintKeys = collectLiveTechnologyHintKeys(year);

  for (const stateId of liveStateIds) {
    const signals = signalsByState.get(stateId) ?? emptySignals();
    const stageOf = (id: string): TechnologyStage => byKey.get(progressKey(id, "state", stateId))?.stage ?? "locked";

    for (const def of active) {
      if (def.scope !== "state") continue;
      const key = progressKey(def.id, "state", stateId);
      let entry = byKey.get(key);
      // A start-profile node already at its profile stage never re-evaluates. Earlier periods seed
      // some of them lower (EARLY_PERIOD_START_STAGE), and those climb like any other node.
      if (
        def.startStage &&
        technologyStageRank(def.startStage) >= technologyStageRank("adopted") &&
        (!entry || technologyStageRank(entry.stage) >= technologyStageRank(def.startStage))
      ) {
        continue;
      }
      if (!entry) {
        entry = {
          technologyId: def.id,
          scope: "state",
          ownerId: stateId,
          stage: "locked",
          diffusion: 0
        };
        byKey.set(key, entry);
      }

      if (!prerequisitesMet(def, stageOf)) {
        // Knowledge can stall but does not forget past demonstrated/adopted stages.
        continue;
      }

      const gremlinStatus = evaluateStateGremlinStatus(stateId, worldContext, signals);

      // Hints waive allowlisted knowledge ratios on the known climb only.
      entry.stage = advanceStage(
        entry,
        def,
        signals,
        year,
        stageOf,
        liveHintKeys.has(`${stateId}:${def.id}`),
        gremlinStatus.reproducibilityFactor
      );
    }
  }

  tech.progress = [...byKey.values()];
  settleSupersededKnowledge(year, active, byKey, liveStateIds, signalsByState);
  writeStateMedicalDoctrines(liveStateIds, signalsByState);
  return true;
}

/** The year's arrivals from abroad, before the States' own progress (technologyArrival.ts). */
function bringTechnologiesFromAbroad(
  year: number,
  byKey: Map<string, TechnologyProgress>,
  liveStateIds: ReadonlySet<number>,
  signalsByState: ReadonlyMap<number, TechnologySignals>
): void {
  const path = getTechnologyPath(year);
  if (!path || !areTechnologyArrivalsEnabled()) return;
  const yearsPerBorder = getTechnologyArrivalYears();
  const borders = getBordersFromPorts(
    worldContext.pack?.states ?? [],
    liveStateIds,
    id => (signalsByState.get(id)?.portCount ?? 0) > 0
  );
  for (const [stateId, hops] of borders)
    for (const technologyId of Object.keys(path.fromAbroad)) {
      const key = progressKey(technologyId, "state", stateId);
      const entry = byKey.get(key);
      const stage = entry && getArrivedStage(path, technologyId, year, hops * yearsPerBorder);
      if (stage) byKey.set(key, raiseToStage(entry, stage, year));
    }
}

/**
 * Superseded practices decline (technology-tree-and-erroneous-knowledge.md §5.3): once any
 * `supersededBy` entry reaches its minimum, abandonment grows every year. Stages never drop.
 */
function settleSupersededKnowledge(
  year: number,
  active: readonly TechnologyDefinition[],
  byKey: ReadonlyMap<string, TechnologyProgress>,
  liveStateIds: ReadonlySet<number>,
  signalsByState: ReadonlyMap<number, TechnologySignals>
): void {
  const superseded = active.filter(def => def.supersededBy?.length);
  if (!superseded.length) return;
  const rate = getErroneousAbandonmentRate();
  const speed = getTechnologyDevelopmentSpeed();
  for (const stateId of liveStateIds) {
    const stageOf = (id: string): TechnologyStage => byKey.get(progressKey(id, "state", stateId))?.stage ?? "locked";
    let inertia: number | null = null;
    for (const def of superseded) {
      const entry = byKey.get(progressKey(def.id, "state", stateId));
      if (!entry) continue;
      if (entry.supersededYear === undefined) {
        if (!def.supersededBy?.some(gate => isTechnologyStageAtLeast(stageOf(gate.id), gate.minimum))) continue;
        entry.supersededYear = year;
      }
      inertia ??= stateAbandonmentInertia(stateId, signalsByState.get(stateId));
      entry.abandonment = nextAbandonment(entry.abandonment, rate, speed, inertia);
    }
  }
}

function stateAbandonmentInertia(stateId: number, signals: TechnologySignals | undefined): number {
  const pack = worldContext.pack;
  const cultureId = pack?.states?.[stateId]?.culture;
  const culture = typeof cultureId === "number" ? pack?.cultures?.[cultureId] : undefined;
  const knowledgeValue = culture ? getCultureKnowledgeValue(culture) : 0.5;
  return abandonmentInertia(knowledgeValue, signals?.medicine ?? 0);
}

/** Which technology each practice share comes from (State.medicalDoctrine). */
const MEDICAL_DOCTRINE_TECHNOLOGIES: Readonly<Record<keyof MedicalDoctrineShares, string>> = {
  bloodletting: "therapeuticBloodletting",
  mercurialTherapy: "mercurialTherapy",
  miasma: "miasmaTheory",
  arsphenamine: "arsenicalChemotherapy"
};

/**
 * Practice shares of the medical doctrines for one State (§6.1). All 0 when the
 * erroneous-knowledge setting is off or the node does not exist yet. Mercurial therapy is scaled
 * by how easily mercury is had (§6.3), read from `signals` (none = no material limit).
 */
export function getStateMedicalDoctrine(stateId: number, signals?: TechnologySignals): MedicalDoctrineShares {
  const shares: MedicalDoctrineShares = {};
  if (!isErroneousKnowledgeEnabled()) return shares;
  const progress = getProgressIndex(getTechnologyState().progress);
  for (const [field, technologyId] of Object.entries(MEDICAL_DOCTRINE_TECHNOLOGIES) as [
    keyof MedicalDoctrineShares,
    string
  ][]) {
    const entry = progress.get(progressKey(technologyId, "state", stateId));
    if (!entry) continue;
    let value = practiceShare(
      getTechnologyAdoptionShare({ id: technologyId, minimum: "adopted" }, stateId),
      entry.abandonment
    );
    if (field === "mercurialTherapy" && value > 0) {
      value *= mercuryAvailability({
        economy: isRecord(simulationContext.extensions?.economy),
        cinnabarAccess: signals?.cinnabarAccess ?? 1,
        mercuryPlantInstallations: signals?.mercuryPlantInstallations ?? 0,
        supplyCoverage: mercurialSupplyCoverage(stateId)
      });
    }
    if (value > 0) shares[field] = value;
  }
  return shares;
}

/**
 * Share of practitioners in a State still treating the great pox with mercury, before any
 * material limit (§6.3 Phase 4). Economy sizes its apothecaries' Cinnabar/Mercury need from it.
 * 0 while erroneous knowledge is off.
 */
export function getStateMercurialPractice(stateId: number): number {
  if (!isErroneousKnowledgeEnabled()) return 0;
  const entry = getProgressIndex(getTechnologyState().progress).get(progressKey("mercurialTherapy", "state", stateId));
  if (!entry) return 0;
  return practiceShare(
    getTechnologyAdoptionShare({ id: "mercurialTherapy", minimum: "adopted" }, stateId),
    entry.abandonment
  );
}

/**
 * Share of a State's apothecary need its markets supplied at Economy's last settlement
 * (economy.mercurialTherapySupply). Undefined without a record or without need.
 */
function mercurialSupplyCoverage(stateId: number): number | undefined {
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return undefined;
  let need = 0;
  let supplied = 0;
  for (const row of asStockArray(economy.mercurialTherapySupply)) {
    if (asNumber(row.stateId) !== stateId) continue;
    need += asNumber(row.patients);
    supplied += asNumber(row.suppliedPatients);
  }
  return need > 0 ? supplied / need : undefined;
}

/**
 * Characters cannot import host modules (blob URL — charactersContext.ts), so the shares go on
 * the State in the pack. Removed when the setting is off, so such worlds save as before.
 */
function writeStateMedicalDoctrines(
  liveStateIds: ReadonlySet<number>,
  signalsByState: ReadonlyMap<number, TechnologySignals>
): void {
  const states = worldContext.pack?.states ?? [];
  const enabled = isErroneousKnowledgeEnabled();
  for (const state of states) {
    if (!state?.i) continue;
    if (!enabled || !liveStateIds.has(state.i)) {
      if (state.medicalDoctrine !== undefined) delete state.medicalDoctrine;
      if (state.contactMobility !== undefined) delete state.contactMobility;
    } else {
      const signals = signalsByState.get(state.i);
      state.medicalDoctrine = getStateMedicalDoctrine(state.i, signals);
      // Characters multiply this by their town's size for the great-pox pressure (§6.3).
      state.contactMobility = stateContactMobility(state.i, signals?.atWar ?? false);
    }
    // Debug pins win over the recalculation (docs/plan/simulation-debug-commands.md §3.3).
    const pins = liveStateIds.has(state.i) ? simulationContext.debug?.pins?.states?.[state.i] : undefined;
    if (pins?.medicalDoctrine) state.medicalDoctrine = { ...pins.medicalDoctrine };
    if (pins?.contactMobility !== undefined) state.contactMobility = pins.contactMobility;
  }
}

/** World gates for the current map; every caller of getActiveTechnologyDefinitions reads these. */
export function currentTechnologyWorldGates(): TechnologyWorldGates {
  return {
    gunpowderWorld: isGunpowderEraEnabled(worldContext.options),
    // Shipbuilding nodes evaluate whenever coastal infrastructure exists; the extension
    // may be disabled, but hull signals will simply stay at zero.
    shipbuildingWorld: true,
    erroneousKnowledgeWorld: isErroneousKnowledgeEnabled()
  };
}

function emptySignals(): TechnologySignals {
  return {
    treasury: 0,
    urbanPopulation: 0,
    portCount: 0,
    coastalBurgCount: 0,
    mineCount: 0,
    smelterWorkers: 0,
    pyrotechnics: 0,
    metallurgy: 0,
    woodworking: 0,
    printing: 0,
    administration: 0,
    masonry: 0,
    textiles: 0,
    gunpowderDemand: 0,
    shipTechPoints: 0,
    completedHulls: 0,
    urbanWaterMaxTier: 0,
    instruments: 0,
    deepMineCount: 0,
    coalMineCount: 0,
    mineDrainagePressure: 0,
    steamTrialYears: 0,
    steamInstallations: 0,
    glassware: 0,
    naturalPhilosophy: 0,
    medicine: 0,
    sulfurAccess: 0,
    saltpeterAccess: 0,
    urbanSanitationPressure: 0,
    epidemicPressure: 0,
    battleWoundPressure: 0,
    soapGlassPressure: 0,
    gunpowderSulfurPressure: 0,
    medicineDemandPressure: 0,
    foodFertilizerPressure: 0,
    lateChemistryDemandPressure: 0,
    labVesselQuality: 0,
    pumiceCoverage: 0,
    pozzolanPractice: 0,
    obsidianPractice: 0,
    labGlassPracticeYears: 0,
    apothecaryTrialYears: 0,
    hospitalTrialYears: 0,
    acidPlantTrialYears: 0,
    hospitalInstallations: 0,
    acidPlantInstallations: 0,
    phosphateRockAccess: 0,
    phosphateFertilizerTrialYears: 0,
    phosphateFertilizerPlantCount: 0,
    steelAccess: 0,
    modernSteelmakingTrialYears: 0,
    modernSteelmakingInstallations: 0,
    experimentRecord: 0,
    urbanWaterMaxMunicipalSanitation: 0,
    fertilizerCoverageGap: 0,
    syntheticAmmoniaTrialYears: 0,
    syntheticAmmoniaInstallations: 0,
    copperWireAccess: 0,
    lightAlloyAccess: 0,
    powerStationTrialYears: 0,
    powerStationInstallations: 0,
    telegraphLineTrialYears: 0,
    telegraphLineInstallations: 0,
    electricityCoverage: 0,
    electrolysisPlantTrialYears: 0,
    electrolysisPlantInstallations: 0,
    cinnabarAccess: 0,
    venerealDiseasePressure: 0,
    mercuryPlantTrialYears: 0,
    mercuryPlantInstallations: 0,
    petroleumAccess: 0,
    refinedFuelAccess: 0,
    oilRefineryTrialYears: 0,
    oilRefineryInstallations: 0,
    naturalGasAccess: 0,
    lngAccess: 0,
    lngPlantTrialYears: 0,
    lngPlantInstallations: 0,
    gasPowerStationTrialYears: 0,
    gasPowerStationInstallations: 0,
    coldStorageDepotTrialYears: 0,
    coldStorageDepotInstallations: 0,
    ironToolsNeighbours: 0,
    atWar: false,
    capitalPort: false
  };
}

export function buildStateSignals(): Map<number, TechnologySignals> {
  const map = new Map<number, TechnologySignals>();
  const pack = worldContext.pack;
  if (!pack?.states) return map;

  for (const state of pack.states) {
    if (!state?.i || state.removed) continue;
    map.set(state.i, emptySignals());
  }

  const populationRate = worldContext.populationRate || 1000;
  for (const burg of pack.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.state) continue;
    const signals = map.get(burg.state);
    if (!signals) continue;
    signals.urbanPopulation += Number(burg.population) || 0;
    if ((burg.port ?? 0) > 0) {
      signals.portCount += 1;
      signals.coastalBurgCount += 1;
      if (burg.capital) signals.capitalPort = true;
    }
  }

  // Treasury thresholds are per-population-point amounts; compare on that scale
  // (docs/plan/money-scale-calibration.md).
  const moneyScale = getWorldMoneyScale(worldContext);
  for (const state of pack.states) {
    if (!state?.i || state.removed) continue;
    const signals = map.get(state.i);
    if (!signals) continue;
    signals.treasury = Math.max(0, Number(state.treasury) || 0) / moneyScale;
    // At war only while a conflict progresses (docs/plan/war-status-review.md §5.1).
    signals.atWar = isStateInActiveConflict(state.i);
    // Urban population stays in population-point units (docs/plan/craft-demand-calibration.md
    // PR 4: "urbanPopulation はポイントのまま" — a scale gate, not restated in people).
  }

  const economy = simulationContext.extensions?.economy;
  if (isRecord(economy)) {
    for (const entry of asStockArray(economy.stateSecretStocks)) {
      if (entry.domain !== "pyrotechnics") continue;
      const stateId = asNumber(entry.stateId);
      const signals = map.get(stateId);
      if (signals) signals.pyrotechnics = Math.max(signals.pyrotechnics, asNumber(entry.stock));
    }

    const guildMax = new Map<string, number>();
    for (const entry of asStockArray(economy.guildKnowledgeStocks)) {
      const burgId = asNumber(entry.burgId);
      const domain = String(entry.domain ?? "");
      const stock = asNumber(entry.stock);
      const burg = pack.burgs?.[burgId];
      if (!burg?.state || !domain) continue;
      const key = `${burg.state}:${domain}`;
      guildMax.set(key, Math.max(guildMax.get(key) ?? 0, stock));
    }
    for (const [key, stock] of guildMax) {
      const [stateIdRaw, domain] = key.split(":");
      const stateId = Number(stateIdRaw);
      const signals = map.get(stateId);
      if (!signals) continue;
      if (domain === "metallurgy") signals.metallurgy = Math.max(signals.metallurgy, stock);
      if (domain === "woodworking") signals.woodworking = Math.max(signals.woodworking, stock);
      if (domain === "printing") signals.printing = Math.max(signals.printing, stock);
      if (domain === "masonry") signals.masonry = Math.max(signals.masonry, stock);
      if (domain === "instruments") signals.instruments = Math.max(signals.instruments, stock);
      if (domain === "glassware") signals.glassware = Math.max(signals.glassware, stock);
      if (domain === "textiles") signals.textiles = Math.max(signals.textiles, stock);
    }

    const academyMax = new Map<string, number>();
    for (const entry of asStockArray(economy.academyKnowledgeStocks)) {
      const domain = String(entry.domain ?? "");
      const burgId = asNumber(entry.burgId);
      const stock = asNumber(entry.stock);
      const burg = pack.burgs?.[burgId];
      if (!burg?.state || !domain) continue;
      const key = `${burg.state}:${domain}`;
      academyMax.set(key, Math.max(academyMax.get(key) ?? 0, stock));
    }
    for (const [key, stock] of academyMax) {
      const [stateIdRaw, domain] = key.split(":");
      const signals = map.get(Number(stateIdRaw));
      if (!signals) continue;
      if (domain === "administration") signals.administration = Math.max(signals.administration, stock);
      if (domain === "medicine") signals.medicine = Math.max(signals.medicine, stock);
      if (domain === "naturalPhilosophy") signals.naturalPhilosophy = Math.max(signals.naturalPhilosophy, stock);
    }

    const depositsById = new Map<number, Record<string, unknown>>();
    for (const deposit of asStockArray(economy.mineralDeposits)) {
      depositsById.set(asNumber(deposit.i), deposit);
    }
    type MineAgg = { active: number; deep: number; coal: number; deficit: number };
    const mineAgg = new Map<number, MineAgg>();
    for (const mine of asStockArray(economy.mineOperations)) {
      const stateId = asNumber(mine.stateId) || burgStateId(asNumber(mine.burgId));
      const signals = map.get(stateId);
      if (!signals || mine.active === false) continue;
      signals.mineCount += 1;

      const agg = mineAgg.get(stateId) ?? { active: 0, deep: 0, coal: 0, deficit: 0 };
      agg.active += 1;
      const deposit = depositsById.get(asNumber(mine.depositId));
      const depth = String(deposit?.depth ?? "");
      if (depth === "deep") agg.deep += 1;
      const commodities = Array.isArray(deposit?.commodities) ? deposit.commodities : [];
      const primary = String(deposit?.primaryCommodity ?? "");
      if (primary === "coal" || commodities.includes("coal")) agg.coal += 1;
      const drainageNeed = depth === "deep" ? 1 : depth === "shallow" ? 0.55 : 0.2;
      agg.deficit += Math.max(0, drainageNeed - asNumber(mine.drainage));
      mineAgg.set(stateId, agg);
    }
    for (const [stateId, agg] of mineAgg) {
      const signals = map.get(stateId);
      if (!signals || agg.active <= 0) continue;
      signals.deepMineCount = agg.deep;
      signals.coalMineCount = agg.coal;
      signals.mineDrainagePressure = Math.max(
        0,
        Math.min(1, 0.45 * (agg.deficit / agg.active) + 0.3 * (agg.deep / agg.active) + 0.25 * Math.min(1, agg.coal))
      );
    }

    const trialYearsByState = new Map<number, number>();
    for (const trial of asStockArray(economy.steamPumpTrials)) {
      const stateId = asNumber(trial.stateId);
      trialYearsByState.set(stateId, Math.max(trialYearsByState.get(stateId) ?? 0, asNumber(trial.documentedRuns)));
    }
    for (const [stateId, years] of trialYearsByState) {
      const signals = map.get(stateId);
      if (signals) signals.steamTrialYears = years;
    }
    for (const installation of asStockArray(economy.steamInstallations)) {
      const mineId = asNumber(installation.mineOperationId);
      const mine = asStockArray(economy.mineOperations).find(entry => asNumber(entry.i) === mineId);
      const stateId = asNumber(mine?.stateId) || burgStateId(asNumber(mine?.burgId));
      const signals = map.get(stateId);
      if (signals) signals.steamInstallations += 1;
    }
    for (const smelter of asStockArray(economy.smelterOperations)) {
      const stateId = asNumber(smelter.stateId) || burgStateId(asNumber(smelter.burgId));
      const signals = map.get(stateId);
      if (signals && smelter.active !== false) {
        // docs/plan/craft-demand-calibration.md PR 4: this is the one raw-headcount signal (not a
        // 0-1 stock) technologyDefinitions.ts's smelterWorkers gates read, so it is restated in
        // real people here — smelter.workers itself stays a population-point figure everywhere
        // else (SmelterOperation, basicEmployment.ts's reconcile, GuildKnowledgeModule's closed
        // inventory all keep the pre-PR-4 unit).
        signals.smelterWorkers += Math.max(0, asNumber(smelter.workers)) * populationRate;
      }
    }
    for (const ledger of asStockArray(economy.militaryResourceLedgers)) {
      const stateId = asNumber(ledger.stateId);
      const signals = map.get(stateId);
      if (!signals) continue;
      const demand = isRecord(ledger.annualDemand) ? ledger.annualDemand : {};
      const unmet = isRecord(ledger.unmetDemand) ? ledger.unmetDemand : {};
      signals.gunpowderDemand = asNumber(demand.gunpowder);
      const sulfurDemand = asNumber(demand.sulfur);
      signals.gunpowderSulfurPressure = sulfurDemand > 0 ? clamp01(asNumber(unmet.sulfur) / sulfurDemand) : 0;
    }
    const waterByBurg = new Map<number, Record<string, unknown>>();
    for (const water of asStockArray(economy.urbanWaterSystems)) {
      const burgId = asNumber(water.burgId);
      waterByBurg.set(burgId, water);
      const burg = pack.burgs?.[burgId];
      if (!burg?.state) continue;
      const signals = map.get(burg.state);
      if (!signals) continue;
      signals.urbanWaterMaxTier = Math.max(signals.urbanWaterMaxTier, asNumber(water.tier));
      signals.urbanWaterMaxMunicipalSanitation = Math.max(
        signals.urbanWaterMaxMunicipalSanitation,
        asNumber(water.municipalSanitation)
      );
      signals.epidemicPressure = Math.max(signals.epidemicPressure, asNumber(water.healthPressure));
    }

    applyChemistryMedicineSignals(map, pack, economy);
  }

  const shipbuilding = simulationContext.extensions?.shipbuilding;
  if (isRecord(shipbuilding) && isRecord(shipbuilding.runtimeState)) {
    const runtime = shipbuilding.runtimeState;
    if (isRecord(runtime.stateTechPoints)) {
      for (const [rawId, points] of Object.entries(runtime.stateTechPoints)) {
        const stateId = Number(rawId);
        const signals = map.get(stateId);
        if (signals) signals.shipTechPoints = asNumber(points);
      }
    }
    if (isRecord(runtime.completedHulls)) {
      for (const [key, count] of Object.entries(runtime.completedHulls)) {
        // keys: owner:ownerId:shipClassId — owner is "state" | "market"
        const parts = key.split(":");
        if (parts[0] !== "state") continue;
        const stateId = Number(parts[1]);
        const signals = map.get(stateId);
        if (signals) signals.completedHulls += asNumber(count);
      }
    }
  }

  applyVenerealDiseasePressure(map);
  countIronToolsNeighbours(map);
  return map;
}

/**
 * Great-pox pressure per State: its most exposed town (technology-tree-and-erroneous-knowledge.md
 * §6.3). Mixing comes from the State's current technology era and war; reads last year's stages.
 */
/** The bordering states of each state that use iron tools (TechnologySignals.ironToolsNeighbours). */
function countIronToolsNeighbours(map: Map<number, TechnologySignals>): void {
  const states = worldContext.pack?.states ?? [];
  for (const [stateId, signals] of map) {
    const state = states[stateId];
    for (const neighbour of state?.neighbors ?? []) {
      const other = states[neighbour];
      if (!other?.i || other.removed) continue;
      if (isTechnologyAtLeast(IRON_TOOLS_TECHNOLOGY_ID, other.i, "adopted")) signals.ironToolsNeighbours += 1;
    }
  }
}

function applyVenerealDiseasePressure(map: Map<number, TechnologySignals>): void {
  if (!isErroneousKnowledgeEnabled()) return;
  const pack = worldContext.pack;
  const mobility = new Map<number, number>();
  for (const [stateId, signals] of map) mobility.set(stateId, stateContactMobility(stateId, signals.atWar));
  for (const burg of pack?.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.state) continue;
    const signals = map.get(burg.state);
    if (!signals) continue;
    const pressure = venerealDiseasePressure({
      people: (Number(burg.population) || 0) * worldContext.populationRate,
      port: (burg.port ?? 0) > 0,
      contactMobility: mobility.get(burg.state) ?? 0
    });
    signals.venerealDiseasePressure = Math.max(signals.venerealDiseasePressure, pressure);
  }
}

/** Latest era in which the State has adopted any technology. */
function latestAdoptedEra(stateId: number): number {
  let era = 0;
  for (const entry of getTechnologyState().progress) {
    if (entry.ownerId !== stateId || entry.scope !== "state") continue;
    if (!isTechnologyStageAtLeast(entry.stage, "adopted")) continue;
    era = Math.max(era, getTechnologyDefinition(entry.technologyId)?.era ?? 0);
  }
  return era;
}

function stateContactMobility(stateId: number, atWar: boolean): number {
  return contactMobility(latestAdoptedEra(stateId), atWar);
}

function burgStateId(burgId: number): number {
  const burg = worldContext.pack?.burgs?.[burgId];
  return burg?.state ?? 0;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function goodIdByName(economy: Record<string, unknown>, name: string): number | null {
  for (const good of asStockArray(economy.goods)) {
    if (String(good.name ?? "") === name) {
      const id = asNumber(good.i, -1);
      return id >= 0 ? id : null;
    }
  }
  return null;
}

type ChemMedPack = { burgs?: Array<{ i?: number; removed?: boolean; state?: number; market?: number } | 0 | null> };

/**
 * Market -> owning state(s), built once per buildStateSignals() call instead of re-derived per
 * (state, good) pair. A market can serve more than one state via a split-border catchment (a live
 * burg outside the center burg's state still pointing burg.market at it) — same ownership rule as
 * before, just computed in a single O(markets + burgs) pass rather than O(states * markets * burgs).
 */
function buildMarketOwnerStates(economy: Record<string, unknown>, pack: ChemMedPack): Map<number, Set<number>> {
  const owners = new Map<number, Set<number>>();
  const addOwner = (marketId: number, stateId: number | undefined) => {
    if (!stateId) return;
    const existing = owners.get(marketId);
    if (existing) existing.add(stateId);
    else owners.set(marketId, new Set([stateId]));
  };

  for (const market of asStockArray(economy.markets)) {
    const center = pack.burgs?.[asNumber(market.centerBurgId)];
    if (center && typeof center === "object" && !center.removed) addOwner(asNumber(market.i), center.state);
  }
  for (const burg of pack.burgs ?? []) {
    if (!burg || typeof burg !== "object" || !burg.i || burg.removed || !burg.market) continue;
    addOwner(burg.market, burg.state);
  }
  return owners;
}

/** Per-state stock totals for one good, computed in a single pass over markets. */
function stateMarketStockByGood(
  economy: Record<string, unknown>,
  owners: Map<number, Set<number>>,
  goodId: number | null
): Map<number, number> {
  const byState = new Map<number, number>();
  if (goodId === null) return byState;
  for (const market of asStockArray(economy.markets)) {
    const ownerStates = owners.get(asNumber(market.i));
    if (!ownerStates || ownerStates.size === 0) continue;
    const goods = isRecord(market.goods) ? market.goods : {};
    const row = goods[String(goodId)] ?? goods[goodId as unknown as string];
    const stock = asNumber(isRecord(row) ? row.stock : row);
    if (stock === 0) continue;
    for (const stateId of ownerStates) {
      byState.set(stateId, (byState.get(stateId) ?? 0) + stock);
    }
  }
  return byState;
}

function applyChemistryMedicineSignals(
  map: Map<number, TechnologySignals>,
  pack: {
    burgs?: Array<
      | {
          i?: number;
          removed?: boolean;
          state?: number;
          market?: number;
          population?: number;
          sanitation?: number;
        }
      | 0
      | null
    >;
  },
  economy: Record<string, unknown>
): void {
  const soapId = goodIdByName(economy, "Soap");
  const castileSoapId = goodIdByName(economy, "Castile Soap");
  const glassId = goodIdByName(economy, "Glass");
  const pumiceId = goodIdByName(economy, "Pumice");
  const sulfurId = goodIdByName(economy, "Sulfur");
  const saltpeterId = goodIdByName(economy, "Saltpeter");
  const phosphateRockId = goodIdByName(economy, "Phosphate Rock");
  const steelId = goodIdByName(economy, "Steel");
  const copperWireId = goodIdByName(economy, "Copper Wire");
  const lightAlloyPartsId = goodIdByName(economy, "Light Alloy Parts");
  const cinnabarId = goodIdByName(economy, "Cinnabar");
  const crudeOilId = goodIdByName(economy, "Crude Oil");
  const keroseneId = goodIdByName(economy, "Kerosene");
  const naturalGasId = goodIdByName(economy, "Natural Gas");
  const lngId = goodIdByName(economy, "LNG");

  const waterByBurg = new Map<number, Record<string, unknown>>();
  for (const water of asStockArray(economy.urbanWaterSystems)) {
    waterByBurg.set(asNumber(water.burgId), water);
  }

  const sanitationWeighted = new Map<number, { sum: number; pop: number }>();
  for (const burg of pack.burgs ?? []) {
    if (!burg || typeof burg !== "object" || !burg.i || burg.removed || !burg.state) continue;
    const signals = map.get(burg.state);
    if (!signals) continue;
    const pop = Math.max(0, Number(burg.population) || 0);
    const water = waterByBurg.get(burg.i);
    const term = water
      ? Math.max(1 - asNumber(burg.sanitation, 50) / 100, asNumber(water.healthPressure))
      : 1 - asNumber(burg.sanitation, 50) / 100;
    const entry = sanitationWeighted.get(burg.state) ?? { sum: 0, pop: 0 };
    entry.sum += term * pop;
    entry.pop += pop;
    sanitationWeighted.set(burg.state, entry);
  }
  for (const [stateId, entry] of sanitationWeighted) {
    const signals = map.get(stateId);
    if (signals && entry.pop > 0) signals.urbanSanitationPressure = clamp01(entry.sum / entry.pop);
  }

  const combatByState = new Map<number, number>();
  const loss = simulationContext.populationLoss;
  if (loss && typeof loss === "object" && Array.isArray(loss.history)) {
    for (const bucket of loss.history) {
      if (!isRecord(bucket) || !isRecord(bucket.byState)) continue;
      for (const [rawId, totals] of Object.entries(bucket.byState)) {
        const stateId = Number(rawId);
        combatByState.set(
          stateId,
          (combatByState.get(stateId) ?? 0) + asNumber(isRecord(totals) ? totals.combat : totals)
        );
      }
    }
  }

  // One pass over markets per good (not per state) — see buildMarketOwnerStates()/stateMarketStockByGood().
  const marketOwners = buildMarketOwnerStates(economy, pack);
  const soapStockByState = stateMarketStockByGood(economy, marketOwners, soapId);
  const castileSoapStockByState = stateMarketStockByGood(economy, marketOwners, castileSoapId);
  const glassStockByState = stateMarketStockByGood(economy, marketOwners, glassId);
  const sulfurStockByState = stateMarketStockByGood(economy, marketOwners, sulfurId);
  const saltpeterStockByState = stateMarketStockByGood(economy, marketOwners, saltpeterId);
  const pumiceStockByState = stateMarketStockByGood(economy, marketOwners, pumiceId);
  const phosphateRockStockByState = stateMarketStockByGood(economy, marketOwners, phosphateRockId);
  const steelStockByState = stateMarketStockByGood(economy, marketOwners, steelId);
  const copperWireStockByState = stateMarketStockByGood(economy, marketOwners, copperWireId);
  const lightAlloyPartsStockByState = stateMarketStockByGood(economy, marketOwners, lightAlloyPartsId);
  const cinnabarStockByState = stateMarketStockByGood(economy, marketOwners, cinnabarId);
  const crudeOilStockByState = stateMarketStockByGood(economy, marketOwners, crudeOilId);
  const keroseneStockByState = stateMarketStockByGood(economy, marketOwners, keroseneId);
  const naturalGasStockByState = stateMarketStockByGood(economy, marketOwners, naturalGasId);
  const lngStockByState = stateMarketStockByGood(economy, marketOwners, lngId);

  for (const [stateId, signals] of map) {
    const urbanPop = Math.max(signals.urbanPopulation, 1);
    signals.battleWoundPressure = clamp01((combatByState.get(stateId) ?? 0) / Math.max(urbanPop * 0.02, 1));

    // The hard soap of oil and soda washes as the soft soap does (docs/plan/castile-soap.md).
    const soapStock = (soapStockByState.get(stateId) ?? 0) + (castileSoapStockByState.get(stateId) ?? 0);
    const glassStock = glassStockByState.get(stateId) ?? 0;
    const soapShort = clamp01(1 - soapStock / Math.max(urbanPop * 0.02, 1));
    const glassShort = clamp01(1 - glassStock / Math.max(urbanPop * 0.02, 1));
    signals.soapGlassPressure = clamp01(0.5 * soapShort + 0.5 * glassShort);

    const sulfurStock = sulfurStockByState.get(stateId) ?? 0;
    const marketCoverage = clamp01(sulfurStock / 2);
    const militaryCoverage = signals.gunpowderDemand > 0 ? 1 - signals.gunpowderSulfurPressure : 0;
    signals.sulfurAccess = Math.max(militaryCoverage, marketCoverage);
    signals.saltpeterAccess = clamp01((saltpeterStockByState.get(stateId) ?? 0) / 2);

    // docs/plan/phosphate-fertilizer-vertical-slice.md §3.6 — same market-stock-coverage shape
    // as sulfurAccess, no military-demand analog (Phosphate Rock has no war use).
    signals.phosphateRockAccess = clamp01((phosphateRockStockByState.get(stateId) ?? 0) / 2);

    // docs/plan/modern-steelmaking-and-high-pressure-apparatus.md §3.3 — same market-stock-
    // coverage shape as sulfurAccess/phosphateRockAccess, no military-demand analog.
    signals.steelAccess = clamp01((steelStockByState.get(stateId) ?? 0) / 2);

    // docs/plan/electric-power-and-telegraph.md §3.3 — same market-stock-coverage shape as
    // sulfurAccess/steelAccess/phosphateRockAccess.
    signals.copperWireAccess = clamp01((copperWireStockByState.get(stateId) ?? 0) / 2);
    signals.lightAlloyAccess = clamp01((lightAlloyPartsStockByState.get(stateId) ?? 0) / 2);

    // docs/plan/cinnabar-mercury-vertical-slice.md §3.4 — same market-stock-coverage shape as
    // sulfurAccess/steelAccess/phosphateRockAccess/copperWireAccess.
    signals.cinnabarAccess = clamp01((cinnabarStockByState.get(stateId) ?? 0) / 2);

    // docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.4 — same market-stock-
    // coverage shape as cinnabarAccess. Crude Oil carries no requiredTechnology of its own (§1
    // non-goal 6), so this signal cannot be circular with the node that gates on it.
    signals.petroleumAccess = clamp01((crudeOilStockByState.get(stateId) ?? 0) / 2);
    // Same shape, reading Kerosene instead — the demand-pull for internalCombustionEngine.
    signals.refinedFuelAccess = clamp01((keroseneStockByState.get(stateId) ?? 0) / 2);

    // docs/plan/natural-gas-lng-power-generation.md §3.4 — same market-stock-coverage shape as
    // petroleumAccess/refinedFuelAccess.
    signals.naturalGasAccess = clamp01((naturalGasStockByState.get(stateId) ?? 0) / 2);
    signals.lngAccess = clamp01((lngStockByState.get(stateId) ?? 0) / 2);

    signals.pumiceCoverage = clamp01((pumiceStockByState.get(stateId) ?? 0) / 1);
    signals.labVesselQuality = clamp01(signals.glassware * (0.7 + 0.3 * signals.pumiceCoverage));
    signals.medicineDemandPressure = clamp01(
      0.4 * signals.urbanSanitationPressure +
        0.3 * signals.epidemicPressure +
        0.2 * signals.battleWoundPressure +
        0.1 * signals.soapGlassPressure
    );
  }

  for (const record of asStockArray(economy.chemMedPracticeRecords)) {
    const signals = map.get(asNumber(record.stateId));
    if (!signals) continue;
    signals.labGlassPracticeYears = asNumber(record.labGlassPracticeYears);
    signals.pozzolanPractice = clamp01(asNumber(record.pozzolanPractice));
    signals.obsidianPractice = clamp01(asNumber(record.obsidianPractice));
  }

  const compoundingYears = new Map<number, number>();
  const acidYears = new Map<number, number>();
  // docs/plan/phosphate-fertilizer-vertical-slice.md §3.6.
  const phosphateFertilizerYears = new Map<number, number>();
  // docs/plan/synthetic-ammonia-vertical-slice.md §3.5 — same ChemistryTrial indirection as
  // phosphateFertilizerYears above.
  const syntheticAmmoniaYears = new Map<number, number>();
  // docs/plan/cinnabar-mercury-vertical-slice.md §3.4 — same ChemistryTrial indirection as
  // acidYears above.
  const mercuryPlantYears = new Map<number, number>();
  // docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.4 — same ChemistryTrial
  // indirection as mercuryPlantYears above.
  const oilRefineryYears = new Map<number, number>();
  // docs/plan/natural-gas-lng-power-generation.md §3.4 — same ChemistryTrial indirection as
  // oilRefineryYears above.
  const lngPlantYears = new Map<number, number>();
  for (const trial of asStockArray(economy.chemistryTrials)) {
    if (String(trial.status ?? "") !== "running") continue;
    const stateId = asNumber(trial.stateId);
    const runs = asNumber(trial.documentedRuns);
    const kind = String(trial.kind ?? "");
    if (kind === "compounding") compoundingYears.set(stateId, Math.max(compoundingYears.get(stateId) ?? 0, runs));
    if (kind === "acidPlant") acidYears.set(stateId, Math.max(acidYears.get(stateId) ?? 0, runs));
    if (kind === "phosphateFertilizerPlant") {
      phosphateFertilizerYears.set(stateId, Math.max(phosphateFertilizerYears.get(stateId) ?? 0, runs));
    }
    if (kind === "syntheticAmmoniaPlant") {
      syntheticAmmoniaYears.set(stateId, Math.max(syntheticAmmoniaYears.get(stateId) ?? 0, runs));
    }
    if (kind === "mercuryPlant") {
      mercuryPlantYears.set(stateId, Math.max(mercuryPlantYears.get(stateId) ?? 0, runs));
    }
    if (kind === "oilRefineryPlant") {
      oilRefineryYears.set(stateId, Math.max(oilRefineryYears.get(stateId) ?? 0, runs));
    }
    if (kind === "lngPlant") {
      lngPlantYears.set(stateId, Math.max(lngPlantYears.get(stateId) ?? 0, runs));
    }
  }
  for (const [stateId, years] of compoundingYears) {
    const signals = map.get(stateId);
    if (signals) signals.apothecaryTrialYears = years;
  }
  for (const [stateId, years] of acidYears) {
    const signals = map.get(stateId);
    if (signals) signals.acidPlantTrialYears = years;
  }
  for (const [stateId, years] of phosphateFertilizerYears) {
    const signals = map.get(stateId);
    if (signals) signals.phosphateFertilizerTrialYears = years;
  }
  for (const [stateId, years] of syntheticAmmoniaYears) {
    const signals = map.get(stateId);
    if (signals) signals.syntheticAmmoniaTrialYears = years;
  }
  for (const [stateId, years] of mercuryPlantYears) {
    const signals = map.get(stateId);
    if (signals) signals.mercuryPlantTrialYears = years;
  }
  for (const [stateId, years] of oilRefineryYears) {
    const signals = map.get(stateId);
    if (signals) signals.oilRefineryTrialYears = years;
  }
  for (const [stateId, years] of lngPlantYears) {
    const signals = map.get(stateId);
    if (signals) signals.lngPlantTrialYears = years;
  }

  const hospitalYears = new Map<number, number>();
  for (const hospital of asStockArray(economy.hospitalInstallations)) {
    if (hospital.active === false) continue;
    const stateId = asNumber(hospital.stateId) || burgStateId(asNumber(hospital.burgId));
    const signals = map.get(stateId);
    if (!signals) continue;
    signals.hospitalInstallations += 1;
    hospitalYears.set(stateId, Math.max(hospitalYears.get(stateId) ?? 0, asNumber(hospital.documentedRuns)));
  }
  for (const [stateId, years] of hospitalYears) {
    const signals = map.get(stateId);
    if (signals) signals.hospitalTrialYears = years;
  }

  // docs/plan/modern-steelmaking-and-high-pressure-apparatus.md §3.3 — same shape as the
  // hospitalInstallations/hospitalTrialYears block above: SteelConverterPlant holds
  // documentedRuns on itself, no ChemistryTrial indirection.
  const steelYears = new Map<number, number>();
  for (const plant of asStockArray(economy.steelConverterPlants)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (!signals) continue;
    signals.modernSteelmakingInstallations += 1;
    steelYears.set(stateId, Math.max(steelYears.get(stateId) ?? 0, asNumber(plant.documentedRuns)));
  }
  for (const [stateId, years] of steelYears) {
    const signals = map.get(stateId);
    if (signals) signals.modernSteelmakingTrialYears = years;
  }

  // docs/plan/electric-power-and-telegraph.md §3.3 — same shape as the modernSteelmaking block
  // above: PowerStation holds documentedRuns on itself, no ChemistryTrial indirection.
  const powerStationYears = new Map<number, number>();
  for (const plant of asStockArray(economy.powerStations)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (!signals) continue;
    signals.powerStationInstallations += 1;
    powerStationYears.set(stateId, Math.max(powerStationYears.get(stateId) ?? 0, asNumber(plant.documentedRuns)));
  }
  for (const [stateId, years] of powerStationYears) {
    const signals = map.get(stateId);
    if (signals) signals.powerStationTrialYears = years;
  }

  // docs/plan/electric-power-and-telegraph.md §3.3 — same shape as the powerStations block above.
  const telegraphLineYears = new Map<number, number>();
  for (const line of asStockArray(economy.telegraphLines)) {
    if (line.active === false) continue;
    const stateId = asNumber(line.stateId) || burgStateId(asNumber(line.burgId));
    const signals = map.get(stateId);
    if (!signals) continue;
    signals.telegraphLineInstallations += 1;
    telegraphLineYears.set(stateId, Math.max(telegraphLineYears.get(stateId) ?? 0, asNumber(line.documentedRuns)));
  }
  for (const [stateId, years] of telegraphLineYears) {
    const signals = map.get(stateId);
    if (signals) signals.telegraphLineTrialYears = years;
  }

  // docs/plan/electrolytic-industry-vertical-slice.md §3.5 — same shape as the powerStations/
  // telegraphLines blocks above: ElectrolysisPlant holds documentedRuns on itself, no
  // ChemistryTrial indirection.
  const electrolysisPlantYears = new Map<number, number>();
  for (const plant of asStockArray(economy.electrolysisPlants)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (!signals) continue;
    signals.electrolysisPlantInstallations += 1;
    electrolysisPlantYears.set(
      stateId,
      Math.max(electrolysisPlantYears.get(stateId) ?? 0, asNumber(plant.documentedRuns))
    );
  }
  for (const [stateId, years] of electrolysisPlantYears) {
    const signals = map.get(stateId);
    if (signals) signals.electrolysisPlantTrialYears = years;
  }

  for (const plant of asStockArray(economy.acidPlants)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (signals) signals.acidPlantInstallations += 1;
  }

  // docs/plan/cinnabar-mercury-vertical-slice.md §3.4 — same shape as the acidPlants block above.
  for (const plant of asStockArray(economy.mercuryPlants)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (signals) signals.mercuryPlantInstallations += 1;
  }

  // docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.4 — same shape as the
  // mercuryPlants block above.
  for (const plant of asStockArray(economy.oilRefineryPlants)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (signals) signals.oilRefineryInstallations += 1;
  }

  // docs/plan/natural-gas-lng-power-generation.md §3.4 — same shape as the oilRefineryPlants
  // block above.
  for (const plant of asStockArray(economy.lngPlants)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (signals) signals.lngPlantInstallations += 1;
  }

  // docs/plan/natural-gas-lng-power-generation.md §3.4 — same shape as the powerStations/
  // telegraphLines blocks above: GasPowerStation holds documentedRuns on itself, no ChemistryTrial
  // indirection.
  const gasPowerStationYears = new Map<number, number>();
  for (const plant of asStockArray(economy.gasPowerStations)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (!signals) continue;
    signals.gasPowerStationInstallations += 1;
    gasPowerStationYears.set(stateId, Math.max(gasPowerStationYears.get(stateId) ?? 0, asNumber(plant.documentedRuns)));
  }
  for (const [stateId, years] of gasPowerStationYears) {
    const signals = map.get(stateId);
    if (signals) signals.gasPowerStationTrialYears = years;
  }

  // docs/plan/mechanical-refrigeration-and-cold-chain.md §3.2 — same shape as the gasPowerStations
  // block above: ColdStorageDepot holds documentedRuns on itself, no ChemistryTrial indirection.
  const coldStorageDepotYears = new Map<number, number>();
  for (const depot of asStockArray(economy.coldStorageDepots)) {
    if (depot.active === false) continue;
    const stateId = asNumber(depot.stateId) || burgStateId(asNumber(depot.burgId));
    const signals = map.get(stateId);
    if (!signals) continue;
    signals.coldStorageDepotInstallations += 1;
    coldStorageDepotYears.set(
      stateId,
      Math.max(coldStorageDepotYears.get(stateId) ?? 0, asNumber(depot.documentedRuns))
    );
  }
  for (const [stateId, years] of coldStorageDepotYears) {
    const signals = map.get(stateId);
    if (signals) signals.coldStorageDepotTrialYears = years;
  }

  // docs/plan/phosphate-fertilizer-vertical-slice.md §3.6.
  for (const plant of asStockArray(economy.phosphateFertilizerPlants)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (signals) signals.phosphateFertilizerPlantCount += 1;
  }

  // docs/plan/synthetic-ammonia-vertical-slice.md §3.5.
  for (const plant of asStockArray(economy.syntheticAmmoniaPlants)) {
    if (plant.active === false) continue;
    const stateId = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    const signals = map.get(stateId);
    if (signals) signals.syntheticAmmoniaInstallations += 1;
  }

  for (const workshop of asStockArray(economy.experimentalWorkshops)) {
    if (workshop.active === false) continue;
    const stateId = asNumber(workshop.sponsorStateId) || burgStateId(asNumber(workshop.burgId));
    const signals = map.get(stateId);
    if (signals) signals.experimentRecord = Math.max(signals.experimentRecord, asNumber(workshop.experimentRecord));
  }

  let fertilizerCount = 0;
  // docs/plan/synthetic-ammonia-vertical-slice.md §3.5: gapSum accumulates the "fertilizer
  // coverage gap" (1 - Market.fertilizerStock) in the same single pass as foodFertilizerPressure,
  // without a second loop or new cultivatedArea plumbing.
  const fertilizerByState = new Map<number, { sum: number; n: number; gapSum: number }>();
  for (const market of asStockArray(economy.markets)) {
    const ledger = isRecord(market.foodLedger) ? market.foodLedger : null;
    if (!ledger) continue;
    const stateId = (() => {
      const center = pack.burgs?.[asNumber(market.centerBurgId)];
      return center && typeof center === "object" ? (center.state ?? 0) : 0;
    })();
    if (!stateId) continue;
    const need = Math.max(0, asNumber(ledger.urbanNeed));
    const gap = Math.max(0, asNumber(ledger.importNeed) - asNumber(ledger.satisfiedImport));
    const ratio = need > 0 ? gap / need : 0;
    const entry = fertilizerByState.get(stateId) ?? { sum: 0, n: 0, gapSum: 0 };
    entry.sum += ratio;
    entry.gapSum += 1 - clamp01(asNumber(market.fertilizerStock));
    entry.n += 1;
    fertilizerByState.set(stateId, entry);
    fertilizerCount += 1;
  }
  if (fertilizerCount > 0) {
    for (const [stateId, entry] of fertilizerByState) {
      const signals = map.get(stateId);
      if (!signals || entry.n <= 0) continue;
      signals.foodFertilizerPressure = clamp01(entry.sum / entry.n);
      signals.fertilizerCoverageGap = clamp01(entry.gapSum / entry.n);
      signals.lateChemistryDemandPressure = clamp01(
        0.4 * signals.gunpowderSulfurPressure + 0.3 * signals.soapGlassPressure + 0.3 * signals.foodFertilizerPressure
      );
    }
  }

  // docs/plan/electric-power-and-telegraph.md §3.3: state average of Market.electricityStock,
  // limited to markets with population. Market has no population field of its own (unlike
  // cultivatedArea, which is keyed by cell via marketCellColumn) — populationByMarket is built
  // locally from pack.burgs the same way Markets.calculatePopulationByMarket() does internally.
  const populationByMarket = new Map<number, number>();
  for (const burg of pack.burgs ?? []) {
    if (!burg || typeof burg !== "object" || !burg.i || burg.removed || !burg.market) continue;
    const pop = Math.max(0, Number(burg.population) || 0);
    if (pop <= 0) continue;
    populationByMarket.set(burg.market, (populationByMarket.get(burg.market) ?? 0) + pop);
  }
  const electricityByState = new Map<number, { sum: number; n: number }>();
  for (const market of asStockArray(economy.markets)) {
    if (!((populationByMarket.get(asNumber(market.i)) ?? 0) > 0)) continue;
    const center = pack.burgs?.[asNumber(market.centerBurgId)];
    const stateId = center && typeof center === "object" ? (center.state ?? 0) : 0;
    if (!stateId) continue;
    const entry = electricityByState.get(stateId) ?? { sum: 0, n: 0 };
    entry.sum += clamp01(asNumber(market.electricityStock));
    entry.n += 1;
    electricityByState.set(stateId, entry);
  }
  for (const [stateId, entry] of electricityByState) {
    const signals = map.get(stateId);
    if (signals && entry.n > 0) signals.electricityCoverage = clamp01(entry.sum / entry.n);
  }
}

/** Whether a state knows how to blow laboratory vessels. */
export function isLaboratoryGlasswareKnown(stateId: number): boolean {
  return isTechnologyAtLeast("laboratoryGlassware", stateId, "known");
}

/** Whether a state has institutionalized apothecary compounding. */
export function isApothecaryCompoundingAdopted(stateId: number): boolean {
  return isTechnologyAtLeast("apothecaryCompounding", stateId, "adopted");
}

/**
 * 0..1 local hospital utilization for a state — not a global medicine multiplier.
 * Reads Economy hospital rows when present; otherwise 0.
 */
export function getHospitalCareEffect(stateId: number): number {
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return 0;
  let sum = 0;
  let n = 0;
  for (const hospital of asStockArray(economy.hospitalInstallations)) {
    if (hospital.active === false) continue;
    const owner = asNumber(hospital.stateId) || burgStateId(asNumber(hospital.burgId));
    if (owner !== stateId) continue;
    sum += clamp01(
      asNumber(hospital.utilization) * asNumber(hospital.condition, 1) * asNumber(hospital.ratedCare, 0.4)
    );
    n += 1;
  }
  return n > 0 ? clamp01(sum / n) : 0;
}

/** 0..1 fueled acid-plant utilization in a state — not a global chemistry multiplier. */
export function getIndustrialSulfuricAcidEffect(stateId: number): number {
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return 0;
  let sum = 0;
  let n = 0;
  for (const plant of asStockArray(economy.acidPlants)) {
    if (plant.active === false) continue;
    const owner = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    if (owner !== stateId) continue;
    sum += clamp01(asNumber(plant.utilization));
    n += 1;
  }
  return n > 0 ? clamp01(sum / n) : 0;
}

function prerequisitesMet(def: TechnologyDefinition, stageOf: (id: string) => TechnologyStage): boolean {
  return def.prerequisites.every(id => isTechnologyStageAtLeast(stageOf(id), "adopted"));
}

const COUNT_SIGNAL_KEYS: ReadonlySet<keyof TechnologySignals> = new Set([
  "mineCount",
  "deepMineCount",
  "coalMineCount",
  "portCount",
  "coastalBurgCount",
  "smelterWorkers",
  "completedHulls",
  "steamTrialYears",
  "steamInstallations",
  "hospitalInstallations",
  "acidPlantInstallations",
  "labGlassPracticeYears",
  "apothecaryTrialYears",
  "hospitalTrialYears",
  "acidPlantTrialYears",
  "phosphateFertilizerTrialYears",
  "phosphateFertilizerPlantCount",
  "modernSteelmakingTrialYears",
  "modernSteelmakingInstallations",
  "urbanWaterMaxTier",
  "syntheticAmmoniaTrialYears",
  "syntheticAmmoniaInstallations",
  "powerStationTrialYears",
  "powerStationInstallations",
  "telegraphLineTrialYears",
  "telegraphLineInstallations",
  "electrolysisPlantTrialYears",
  "electrolysisPlantInstallations",
  "mercuryPlantTrialYears",
  "mercuryPlantInstallations",
  "oilRefineryTrialYears",
  "oilRefineryInstallations",
  "lngPlantTrialYears",
  "lngPlantInstallations",
  "gasPowerStationTrialYears",
  "gasPowerStationInstallations",
  "coldStorageDepotTrialYears",
  "coldStorageDepotInstallations",
  "ironToolsNeighbours"
]);

const AMOUNT_SIGNAL_KEYS: ReadonlySet<keyof TechnologySignals> = new Set([
  "treasury",
  "urbanPopulation",
  "gunpowderDemand",
  "shipTechPoints"
]);

function signalRequirementKind(key: keyof TechnologySignals): TechnologyRequirementKind {
  if (COUNT_SIGNAL_KEYS.has(key)) return "count";
  if (AMOUNT_SIGNAL_KEYS.has(key)) return "amount";
  return "ratio";
}

function isHintableKnownRatioKey(key: keyof TechnologySignals): boolean {
  return HINTABLE_KNOWN_RATIO_KEY_SET.has(key);
}

/** Read-only window: Economy owns writing and expiry deletion. */
function isLiveTechnologyHint(
  hint: Record<string, unknown>,
  stateId: number,
  technologyId: string,
  year: number
): boolean {
  if (asNumber(hint.stateId) !== stateId) return false;
  if (String(hint.technologyId ?? "") !== technologyId) return false;
  const first = hint.firstEligibleYear;
  const expires = hint.expiresAfterYear;
  if (typeof first !== "number" || typeof expires !== "number") return false;
  if (!Number.isFinite(first) || !Number.isFinite(expires)) return false;
  return first <= year && year <= expires;
}

function collectLiveTechnologyHintKeys(year: number): ReadonlySet<string> {
  const keys = new Set<string>();
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return keys;
  for (const hint of asStockArray(economy.technologyHints)) {
    const stateId = asNumber(hint.stateId);
    const technologyId = String(hint.technologyId ?? "");
    if (!stateId || !technologyId) continue;
    if (isLiveTechnologyHint(hint, stateId, technologyId, year)) {
      keys.add(`${stateId}:${technologyId}`);
    }
  }
  return keys;
}

function hasLiveTechnologyHint(stateId: number, technologyId: string, year: number): boolean {
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return false;
  for (const hint of asStockArray(economy.technologyHints)) {
    if (isLiveTechnologyHint(hint, stateId, technologyId, year)) return true;
  }
  return false;
}

function thresholdsMet(
  thresholds: TechnologyThresholds,
  signals: TechnologySignals,
  opts?: { hintKnowledgeRatios?: boolean }
): boolean {
  if (thresholds.min) {
    const ease = getTechnologyRequirementEase();
    const hintKnowledgeRatios = opts?.hintKnowledgeRatios === true;
    for (const [key, need] of Object.entries(thresholds.min) as [TechnologySignalKey, number][]) {
      if (need === undefined) continue;
      if (hintKnowledgeRatios && isHintableKnownRatioKey(key)) continue;
      const value = signals[key];
      if (typeof value === "number" && !meetsTechnologyRequirement(value, need, signalRequirementKind(key), ease)) {
        return false;
      }
    }
  }
  if (thresholds.flags) {
    if (thresholds.flags.atWar === true && !signals.atWar) {
      // War is preferred for some military techs; allow a treasury substitute.
      if (signals.treasury < WAR_OPTIONAL_TREASURY) return false;
    }
    if (thresholds.flags.capitalPort === true && !signals.capitalPort) return false;
  }
  return true;
}

function heldLongEnough(
  startYear: number | undefined,
  requiredYears: number | undefined,
  year: number,
  reproducibilityFactor = 1
): boolean {
  if (!requiredYears) return true;
  if (startYear === undefined) return false;
  const effectiveSpeed = Math.max(0.05, getTechnologyDevelopmentSpeed() * reproducibilityFactor);
  const waitYears = Math.floor(requiredYears / effectiveSpeed / getTechnologyRequirementEase() + 1e-9);
  return year - startYear >= waitYears;
}

function advanceStage(
  entry: TechnologyProgress,
  def: TechnologyDefinition,
  signals: TechnologySignals,
  year: number,
  stageOf: (id: string) => TechnologyStage,
  hintKnowledgeRatios = false,
  reproducibilityFactor = 1
): TechnologyStage {
  let stage = entry.stage;
  const waits = def.minimumYearsAtPreviousStage;

  // Same year may climb locked → known → demonstrated → adopted when signals are strong
  // and the definition does not require time-in-stage. Hints never apply past known.
  if (technologyStageRank(stage) < 1 && thresholdsMet(def.known, signals, { hintKnowledgeRatios })) {
    stage = "known";
    entry.discoveredYear = entry.discoveredYear ?? year;
  }
  if (
    technologyStageRank(stage) === 1 &&
    heldLongEnough(entry.discoveredYear, waits?.demonstrated, year, reproducibilityFactor) &&
    thresholdsMet(def.demonstrated, signals)
  ) {
    stage = "demonstrated";
    entry.demonstratedYear = entry.demonstratedYear ?? year;
  }
  if (
    technologyStageRank(stage) === 2 &&
    heldLongEnough(entry.demonstratedYear, waits?.adopted, year, reproducibilityFactor) &&
    thresholdsMet(def.adopted, signals)
  ) {
    stage = "adopted";
    entry.adoptedYear = entry.adoptedYear ?? year;
    entry.diffusion = Math.max(entry.diffusion || 0, 0);
  }
  if (stage === "adopted") {
    // docs/plan/electric-power-and-telegraph.md §3.12. Same host-internal special-case pattern as
    // GUNPOWDER_ERA2_TECHNOLOGY_IDS above: a direct reference to one technology id inside this
    // otherwise-generic function, rather than a new TechnologySignals field.
    const telegraphBonus = isTechnologyStageAtLeast(stageOf("electricTelegraph"), "adopted")
      ? TELEGRAPH_DIFFUSION_BONUS_MAX
      : 0;
    const radioBonus = isTechnologyStageAtLeast(stageOf("radioAndElectronics"), "adopted")
      ? RADIO_ELECTRONICS_DIFFUSION_BONUS_MAX
      : 0;
    entry.diffusion = Math.min(
      1,
      (entry.diffusion || 0) +
        DIFFUSION_ANNUAL_GAIN *
          getTechnologyDevelopmentSpeed() *
          reproducibilityFactor *
          (1 + telegraphBonus + radioBonus)
    );
    if (entry.diffusion >= 1) stage = "diffused";
  }
  if (stage === "diffused") {
    entry.diffusion = 1;
  }

  entry.stage = stage;
  return stage;
}

function explainThresholds(
  stage: "known" | "demonstrated" | "adopted",
  thresholds: TechnologyThresholds,
  signals: TechnologySignals,
  lines: string[],
  opts?: { hintKnowledgeRatios?: boolean }
): void {
  const ease = getTechnologyRequirementEase();
  const hintKnowledgeRatios = opts?.hintKnowledgeRatios === true;
  if (thresholds.min) {
    for (const [key, need] of Object.entries(thresholds.min) as [TechnologySignalKey, number][]) {
      if (need === undefined) continue;
      if (hintKnowledgeRatios && isHintableKnownRatioKey(key)) continue;
      const value = signals[key];
      if (typeof value === "number" && !meetsTechnologyRequirement(value, need, signalRequirementKind(key), ease)) {
        lines.push(`unmet ${stage} min ${key}: ${value} < ${need}`);
      }
    }
  }
  if (thresholds.flags?.atWar === true && !signals.atWar && signals.treasury < WAR_OPTIONAL_TREASURY) {
    lines.push(`unmet ${stage} flag atWar`);
  }
  if (thresholds.flags?.capitalPort === true && !signals.capitalPort) {
    lines.push(`unmet ${stage} flag capitalPort`);
  }
}

/**
 * English diagnostic lines for unmet known/demonstrated/adopted mins and hint liveness.
 * Read by Technology Overview and tests. Pure read of pack + slices.
 */
export function explainTechnologyGate(stateId: number, technologyId: string): string[] {
  const def = getTechnologyDefinition(technologyId);
  if (!def) return [`unknown technology ${technologyId}`];

  const signals = buildStateSignals().get(stateId) ?? emptySignals();
  const year = simulationContext.currentYear;
  const hintLive = hasLiveTechnologyHint(stateId, technologyId, year);
  const lines: string[] = [hintLive ? "hint is live" : "hint is not live"];
  explainThresholds("known", def.known, signals, lines, { hintKnowledgeRatios: hintLive });
  explainThresholds("demonstrated", def.demonstrated, signals, lines);
  explainThresholds("adopted", def.adopted, signals, lines);
  return lines;
}

/** Test helper: replace progress rows. */
export function setTechnologyProgressForTests(progress: TechnologyProgress[]): void {
  const tech = ensureTechnologyState();
  tech.progress = progress;
  tech.lastEvaluatedYear = null;
}
