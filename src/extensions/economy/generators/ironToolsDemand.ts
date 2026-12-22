/**
 * The share of the iron goods' demand a people asks by its state's stage of `ironToolsAndDraftAnimals`
 * (docs/plan/iron-distribution.md §5 J-1 option D1, §5 J-1.8). A people whose state has no iron tools asks for none:
 * every market had asked the same iron a head, the peoples who never smelted iron too. Adopted and diffused ask all,
 * locked none, known and demonstrated the settings' shares. Land of no state has no technology rows and follows the
 * map's period (§5 J-1.8 option N1).
 *
 * Applied where each buyer's month of iron goods is set, so the smiths' floor, the trade and price demand and the
 * purchase all follow it: the towns' nails and tools (getTownIronwareMonthlyLots), the households' cauldrons and
 * militia arms and the smiths' floor (getAnnualLotsPerTownPerson), the farms' tools (getFarmToolsMonthlyOrder) and the
 * working horses' horseshoes and harness (getHorseMarketsByState). Not the armies' arms nor the states' public farm works.
 * The farm tools' shortfall labour takes each cell's state share (developmentPotential.ts, §5 J-1.8 option T1).
 * The stage and state shares are in ironToolsShare.ts; this module keeps each market's.
 */

import {
  getMarkets,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { setIronToolsShareProvider } from "./craftDemandCalibration";
import { getIronToolsDemandShareForState } from "./ironToolsShare";

/** Each market's share, kept for the month. */
let cache: { key: string; byMarket: Map<number, number> } | undefined;

/** Drops the month's figures: keyed only by the date, the counts and the settings, which another world can share. */
export function clearIronToolsDemandShares(): void {
  cache = undefined;
}

/**
 * The share for a market's people: its towns' states' shares weighted by the towns' people (a market can span a
 * border), else its centre town's state. 1 for a market with no towns.
 */
export function getIronToolsDemandShareForMarket(marketId: number): number {
  const settings = getMarketSettings();
  const key = [
    getSimulationYear(),
    getSimulationMonth(),
    getMarkets().length,
    settings.ironToolsKnownDemandShare,
    settings.ironToolsDemonstratedDemandShare
  ].join(":");
  if (cache?.key !== key) cache = { key, byMarket: computeMarketShares() };
  return cache.byMarket.get(marketId) ?? 1;
}

function computeMarketShares(): Map<number, number> {
  const burgs = getWorldContext().pack.burgs ?? [];
  const byState = new Map<number, number>();
  const stateShare = (stateId: number) => {
    let share = byState.get(stateId);
    if (share === undefined) {
      share = getIronToolsDemandShareForState(stateId);
      byState.set(stateId, share);
    }
    return share;
  };
  const weighted = new Map<number, { people: number; sum: number }>();
  for (const burg of burgs) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    const people = Math.max(0, burg.population ?? 0);
    const entry = weighted.get(burg.market) ?? { people: 0, sum: 0 };
    entry.people += people;
    entry.sum += people * stateShare(burg.state ?? 0);
    weighted.set(burg.market, entry);
  }
  const byMarket = new Map<number, number>();
  for (const market of getMarkets()) {
    if (!market) continue;
    const entry = weighted.get(market.i);
    if (entry && entry.people > 0) {
      byMarket.set(market.i, entry.sum / entry.people);
      continue;
    }
    const centre = burgs[market.centerBurgId];
    if (centre?.i && !centre.removed) byMarket.set(market.i, stateShare(centre.state ?? 0));
  }
  return byMarket;
}

setIronToolsShareProvider(getIronToolsDemandShareForMarket);
