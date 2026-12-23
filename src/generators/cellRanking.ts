import { max, mean, median } from "d3";
import { worldContext } from "@/context/worldContext";
import { generationRequestStore } from "@/state/generationRequestStore";
import { normalize } from "@/utils";
import { TIME } from "@/utils/debug";
import { dangerSuitabilityMultiplier } from "./dangerExpandPolicy";
import { fitCapacityToRegionPeople, getEarthRegionPeople } from "./earthRegionPeople";
import { scoreCellSite } from "./siteSuitability";

/**
 * Scores every cell's suitability (`s`) and capacity. On map generation it also clears the rural population and its
 * cohorts, which the settlement pattern fills afterwards; `keepPopulation` leaves them as they are, for a Tools
 * regeneration of towns or their population on a populated map (docs/plan/economy/regeneration-balance.md §13).
 */
export function rankCells(options: { keepPopulation?: boolean } = {}) {
  TIME && console.time("rankCells");
  const { cells: packCells, features } = worldContext.pack;
  const { biomesData } = worldContext;
  packCells.s = new Int16Array(packCells.i.length);
  packCells.capacity = new Float32Array(packCells.i.length);
  if (!options.keepPopulation) {
    packCells.pop = new Float32Array(packCells.i.length);
    packCells.children = new Float32Array(packCells.i.length);
    packCells.maleAdults = new Float32Array(packCells.i.length);
    packCells.femaleAdults = new Float32Array(packCells.i.length);
    packCells.elders = new Float32Array(packCells.i.length);
  }

  const meanFlux = median(packCells.fl.filter((f: number) => f)) ?? 0;
  const maxFlux = (max(packCells.fl) ?? 0) + (max(packCells.conf) ?? 0);
  const meanArea = mean(packCells.area) ?? 1;

  const scoreMap: Record<string, number> = {
    estuary: 15,
    ocean_coast: 5,
    save_harbor: 20,
    freshwater: 30,
    salt: 10,
    frozen: 1,
    dry: -5,
    sinkhole: -5,
    lava: -30
  };

  const fullBonusHabitability = generationRequestStore.getState().siteBonusFullHabitability;
  const riverTermMax = getEarthRegionPeople(worldContext)?.riverTermMax ?? Number.POSITIVE_INFINITY;
  const siteTerms: number[] = [];

  for (const i of packCells.i) {
    if (packCells.h[i] < 20) continue;
    const habitability = biomesData.habitability[packCells.biomeCode[i]];
    if (!habitability) continue;

    siteTerms.length = 0;
    // maxFlux === meanFlux (a one-cell islet) would normalize to 0/0 = NaN and zero the cell.
    if (meanFlux && maxFlux > meanFlux)
      siteTerms.push(Math.min(riverTermMax, normalize(packCells.fl[i] + packCells.conf[i], meanFlux, maxFlux) * 250));
    siteTerms.push(-(packCells.h[i] - 50) / 5);

    if (packCells.t[i] === 1) {
      if (packCells.r[i]) siteTerms.push(scoreMap.estuary);
      const feature = features[packCells.f[packCells.haven[i]]];
      if (feature.type === "lake") {
        siteTerms.push(scoreMap[feature.group] || 0);
      } else {
        siteTerms.push(scoreMap.ocean_coast);
        if (packCells.harbor[i] === 1) siteTerms.push(scoreMap.save_harbor);
      }
    }

    // Site terms are worth what the land around them can feed (docs/plan/low-habitability-site-bonus.md).
    packCells.s[i] = scoreCellSite(habitability, siteTerms, fullBonusHabitability) / 5;

    // Monster domains (danger ≥ SETTLEMENT_DANGER_ZERO / expand ban) zero capacity;
    // softer rings scale linearly. See dangerSuitabilityMultiplier.
    const danger = packCells.danger ? packCells.danger[i] : 0;
    if (danger > 0) {
      packCells.s[i] = Math.round(packCells.s[i] * dangerSuitabilityMultiplier(danger));
    }

    packCells.capacity[i] = packCells.s[i] > 0 ? (packCells.s[i] * packCells.area[i]) / meanArea : 0;
  }
  fitCapacityToRegionPeople(worldContext);

  TIME && console.timeEnd("rankCells");
}
