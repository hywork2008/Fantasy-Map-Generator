/**
 * The towns' masonry in the brickmakers' floor and the quarries' order (docs/plan/bulk-building-materials-1300.md §9,
 * Decisions 8A and 12A). Registered
 * with craftDemandCalibration.ts as the farms' tools are, so that module needs no import of the construction; loaded
 * by production-generator.ts, where the brick is made.
 */

import {
  getConstructionOperations,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getAnnualMasonryNeedByMarket } from "./constructionEmployment";
import type { ConstructionOperation } from "./constructionEmploymentTypes";
import { setTownBrickFloorProvider, setTownStoneNeedProvider } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";

/** This month's Brick a year per town person and Stone a month, by market, kept for the month and the operations it was read from. */
let floorCache:
  | {
      key: string;
      operations: readonly ConstructionOperation[];
      perTownPerson: Map<number, number>;
      stoneMonthly: Map<number, number>;
    }
  | undefined;

/** Drops the month's figures, as clearFarmToolsFloor(). */
export function clearTownBrickFloor(): void {
  floorCache = undefined;
}

function readFloor(): NonNullable<typeof floorCache> {
  const key = `${getSimulationYear()}:${getSimulationMonth()}`;
  const operations = getConstructionOperations();
  if (floorCache?.key !== key || floorCache.operations !== operations) {
    const perTownPerson = new Map<number, number>();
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
    const stoneMonthly = new Map<number, number>();
    for (const [id, { brickWains, stoneTonnes }] of getAnnualMasonryNeedByMarket()) {
      stoneMonthly.set(id, stoneTonnes / 12);
      const people = townPeople.get(id) ?? 0;
      if (people > 0) perTownPerson.set(id, brickWains / people);
    }
    floorCache = { key, operations, perTownPerson, stoneMonthly };
  }
  return floorCache;
}

/** The wains of Brick a year a town person of the market stands for: its towns' masonry need over their people. */
export function getTownBrickAnnualWainsPerTownPerson(marketId: number): number {
  return readFloor().perTownPerson.get(marketId) ?? 0;
}

setTownBrickFloorProvider(getTownBrickAnnualWainsPerTownPerson);
setTownStoneNeedProvider(marketId => readFloor().stoneMonthly.get(marketId) ?? 0);
