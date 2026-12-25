import { worldContext } from "@/context/worldContext";
import { HISTORICAL_PERIODS, historicalPeriodIndex } from "@/types/historicalPeriod";
import { getCultureTradition } from "@/utils/cultureTradition";
import { type TechnologyDefinition, type TechnologyStage, technologyStageRank } from "../technologyTypes";
import { GUNPOWDER_ERA2_TECHNOLOGY_IDS, type HistoricalPeriod } from "./periodStartStages";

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

export function applyGunpowderTraditionBias(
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

export function applyIronlessTraditionCap(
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
