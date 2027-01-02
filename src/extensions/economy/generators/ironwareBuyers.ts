/**
 * The town and the state buy the iron goods their works wear out, each from its own budget (docs/plan/iron-uses-1300.md §7.5):
 *  - Nails: the market's town buys its building nails from the town treasury, paced by its people, and the farm
 *    families theirs from their month's town budget, paced by theirs (docs/plan/iron-supply.md §23). With
 *    `fmg-shipyard-nails-first` on both buy only what is left once the market's yards' next draws are kept, so the yards
 *    are served first (docs/plan/shipyard-nails-supply.md §12).
 *  - Tools: the market's town buys its craftsmen's tools and building ironwork (setting `townToolsKgPerPerson`) the
 *    same way (docs/plan/iron-supply.md §18.3 option K). The farm families buy their tools in the same month from
 *    their month's town budget, as they buy their nails, a twelfth of their land's yearly wear (farmToolsDemand.ts,
 *    docs/plan/iron-distribution.md §5 J-1.7 option B1); when the stock is short the town and the farms share it by
 *    what each asks, since the smiths sell to both (§5 J-1.5 option P1). The farms' asked and bought sets add up to
 *    the year's farm tool stock (agTechInvestment.ts), the town's to its town tool stock (townToolStock.ts, §5 J-1.10).
 *  - Horseshoes and Harnesses: the owners of the working horses buy their shoes and harness, the shoes first
 *    (horseIronwareBudget.ts; docs/plan/arms-stockpile.md §9.10, decision H2): the farm families for the farms'
 *    teams out of their wealth, a cost of the farm and not of their month's town budget, and the town for its mill
 *    horses out of its treasury. The pastoral herds are neither shod nor harnessed. The state's farm budget no longer pays for them.
 * The goods leave the market stock as a sink, and each cost is taken from the budget that buys them, so no money is
 * made or lost.
 */

