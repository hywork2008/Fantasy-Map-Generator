import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { getWorldMoneyScale } from "@/utils/moneyScale";
import { isStateInActiveConflict } from "../../activeConflict";
import type { TechnologySignals } from "../../technologyTypes";
import { isRecord } from "../sliceReaders";
import { applyChemistryPracticeSignals } from "./chemistryPracticeSignals";
import { emptySignals } from "./emptySignals";
import { applyElectricitySignals, applyFoodMarketSignals } from "./foodAndElectricitySignals";
import { applyInstallationSignals } from "./installationSignals";
import { applyKnowledgeStockSignals } from "./knowledgeSignals";
import { applyMarketAccessSignals } from "./marketAccessSignals";
import { applyMineSignals, applySmelterSignals, applySteamPumpSignals } from "./miningSignals";
import { countIronToolsNeighbours } from "./neighbourSignals";
import { applyVenerealDiseasePressure } from "./poxSignals";
import { applySanitationSignals } from "./sanitationSignals";
import { applyShipbuildingSignals } from "./shipbuildingSignals";
import type { Pack, SignalMap } from "./signalTypes";
import { applyMilitaryDemandSignals, applyUrbanWaterSignals } from "./warAndWaterSignals";

/** What each live state's technologies are measured against this year, from the pack and the extension slices. */
export function buildStateSignals(): Map<number, TechnologySignals> {
  const map: SignalMap = new Map();
  const pack = worldContext.pack;
  if (!pack?.states) return map;

  for (const state of pack.states) {
    if (!state?.i || state.removed) continue;
    map.set(state.i, emptySignals());
  }
  applyTownSignals(map, pack);
  applyStateSignals(map, pack);

  const economy = simulationContext.extensions?.economy;
  if (isRecord(economy)) {
    applyKnowledgeStockSignals(map, pack, economy);
    applyMineSignals(map, economy);
    applySteamPumpSignals(map, economy);
    applySmelterSignals(map, economy, worldContext.populationRate || 1000);
    applyMilitaryDemandSignals(map, economy);
    applyUrbanWaterSignals(map, pack, economy);
    // The next ones read what the lines above wrote, so the order matters.
    applySanitationSignals(map, pack, economy);
    applyMarketAccessSignals(map, pack, economy);
    applyChemistryPracticeSignals(map, economy);
    applyInstallationSignals(map, economy);
    applyFoodMarketSignals(map, pack, economy);
    applyElectricitySignals(map, pack, economy);
  }
  applyShipbuildingSignals(map);
  applyVenerealDiseasePressure(map);
  countIronToolsNeighbours(map);
  return map;
}

/** Town people and ports. */
function applyTownSignals(map: SignalMap, pack: Pack): void {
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
}

/** Treasury and war. */
function applyStateSignals(map: SignalMap, pack: Pack): void {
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
}
