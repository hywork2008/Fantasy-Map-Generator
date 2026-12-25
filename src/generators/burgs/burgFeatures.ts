import { max as d3max, mean } from "d3";
import type { WorldContext } from "@/context/worldContext";
import { CHRISTIAN_FAITHS } from "@/data/civilizationTraditions";
import type { Burg } from "@/types/models";
import { minmax, P } from "@/utils";
import { getReligionFaith, worldTraditionPeriod } from "@/utils/cultureTradition";
import {
  analyzeFrontiers,
  type FrontierSegment,
  getChronicleContestedBurgs,
  normalizeHabitability
} from "../frontierAnalysis";
import { Routes } from "../routes-generator";

const MAX_STRATEGIC_CITADEL_BONUS = 0.5;

export interface StrategicContext {
  frontiers: Map<number, FrontierSegment[]>;
  contestedBurgs: Set<number>;
  meanS: number;
  maxS: number;
}

/**
 * Precomputes the data needed to score how strategically important a burg's
 * location is: hostile-border proximity (from Relations History) and
 * agricultural potential ("breadbasket") derived from cell habitability
 * (`cells.s`), which is available long before the optional Economy
 * extension ever runs — see AGENTS.md §7 on not depending on extensions.
 */
export function computeStrategicContext(pack: WorldContext["pack"], currentYear: number): StrategicContext {
  const { cells } = pack;
  const frontiers = analyzeFrontiers(pack, currentYear);
  const contestedBurgs = getChronicleContestedBurgs(pack);

  const populatedScores = Array.from(cells.i)
    .filter(i => cells.pop[i] > 0)
    .map(i => cells.s[i]);
  const meanS = mean(populatedScores) ?? 0;
  const maxS = d3max(populatedScores) ?? 0;

  return { frontiers, contestedBurgs, meanS, maxS };
}

/** Combined [0, 1] bonus applied on top of the population-based citadel roll. */
function getStrategicCitadelBonus(world: WorldContext, burg: Burg, context: StrategicContext): number {
  const { frontiers, contestedBurgs, meanS, maxS } = context;

  let frontierBonus = 0;
  if (contestedBurgs.has(burg.i ?? -1)) {
    frontierBonus = 1;
  } else {
    const segments = frontiers.get(burg.state ?? 0);
    const segment = segments?.find(s => s.cells.includes(burg.cell));
    if (segment) frontierBonus = minmax(segment.threatWeight, 0, 1);
  }

  const breadbasketBonus = normalizeHabitability(world.pack.cells.s[burg.cell], meanS, maxS);

  return minmax(frontierBonus + breadbasketBonus, 0, 1);
}

export function defineFeatures(world: WorldContext, burg: Burg, strategicContext: StrategicContext) {
  const { pack } = world;
  const pop = burg.population as number;
  const baseCitadel = Boolean(burg.capital || (pop > 50 && P(0.75)) || (pop > 15 && P(0.5)) || P(0.1));
  const strategicBonus = getStrategicCitadelBonus(world, burg, strategicContext) * MAX_STRATEGIC_CITADEL_BONUS;
  burg.citadel = Number(baseCitadel || (strategicBonus > 0 && P(strategicBonus)));
  burg.plaza = Number(
    Routes.isCrossroad(burg.cell) || (Routes.hasRoad(burg.cell) && P(0.7)) || pop > 20 || (pop > 10 && P(0.8))
  );
  burg.walls = Number(burg.capital || pop > 30 || (pop > 20 && P(0.75)) || (pop > 10 && P(0.5)) || P(0.1));
  burg.shanty = Number(pop > 60 || (pop > 40 && P(0.75)) || (pop > 20 && burg.walls && P(0.4)));
  const religion = pack.cells.religion[burg.cell] as number;
  const theocracy = pack.states[burg.state as number].form === "Theocracy";
  // A Christian town always has its church, however small (CE sizes it by the population). The rolls come first,
  // so the random sequence of the other features is unchanged.
  burg.temple = Number(
    (religion && theocracy && P(0.5)) ||
      pop > 50 ||
      (pop > 35 && P(0.75)) ||
      (pop > 20 && P(0.5)) ||
      isChristianBurg(world, burg)
  );
}

/** The burg's faith (its religion, or its culture's church) is one of the Christian realms'. */
function isChristianBurg(world: WorldContext, burg: Burg) {
  const { pack, options } = world;
  const culture = pack.cultures?.[burg.culture ?? pack.cells.culture?.[burg.cell] ?? 0];
  if (!culture?.i) return false;
  const religion = pack.religions?.[pack.cells.religion?.[burg.cell] ?? 0];
  return CHRISTIAN_FAITHS.has(getReligionFaith(religion, pack.cultures, worldTraditionPeriod(options), culture));
}