import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { isShipyardNailsFirstEnabled } from "@/simulation/shipyardBuildSettings";
import { postBurgCash } from "./accounts";
import { getGoodDemandCalibration, TOWN_AND_COUNTRY_HOUSEHOLD_GOODS } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { getCultivatedHectaresByMarket } from "./farmToolsDemand";
import { getFarmToolsMonthlyOrder } from "./farmToolsOrder";
import "./farmToolsFloor";
import { getHouseholdGoodsPurses, payForHouseholdGoods } from "./foodProcessingLedger";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { getHorseMarketsByState } from "./horseIronwareBudget";
import { getTownPopulationByMarket } from "./ironwareHouseholds";
import { getTownIronwareMonthlyLots, TOWN_IRONWARE } from "./ironwareTradeDemand";
import { Markets } from "./markets-generator";
import { recordPayableShare } from "./payableDemand";
import { debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import { ShipyardPriceDemand } from "./shipyardPriceDemand";
import { setStock } from "./stockMoves";
import { observeTownToolsPurchase, recordTownToolsPurchase } from "./townToolStock";

type MarketList = NonNullable<ReturnType<typeof getMarkets>[number]>[];

/** The market's centre town, read by its id, or undefined when it is gone. */
function centreTown(market: MarketList[number]) {
  const town = (getWorldContext().pack.burgs ?? [])[market.centerBurgId];
  return town?.i && !town.removed && town.i === market.centerBurgId ? town : undefined;
}

/**
 * The market's farm families buy `requested` units of a good from what the market can spare, at the market's price,
 * out of their month's town budget, as they buy their cauldrons (ironwareHouseholds.ts); returns the units bought.
 */
function buyFarmShare(market: MarketList[number], goodId: number, requested: number, spare: number): number {
  const marketGood = market.goods[goodId];
  const units = Math.min(requested, spare);
  if (!marketGood || !(units > 0) || !(marketGood.price > 0)) return 0;
  // Only the countryside pays, so its head count only has to be above zero for it to take the whole bill.
  const purses = getHouseholdGoodsPurses(market, { towns: [], ruralPeople: 1 }, true);
  const bought = payForHouseholdGoods(market, purses, units, marketGood.price, false, goodId);
  if (!(bought > 0)) return 0;
  setStock(marketGood, goodId, Math.max(0, marketGood.stock - bought), "ironware.householdPurchase");
  recordGoodFlow({ direction: "sink", category: "householdFood", goodId, units: bought, marketId: market.i });
  return bought;
}

export function settleIronwareBuyers(): void {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const markets = getMarkets().filter(Boolean) as MarketList;

  // Nails and Tools: each market's town buys them from the town treasury, paced by the town's people; the farm
  // families buy their nails after it (docs/plan/iron-supply.md §23).
  let townPopulation: Map<number, number> | undefined;
  let hectaresByMarket: Map<number, number> | undefined;
  const nailsFirst = isShipyardNailsFirstEnabled();
  for (const name of TOWN_IRONWARE) {
    const good = getGoods().find(candidate => candidate.name === name);
    const row = getGoodDemandCalibration(name);
    if (!good || !row || !isGoodEnabled(good)) continue;
    townPopulation ??= getTownPopulationByMarket();
    // A good every household wears out counts the countryside in its floor; the town buys only its own people's share.
    const country = TOWN_AND_COUNTRY_HOUSEHOLD_GOODS.has(name);
    for (const market of markets) {
      const town = centreTown(market);
      if (!town) continue;
      const lots = getTownIronwareMonthlyLots(name, market, laborPeople(townPopulation.get(market.i) ?? 0, rate));
      // The yards' next draws stay in the market for them (shipyard-nails-supply.md §12).
      const kept =
        name === "Nails" && nailsFirst ? (ShipyardPriceDemand.getNextDrawByGood(market.i).get(good.i) ?? 0) : 0;
      const spare = () => Math.max(0, (market.goods[good.i]?.stock ?? 0) - kept);
      let requested = lots.town;
      const townAsked = lots.town;
      let townBought = 0;
      let townStock = 0;
      let townFarmAsked = 0;
      if (kept > 0) requested = Math.min(requested, spare());
      let farmOrder = { requested: 0, budget: 0 };
      if (name === "Tools") {
        hectaresByMarket ??= getCultivatedHectaresByMarket();
        farmOrder = getFarmToolsMonthlyOrder(market, hectaresByMarket.get(market.i) ?? 0);
        if (farmOrder.requested > 0) {
          const year = market.farmToolsYear ?? [0, 0];
          market.farmToolsYear = [rn(year[0] + farmOrder.requested, 6), year[1]];
        }
        // A short stock is shared by what the town and the farms ask.
        townStock = spare();
        townFarmAsked = farmOrder.requested;
        const asked = requested + farmOrder.requested;
        const share = asked > 0 ? Math.min(1, spare() / asked) : 1;
        requested *= share;
        farmOrder = { ...farmOrder, requested: farmOrder.requested * share };
      }
      const price = Markets.customerBuyPrice(market.goods[good.i]?.price ?? 0, market.centerBurgId, good.i);
      const treasury = town.treasury ?? 0;
      const afterStock = requested;
      if (requested > 0 && price > 0) {
        const budget = Math.min(Math.max(0, town.treasury ?? 0), requested * price);
        if (budget > 0) {
          const { units, cost } = Markets.consumeForMarketInvestment(market.i, good.i, requested, budget);
          if (cost > 0) postBurgCash(town, -cost, "ironware.townPurchase");
          townBought = units;
        }
      }
      // The town's own tools, asked before a short stock is shared with the farms, move its tool stock.
      if (name === "Tools") {
        recordTownToolsPurchase(market, townAsked, townBought);
        observeTownToolsPurchase({
          marketId: market.i,
          asked: townAsked,
          farmAsked: townFarmAsked,
          stock: townStock,
          afterStock,
          treasury,
          price,
          bought: townBought
        });
      }
      if (farmOrder.requested > 0 && farmOrder.budget > 0) {
        const units = buyFarmShare(market, good.i, farmOrder.requested, spare());
        if (market.farmToolsYear) market.farmToolsYear[1] = rn(market.farmToolsYear[1] + units, 6);
      }
      // The farm families' share: the floor's head count over the town's (getMarketBuyerFactor), as the smiths make it.
      if (country) {
        const offered = Math.min(lots.town + lots.farm, spare() + townBought);
        const farmBought = buyFarmShare(market, good.i, lots.farm, spare());
        recordPayableShare(market, good.i, offered, townBought + farmBought);
      }
    }
  }

  // Horseshoes, then harness: what the owners of each market's working horses buy (horseIronwareBudget.ts).
  const marketsById = new Map(markets.map(market => [market.i, market]));
  for (const entries of getHorseMarketsByState().values()) {
    for (const entry of entries) {
      const market = marketsById.get(entry.marketId);
      if (!market) continue;
      const town = centreTown(market);
      for (const order of entry.orders) {
        if (order.farmAffordable > 0) {
          const budget = Math.min(order.farmAffordable * order.price, getRuralHouseholdWealth(market));
          const { cost } = Markets.consumeForMarketInvestment(
            entry.marketId,
            order.goodId,
            order.farmAffordable,
            budget
          );
          if (cost > 0) debitRuralHouseholdWealth(market, cost, "ironware.farmHorses");
        }
        if (order.millAffordable > 0 && town) {
          const { cost } = Markets.consumeForMarketInvestment(
            entry.marketId,
            order.goodId,
            order.millAffordable,
            order.millAffordable * order.price
          );
          if (cost > 0) postBurgCash(town, -cost, "ironware.townPurchase");
        }
      }
    }
  }
}
