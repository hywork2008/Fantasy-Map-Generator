/**
 * The farms' Tools in the smiths' per-head floor (docs/plan/iron-distribution.md §5 J-1.6 step 1). Registered with
 * craftDemandCalibration.ts as the horse goods are, so that module needs no import of the farms' demand; loaded by
 * ironwareBuyers.ts, where the farms buy the tools.
 */

import {
  getGoods,
  getMarkets,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { setFarmToolsFloorProvider } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { getFarmToolsDemandByMarket } from "./farmToolsDemand";

/** This month's farm Tools a year per town person, by market, kept for the month. */
let floorCache: { key: string; perTownPerson: Map<number, number> } | undefined;

/** Drops the month's figures: keyed only by the date and the counts, which another world can share. */
export function clearFarmToolsFloor(): void {
  floorCache = undefined;
}

/**
 * The sets of Tools a year a town person of the market stands for so that the smiths make the farms' tools: the
 * month's farm order the budget pays (getFarmToolsDemandByMarket), a year of it, over the market's town people. The
 * towns' per-head Tools floor (craftDemandCalibration.ts) adds it (docs/plan/iron-distribution.md §5 J-1.6 step 1).
 */
export function getFarmToolsAnnualSetsPerTownPerson(marketId: number): number {
  const key = `${getSimulationYear()}:${getSimulationMonth()}:${getMarkets().length}:${getGoods().length}`;
  if (floorCache?.key !== key) {
    const perTownPerson = new Map<number, number>();
    const tools = getGoods().find(good => good.name === "Tools");
    if (tools) {
      const world = getWorldContext();
      const rate = Math.max(1, world.populationRate ?? 1000);
      const townPeople = new Map<number, number>();
      for (const burg of world.pack.burgs ?? []) {
        if (!burg?.i || burg.removed || !burg.market) continue;
        townPeople.set(
          burg.market,
          (townPeople.get(burg.market) ?? 0) + laborPeople(Math.max(0, burg.population ?? 0), rate)
        );
      }
      for (const [id, monthly] of getFarmToolsDemandByMarket(tools)) {
        const people = townPeople.get(id) ?? 0;
        if (people > 0) perTownPerson.set(id, (monthly * 12) / people);
      }
    }
    floorCache = { key, perTownPerson };
  }
  return floorCache.perTownPerson.get(marketId) ?? 0;
}

setFarmToolsFloorProvider(getFarmToolsAnnualSetsPerTownPerson);
