import type { worldContext } from "@/context/worldContext";
import type { TechnologyDefinition, TechnologyEraBand, TechnologyStage } from "../technologyTypes";

export type HistoricalPeriod = NonNullable<typeof worldContext.options.historicalPeriod>;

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

export const GUNPOWDER_ERA2_TECHNOLOGY_IDS: ReadonlySet<string> = new Set([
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

export function resolveStartStage(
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
