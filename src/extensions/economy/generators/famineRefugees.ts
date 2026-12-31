/**
 * The hungry who leave the countryside to beg in the towns (docs/plan/famine-mortality-japan.md §7). Not the flight of
 * aggrieved adults to new work, once a year (famineFlight.ts): these are whole families of the poor whose reserve is
 * spent. They go to the town nearest to them in their State, live on the gruel its households buy for them, and die
 * there at `refugeeDeathRate`, most of them of the sickness of the crowded shelters. The living go home once the poor of
 * their village eat again or the staple is no longer dear. They belong to neither town nor countryside meanwhile, and take no work in the town.
 */
import { getRuralPoorBodyReserve } from "@/extensions/economy/context/agriculture";
import { getFamineRefugees, setFamineRefugees } from "@/extensions/economy/context/population";
import { getMarketCellColumn, getWorldContext } from "@/extensions/economy/economyContext";
import { getCellDemographics, recordDeaths, setCellDemographics } from "@/extensions/hostCore";
import { rn } from "@/extensions/hostUtils";
import { processFuneralDeaths } from "@/generators/funeralRites";
import { getGrainRation } from "@/generators/grainRation";
import { HUNGER_RESERVE_FLOOR } from "@/generators/hungerDeaths";
import { getMarketSettings } from "@/simulation/marketSettings";
import { DAYS_PER_YEAR, getBurgDailyNeed } from "./burgFoodNeed";
import { getHinterlandBurg } from "./burgHinterlands";
import { debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import type { FamineRefugees } from "./famineRefugeesTypes";
import { getRuralNeedLots } from "./foodConstants";
import type { Market } from "./marketTypes";

/** Fewer people than this (population points) go home rather than linger as a remainder. */
const LEAST_GROUP = 0.0001;

export interface FamineRefugeeEvent {
  readonly burgId: number;
  readonly originCell: number;
  readonly event: "left" | "died" | "returned";
  /** Headcount. */
  readonly people: number;
}

let observer: ((event: FamineRefugeeEvent) => void) | null = null;

/** Attaches the observer, or detaches it with null. It must not change the world. */
export function setFamineRefugeeObserver(next: typeof observer): void {
  observer = next;
}

const countOf = (group: Omit<FamineRefugees, "originCell" | "burgId">) =>
  group.children + group.maleAdults + group.femaleAdults + group.elders;

const scaled = (group: FamineRefugees, share: number): FamineRefugees => ({
  ...group,
  children: group.children * share,
  maleAdults: group.maleAdults * share,
  femaleAdults: group.femaleAdults * share,
  elders: group.elders * share
});

const joined = (a: FamineRefugees, b: FamineRefugees): FamineRefugees => ({
  ...a,
  children: a.children + b.children,
  maleAdults: a.maleAdults + b.maleAdults,
  femaleAdults: a.femaleAdults + b.femaleAdults,
  elders: a.elders + b.elders
});

function addToCell(group: FamineRefugees, sign: 1 | -1): void {
  const { cells } = getWorldContext().pack;
  const home = getCellDemographics(cells, group.originCell);
  setCellDemographics(cells, group.originCell, {
    children: home.children + sign * group.children,
    maleAdults: home.maleAdults + sign * group.maleAdults,
    femaleAdults: home.femaleAdults + sign * group.femaleAdults,
    elders: home.elders + sign * group.elders
  });
}

export interface RefugeeMonth {
  /**
   * Settles the refugees in the market's towns, then those its cells send out. `draw` takes grain from the market's
   * granary. Returns what the towns' households paid for it.
   */
  settle: (market: Market, price: number, dearth: boolean, draw: (units: number) => number) => number;
  close: () => void;
}

/** Notes on each town how many refugees it holds over its own people, and clears it where they have gone. */
function writeCrowding(before: Iterable<FamineRefugees>, now: Iterable<FamineRefugees>): void {
  const { pack, urbanization = 1 } = getWorldContext();
  for (const { burgId } of before) if (pack.burgs[burgId]) delete pack.burgs[burgId].refugeeCrowding;
  const byTown = new Map<number, number>();
  for (const group of now) byTown.set(group.burgId, (byTown.get(group.burgId) ?? 0) + countOf(group));
  for (const [burgId, people] of byTown) {
    const residents = (pack.burgs[burgId].population ?? 0) * urbanization;
    if (residents > 0) pack.burgs[burgId].refugeeCrowding = rn(people / residents, 4);
  }
}

/** Opens a month's settlement of all refugees; `close` stores them. */
export function openFamineRefugees(): RefugeeMonth {
  const { pack, populationRate = 1000, urbanization = 1 } = getWorldContext();
  const { hungerFlightRate, refugeeDeathRate, refugeeMealShare, refugeeAlmsKeepMonths } = getMarketSettings();
  const before = getFamineRefugees();
  const groups = new Map<number, FamineRefugees>();
  const report = (group: FamineRefugees, event: FamineRefugeeEvent["event"]) =>
    observer?.({ burgId: group.burgId, originCell: group.originCell, event, people: countOf(group) * populationRate });
  /** The market a town's refugees are fed from, 0 where the town is gone or trades nowhere. */
  const marketOfTown = (burgId: number): number => {
    const burg = pack.burgs[burgId];
    return burg && !burg.removed ? (burg.market ?? 0) : 0;
  };
  const goHome = (group: FamineRefugees) => {
    addToCell(group, 1);
    groups.delete(group.originCell);
    report(group, "returned");
  };

  for (const group of before) {
    groups.set(group.originCell, group);
    if (!marketOfTown(group.burgId)) goHome(group);
  }

  /**
   * The households of each town buy its refugees gruel, as far as the granary goes and what is left of their purse beyond
   * `refugeeAlmsKeepMonths` of their own food: alms never starve the givers (docs/plan/settled-questions.md).
   */
  const feed = (market: Market, price: number, draw: (units: number) => number): number => {
    const needByTown = new Map<number, number>();
    const need = (getRuralNeedLots(getGrainRation()) / 12) * populationRate * refugeeMealShare;
    for (const group of groups.values())
      if (marketOfTown(group.burgId) === market.i)
        needByTown.set(group.burgId, (needByTown.get(group.burgId) ?? 0) + countOf(group) * need);
    let paid = 0;
    for (const [burgId, units] of needByTown) {
      const ownFood = getBurgDailyNeed(pack.burgs[burgId], populationRate, urbanization) * (DAYS_PER_YEAR / 12);
      const spare = price > 0 ? getHouseholdWealth(burgId) / price - ownFood * refugeeAlmsKeepMonths : units;
      const given = draw(Math.max(0, Math.min(units, spare)));
      paid += debitHouseholdWealth(burgId, rn(given * price, 2), "food.refugees");
    }
    return paid;
  };

  const bury = (market: Market) => {
    const dying = Math.min(0.99, refugeeDeathRate / 12);
    if (!(dying > 0)) return;
    for (const group of [...groups.values()]) {
      if (marketOfTown(group.burgId) !== market.i) continue;
      const dead = scaled(group, dying);
      const people = countOf(dead) * populationRate;
      recordDeaths(pack.cells.state[group.originCell], people, "famine");
      processFuneralDeaths(pack.burgs[group.burgId].cell, people);
      report(dead, "died");
      const left = scaled(group, 1 - dying);
      if (countOf(left) < LEAST_GROUP) goHome(left);
      else groups.set(group.originCell, left);
    }
  };

  /** The poor of a cell leave in proportion to how far past its end their reserve is, by last month's meals. */
  const sendOut = (market: Market) => {
    const { cells } = pack;
    const reserves = getRuralPoorBodyReserve();
    const marketOf = getMarketCellColumn();
    const { landPoorFamilyShare } = getMarketSettings();
    if (reserves.length !== cells.i.length) return;
    for (const cellId of cells.i) {
      if (marketOf[cellId] !== market.i || !(reserves[cellId] < 0)) continue;
      const known = groups.get(cellId);
      const burgId = known?.burgId ?? getHinterlandBurg(cellId);
      if (!marketOfTown(burgId)) continue;
      const depth = Math.min(1, reserves[cellId] / HUNGER_RESERVE_FLOOR);
      const share = Math.min(0.99, (hungerFlightRate / 12) * depth) * landPoorFamilyShare;
      const leaving = scaled({ originCell: cellId, burgId, ...getCellDemographics(cells, cellId) }, share);
      if (!(countOf(leaving) > LEAST_GROUP)) continue;
      addToCell(leaving, -1);
      report(leaving, "left");
      groups.set(cellId, known ? joined(known, leaving) : leaving);
    }
  };

  return {
    settle(market, price, dearth, draw) {
      const reserves = getRuralPoorBodyReserve();
      for (const group of [...groups.values()])
        if (marketOfTown(group.burgId) === market.i && (!dearth || reserves[group.originCell] >= 0)) goHome(group);
      if (!dearth) return 0;
      const paid = groups.size ? feed(market, price, draw) : 0;
      if (groups.size) bury(market);
      if (hungerFlightRate > 0) sendOut(market);
      return paid;
    },
    close() {
      if (!before.length && !groups.size) return;
      setFamineRefugees([...groups.values()]);
      writeCrowding(before, groups.values());
    }
  };
}

/** Sends every refugee home, when the economy that would settle them ends. */
export function dismissFamineRefugees(): void {
  for (const group of getFamineRefugees()) addToCell(group, 1);
  writeCrowding(getFamineRefugees(), []);
  setFamineRefugees([]);
}
