/**
 * Households buy the iron goods they wear out each month from the market (docs/plan/iron-uses-1300.md §7.5).
 * Cauldrons are the first: every household, town or country, replaces its cauldron and hearth iron over its
 * years. Arms are the militia's, which the households keep against war and replace over the arms' lifetime
 * (docs/plan/arms-stockpile.md §4.2; their stock counts as complete, so only the replacement is bought). The month's need counts the market's towns and countryside (TOWN_AND_COUNTRY_HOUSEHOLD_GOODS), and each
 * pays its share by its people, as the household foods do: the town households from their cash above their
 * buffer, the farm families from their month's town budget (foodProcessingLedger.ts payForHouseholdGoods). The
 * goods leave the market stock as a household sink; the money goes to the market treasury, so none is made or lost.
 */

import { getGoods, getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postLordPurseCash } from "./accounts";
import { getAnnualLotsPerTownPerson, getGoodDemandCalibration } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { getHouseholdGoodsPurses, payForHouseholdGoods } from "./foodProcessingLedger";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { getRuralPopulationByMarket } from "./householdWealth";
import { getReservedParishAlms, parishPurseKey } from "./lordsDues";
import { buyMarketGoods } from "./marketPurchases";
import type { Market } from "./marketTypes";
import { recordPayableShare } from "./payableDemand";
import { getLordPurses } from "./rightsOwnership";
import { setStock } from "./stockMoves";

/**
 * Metal goods the households buy from the market each month (the others are bought by the towns and states). Bronze is
 * the parish bells and the church and household castings, paid by the parishioners, town and country
 * (docs/plan/mineral-earth-composition.md §10).
 */
export const HOUSEHOLD_IRONWARE_GOODS = ["Cauldrons", "Arms", "Bronze"] as const;

/** The towns' population of each market, by market id, from one walk over the towns. */
export function getTownPopulationByMarket(): Map<number, number> {
  const population = new Map<number, number>();
  for (const burg of getWorldContext().pack.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    population.set(burg.market, (population.get(burg.market) ?? 0) + (burg.population ?? 0));
  }
  return population;
}

/**
 * A month's lots of a household iron good for the market's town people at work (`laborTownPeople`): the annual lots a
 * town person stands for include the market's farm families (getAnnualLotsPerTownPerson). Also the market's trade
 * demand for the good (ironwareTradeDemand.ts).
 */
export function getHouseholdIronwareMonthlyLots(
  name: (typeof HOUSEHOLD_IRONWARE_GOODS)[number],
  market: Market,
  laborTownPeople: number
): number {
  const row = getGoodDemandCalibration(name);
  if (!row) return 0;
  return (laborTownPeople * Math.max(0, getAnnualLotsPerTownPerson(row, market) ?? 0)) / 12;
}

/** The good the village churches' roofs take: a Lead Ingot is a tonne. */
export const PARISH_LEAD_GOOD = "Lead Ingot";

/**
 * A month's tonnes of lead the village churches and manor houses of a market's countryside take: its country people ×
 * `parishLeadKgPerPerson` (docs/plan/mineral-earth-composition.md §13). The towns' lead is their builders'
 * (constructionEmployment.ts, `townLeadKgPerPerson`).
 */
export function getParishLeadMonthlyTons(ruralPeople: number): number {
  return (Math.max(0, ruralPeople) * Math.max(0, getMarketSettings().parishLeadKgPerPerson ?? 0)) / 1000 / 12;
}

/**
 * Each market's parish buys the month's lead of its village churches from its purse, the tithe it takes
 * (lordsDues.ts), beyond the alms it keeps (docs/plan/mineral-earth-composition.md §13): the rector kept the chancel,
 * the parishioners the nave from their tithe and church rates. The farm families' month's town budget was spent on
 * their other goods before it reached the lead. The centre town's market sells it; the lead leaves its stock as
 * building work.
 */
function settleParishLead(ruralPoints: ReadonlyMap<number, number>, rate: number): void {
  const good = getGoods().find(candidate => candidate.name === PARISH_LEAD_GOOD);
  if (!good || !isGoodEnabled(good) || !(getMarketSettings().parishLeadKgPerPerson > 0)) return;
  const { burgs } = getWorldContext().pack;
  const purses = getLordPurses();
  for (const market of getMarkets()) {
    if (!market) continue;
    const tons = getParishLeadMonthlyTons((ruralPoints.get(market.i) ?? 0) * rate);
    const burg = burgs[market.centerBurgId];
    if (!(tons > 0) || !burg?.i || burg.removed) continue;
    const key = parishPurseKey(market.i);
    const budget = rn(Math.max(0, (purses[key] ?? 0) - getReservedParishAlms(key)), 2);
    if (!(budget > 0.01)) continue;
    const deal = buyMarketGoods(
      { burg, good, units: tons, budget, exactUnits: true, flow: { category: "construction" } },
      market
    );
    if (deal) postLordPurseCash(purses, key, -deal.units * deal.price, "parish.churchLead", null);
  }
}

/** Each market's households, town and country, buy the month's replacement of each household iron good. */
export function settleIronwareHouseholds(): void {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  let townPopulation: Map<number, number> | undefined;
  // The towns and farm people of every market, counted once for the month's purses.
  let townsByMarket: Map<number, Burg[]> | undefined;
  let ruralPoints: Map<number, number> | undefined;
  for (const name of HOUSEHOLD_IRONWARE_GOODS) {
    const good = getGoods().find(candidate => candidate.name === name);
    const row = getGoodDemandCalibration(name);
    if (!good || !row || !isGoodEnabled(good)) continue;
    townPopulation ??= getTownPopulationByMarket();
    ruralPoints ??= getRuralPopulationByMarket(getMarketCellColumn());
    if (!townsByMarket) {
      townsByMarket = new Map();
      for (const burg of world.pack.burgs ?? []) {
        if (!burg?.i || burg.removed || !burg.market) continue;
        const list = townsByMarket.get(burg.market);
        if (list) list.push(burg);
        else townsByMarket.set(burg.market, [burg]);
      }
    }
    for (const market of getMarkets()) {
      if (!market) continue;
      const marketGood = market.goods[good.i];
      const requested = getHouseholdIronwareMonthlyLots(
        name,
        market,
        laborPeople(townPopulation.get(market.i) ?? 0, rate)
      );
      const units = Math.min(requested, Math.max(0, marketGood?.stock ?? 0));
      if (!marketGood || !(units > 0) || !(marketGood.price > 0)) continue;
      // The households pay the market's price, as for their foods, each purse as far as it holds.
      const purses = getHouseholdGoodsPurses(
        market,
        {
          towns: townsByMarket.get(market.i) ?? [],
          ruralPeople: (ruralPoints.get(market.i) ?? 0) * (world.populationRate ?? 1000)
        },
        true
      );
      const bought = payForHouseholdGoods(market, purses, units, marketGood.price, false, good.i);
      recordPayableShare(market, good.i, units, bought);
      if (!(bought > 0)) continue;
      setStock(marketGood, good.i, Math.max(0, marketGood.stock - bought), "ironware.householdPurchase");
      recordGoodFlow({
        direction: "sink",
        category: "householdFood",
        goodId: good.i,
        units: bought,
        marketId: market.i
      });
    }
  }
  settleParishLead(ruralPoints ?? getRuralPopulationByMarket(getMarketCellColumn()), world.populationRate ?? 1000);
}
