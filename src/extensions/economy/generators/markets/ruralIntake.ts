import { getLivestockDispatchTable } from "@/extensions/economy/context/cellTables";
import {
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { minmax, rn } from "@/extensions/hostUtils";
import { getHouseholdHoneyKilograms } from "@/simulation/householdHoneySettings";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postMarketCash } from "../accounts";
import { getHarvestYearRoom, getStockRoom } from "../clothUse";
import { getMarketPriceLevel } from "../currencySufficiency";
import type { FaunaCohorts } from "../faunaPopulationTypes";
import { isOrchardDrink } from "../foodLots";
import {
  getFoodProcessingProductionHeadroom,
  getMonthlyHouseholdDemand,
  recordFoodMarketIntake
} from "../foodProcessingLedger";
import { FARMGATE_PRICE_SHARE } from "../foodProduction";
import type { GoodFlowRecord } from "../goodFlowTypes";
import { GOOD_MEASURES } from "../goodMeasureCatalog";
import { type Good, Goods, isGoodEnabled } from "../goods-generator";
import { recordAnnualKeptWool, recordAnnualUnsold } from "../goodsAnnualBalance";
import { recordGoodFlow } from "../goodsBalanceLedger";
import { getMonthlyFarmCheeseNeed, keepHomeCheese, WINTER_CHEESE_MONTHS_KEPT } from "../homeCheese";
import { readClaim, writeClaim } from "../marketClaims";
import { observeMarketGoodMoney } from "../marketGoodMoney";
import { getMarketRuralPopulation } from "../marketPopulation";
import { getPriceFloor, LAPLACE_PRICE_SMOOTHING, PRICE_CEILING_FACTOR, PRICE_FLOOR_FACTOR } from "../marketPricing";
import { getMarketGood } from "../marketPurchases";
import type { Market } from "../marketTypes";
import { addWholesaleGoodStock } from "../retailInventory";
import { creditRuralHouseholdWealth, debitRuralHouseholdWealth } from "../ruralHouseholdWealth";
import { postStock, setStock } from "../stockMoves";
import type { MarketNetwork } from "./marketNetwork";

/** The age split of the part of a dispatch that went to market; the household ate the rest. */
export function shareCohorts(cohorts: FaunaCohorts | null | undefined, share: number): FaunaCohorts | undefined {
  if (!cohorts) return undefined;
  if (share === 1) return cohorts;
  return { young: cohorts.young * share, breeding: cohorts.breeding * share, old: cohorts.old * share };
}

/**
 * Keeps the farm families' own wool from the clip before any is offered to the market, up to
 * `homeWoolKeepMonths` of their homes' need, and returns the rest (docs/plan/wool-export.md §6). They spun
 * their own sheep's wool; selling it all and buying it back put every rise in its price on the homes'
 * clothes. A year's keep left the market no wool for the towns' weavers (docs/plan/labor-per-good.md §10.13).
 */
export function keepHomeWool(market: Market, amount: number): number {
  const months = Math.max(0, getMarketSettings().homeWoolKeepMonths);
  const need = Math.max(0, market.ruralTextileProduction?.woolNeedLots ?? 0) * months;
  const kept = Math.min(amount, Math.max(0, need - Math.max(0, market.homeWoolStock ?? 0)));
  if (!(kept > 0)) return amount;
  market.homeWoolStock = (market.homeWoolStock ?? 0) + kept;
  recordAnnualKeptWool(market, kept);
  return amount - kept;
}

/**
 * Keeps the farm families' own honey from the month's take before any is offered to the market, up to `left` lots of
 * what they still eat this month and `ruralHoneyEatShare` of the take, and returns the rest (docs/plan/wine-buyers.md §8). Sold whole, it was bought back by
 * families that could pay for 1-3% of it.
 */
export function keepHomeHoney(
  market: Market,
  good: Good,
  amount: number,
  left: number
): { offered: number; left: number } {
  const kept = Math.min(amount * getMarketSettings().ruralHoneyEatShare, Math.max(0, left));
  if (!(kept > 0)) return { offered: amount, left };
  recordHomeEaten(market, good, kept);
  return { offered: amount - kept, left: left - kept };
}

/**
 * Tree crops the families of the groves eat themselves, all that the market does not buy: the hill villages' dried
 * chestnuts and the oases' dates (docs/analytics/chestnuts-eaten-20270101.md). A grove yields its families at most
 * some 7.5 kg of chestnuts a head, far under the 100 kg of the chestnut valleys, so nothing caps what they eat. It is eaten beside the grain,
 * as their honey and cheese are: the grain ration already leaves the other foods out.
 */
const HOME_EATEN_TREE_CROPS: ReadonlySet<string> = new Set(["Chestnuts", "Dates"]);

/** Books food the farm families ate of their own: in the yearly balance, but never in the market's stock or its use. */
function recordHomeEaten(market: Market, good: Good, units: number): void {
  const flow = { goodId: good.i, units, marketId: market.i, offMarket: true } as const;
  recordGoodFlow({ ...flow, direction: "source", category: "ruralHarvest" });
  recordGoodFlow({ ...flow, direction: "sink", category: "householdFood" });
}

/** Live animals kept for work, war or company, not for meat (no "food" tag). */
export function isUneatenLiveAnimal(good: Good): boolean {
  return good.tags.includes("liveAnimal") && !good.tags.includes("food");
}

export function isFarmgatePaidRuralGood(good: Good): boolean {
  if (good.tags.includes("liveAnimal") || good.tags.includes("stapleFood") || good.tags.includes("stapleCrop"))
    return false;
  return !["Wood", "Peat", "Fodder"].includes(good.name);
}

/**
 * The price a market pays the farms for a rural good with `stock` lots in stock: its pricing terms' price
 * when it has them, else its price, else the good's value at the market's price level.
 */
export function getFarmgateIntakePrice(
  market: Market,
  good: Good,
  marketGood: Market["goods"][number],
  stock: number
): number {
  const baseValue = good.value * getMarketPriceLevel(market);
  const terms = market.ruralPriceTerms?.[good.i];
  if (terms) return getRuralIntakePrice(good, baseValue, terms, stock);
  return marketGood.price > 0 ? marketGood.price : baseValue;
}

/**
 * The market pays the farms FARMGATE_PRICE_SHARE of `value` out of its cash, owing them the rest
 * (`ruralGoods`). A market without a cash ledger pays nothing.
 */
export function payFarmsForRuralGoods(market: Market, value: number, channel: string): void {
  const treasury = market.marketTreasury;
  const owed = rn(value * FARMGATE_PRICE_SHARE, 2);
  if (!treasury || !(owed > 0)) return;
  const cash = rn(Math.min(owed, Math.max(0, treasury.balance)), 2);
  if (cash > 0) {
    postMarketCash(treasury, -cash, channel);
    creditRuralHouseholdWealth(market, cash, channel);
  }
  if (owed > cash) writeClaim(treasury, "ruralGoods", rn((readClaim(treasury, "ruralGoods") ?? 0) + owed - cash, 2));
}

/** The price a market's pricing terms give with `stock` lots in stock, floor to ceiling. */
export function getRuralIntakePrice(
  good: Good,
  baseValue: number,
  [fixedCost, markup, demand]: [number, number, number],
  stock: number
): number {
  const ratio = (demand + LAPLACE_PRICE_SMOOTHING) / (stock + LAPLACE_PRICE_SMOOTHING);
  return minmax(
    fixedCost + markup * minmax(ratio, PRICE_FLOOR_FACTOR, PRICE_CEILING_FACTOR),
    getPriceFloor(good, baseValue),
    baseValue * PRICE_CEILING_FACTOR
  );
}

/** What the markets take in from the farms, and what they pay for it. */
export class RuralIntake {
  /** Wool the dealers may buy this month for other markets' families, by market (wardrobe-fibre-mix.md §8). */
  woolDealerRoom = new Map<number, number>();

  /** Port markets whose wool the foreign buyers take (docs/plan/wool-export.md). */
  /** Wool each port market holds beyond its own months of demand for the barter and the inland keep (getWoolBarterPortRoom). */
  woolPortRoom = new Map<number, number>();

  /** The most each market pays the farms for a lot of wool this month (getWoolIntakeCaps). */
  woolIntakeCaps = new Map<number, number>();

  /** Honey the farm families of each market still eat of their own this month; filled as a market's first lot comes. */
  homeHoneyLeft = new Map<number, number>();

  /** A month of the farm families' cheese by market, counted once a collection. */
  farmCheeseNeed = new Map<number, number>();

  /** What the farm families of each market still lay by for the winter this month, before they sell. */
  winterCheeseLeft = new Map<number, number>();

  constructor(private readonly network: MarketNetwork) {}

  /** What of a month's take the farms offer the market, once their homes have kept their own. */
  private offerAfterHomes(market: Market, good: Good, amount: number): number {
    if (good.name === "Wool") return keepHomeWool(market, amount);
    if (good.name === "Cheese") {
      const need = this.getFarmCheeseNeed(market);
      const left = this.winterCheeseLeft.get(market.i) ?? need * WINTER_CHEESE_MONTHS_KEPT;
      const part = Math.min(amount, left);
      const kept = part - keepHomeCheese(market, good.i, part, need);
      this.winterCheeseLeft.set(market.i, left - kept);
      return amount - kept;
    }
    if (good.name !== "Honey") return amount;
    const month =
      (getMarketRuralPopulation(getWorldContext(), market.i) * getHouseholdHoneyKilograms()) /
      12 /
      GOOD_MEASURES.Honey.kg;
    const { offered, left } = keepHomeHoney(market, good, amount, this.homeHoneyLeft.get(market.i) ?? month);
    this.homeHoneyLeft.set(market.i, left);
    return offered;
  }

  private getFarmCheeseNeed(market: Market): number {
    let need = this.farmCheeseNeed.get(market.i);
    if (need === undefined) {
      need = getMonthlyFarmCheeseNeed(market);
      this.farmCheeseNeed.set(market.i, need);
    }
    return need;
  }

  addRuralOutput(
    marketId: number,
    collectionBurgId: number,
    goodId: number,
    amount: number,
    sourceCellId?: number,
    dispatchedShare = 1
  ): void {
    if (amount <= 0) return;
    const market = this.network.get(marketId);
    const good = Goods.get(goodId);
    if (!market || !good || !isGoodEnabled(good)) return;

    const marketGood = getMarketGood(market, good);
    // Live arrivals have already been selected and debited in real animals at source. Other rural
    // goods are bought from the farms up to what the market can sell and paid for at the farmgate;
    // the rest stays with the farms (docs/plan/rural-goods-farmgate-payment.md §3).
    const offered = this.offerAfterHomes(market, good, amount);
    if (offered <= 0) return;
    const resolvedAmount = isFarmgatePaidRuralGood(good)
      ? this.buyRuralGood(market, good, marketGood, offered)
      : isUneatenLiveAnimal(good)
        ? this.takeUneatenLiveAnimals(market, good, marketGood, amount)
        : amount;
    if (resolvedAmount <= 0) return;

    this.takeIn(market, good, marketGood, collectionBurgId, resolvedAmount, {
      livestockSourceCellId: good.tags.includes("liveAnimal") ? sourceCellId : undefined,
      livestockCohorts:
        sourceCellId === undefined
          ? undefined
          : shareCohorts(
              getLivestockDispatchTable()?.[`${sourceCellId}:${good.name}`]?.observation?.cohortHeads,
              // The ages of the animals the market took, when it took fewer than were offered.
              (dispatchedShare * resolvedAmount) / amount
            )
    });
  }

  /** Buys a crop of the families' gardens that they offer only as far as the market wants it; the rest stays theirs. */
  takeGardenCrop(market: Market, good: Good, units: number): void {
    const marketGood = getMarketGood(market, good);
    this.payForRuralGood(market, good, marketGood, units);
    this.takeIn(market, good, marketGood, market.centerBurgId, units);
  }

  /** Puts what a market took in from the farms into its stock and the records. */
  private takeIn(
    market: Market,
    good: Good,
    marketGood: Market["goods"][number],
    collectionBurgId: number,
    units: number,
    livestock: Pick<GoodFlowRecord, "livestockSourceCellId" | "livestockCohorts"> = {}
  ): void {
    postStock(
      marketGood,
      good.i,
      units,
      "rural.harvest",
      isOrchardDrink(good.name) || good.tags.includes("liveAnimal") ? null : 2
    );
    recordGoodFlow({
      direction: "source",
      category: "ruralHarvest",
      ...livestock,
      goodId: good.i,
      units,
      marketId: market.i,
      burgId: collectionBurgId || undefined
    });
    recordFoodMarketIntake(market, good.name, units);
    if (collectionBurgId) addWholesaleGoodStock(collectionBurgId, market.i, good.i, units);

    // 2026-08-08 (docs/temp/0807-alcoholic.md): rural/biome-produced goods (Grapes, Milk, Fish, Game,
    // Wood, ...) enter a market's stock through this path, never through sell() below — they're not
    // burg-manufactured, so no Deal/craft-sale event exists for them. Left unrecorded, the Goods
    // Editor's cumulative-sales counter (added earlier this session) only ever moved for craft goods
    // (Wine, Cheese), while their own raw ingredients — produced and consumed just as continuously —
    // sat at ~0, reading as though those goods were never actually reaching the market. Count a rural
    // harvest reaching the market as "sold" too, symmetric with sell()'s own event, and with how
    // getProduction() (economyTotals.ts) already folds rural cell output and burg output into one
    // "Produced" figure.
    const salesTable = getOrCreateCumulativeGoodsSales();
    if (salesTable)
      salesTable[good.i] = isOrchardDrink(good.name)
        ? (salesTable[good.i] ?? 0) + units
        : rn((salesTable[good.i] ?? 0) + units, 2);

    // Market-scoped counterpart — see the matching call site in sell() above.
    const marketProductionTable = getOrCreateMarketGoodProductionTotals();
    if (marketProductionTable) {
      const key = `${market.i}:${good.i}`;
      marketProductionTable[key] = isOrchardDrink(good.name)
        ? (marketProductionTable[key] ?? 0) + units
        : rn((marketProductionTable[key] ?? 0) + units, 2);
    }
  }

  /**
   * Buys up to the market's purchase room for a rural good and pays the farms for it at the farmgate,
   * on credit for what the cash does not cover. Returns the units bought.
   */
  private buyRuralGood(market: Market, good: Good, marketGood: Market["goods"][number], offered: number): number {
    const demandRecord = market.rawGoodDemand;
    const baseValue = good.value * getMarketPriceLevel(market);
    let bought = offered;
    // Dealers buy all that is offered while the good fetches its value or more, so a market whose
    // stock ran out (and whose recorded use fell to nothing) buys again. Below the value the market
    // holds back to the months of demand it can sell. Before the first raw-good pricing there is no
    // demand to cap by, so the start buys everything.
    // At a port the market also holds the wool the foreign buyers take this month for the return goods and
    // the inland markets' keep, and no more (docs/plan/wool-closed-market.md §2.2 の3).
    const portRoom = good.name === "Wool" ? (this.woolPortRoom.get(market.i) ?? 0) : 0;
    // A crop gathered once a year is bought in for the year, whatever its price.
    const yearRoom = demandRecord ? getHarvestYearRoom(market, good) : undefined;
    if (yearRoom !== undefined) {
      bought = Math.min(offered, yearRoom);
    } else if (demandRecord && marketGood.price < baseValue) {
      // Recipes and the modelled demand are in the record; the households' own table (honey) is not.
      // The families' spinning wheels want the wool their clothes and blankets went without; their
      // own draws are in the record, so a short month must not hold the next month's buying short.
      const homeShort = good.name === "Wool" ? Math.max(0, market.ruralTextileProduction?.woolShortLots ?? 0) : 0;
      const demand = (demandRecord[good.i] ?? 0) + getMonthlyHouseholdDemand(market, good.name) + homeShort;
      // Cheese, wine, cider and raisins are made once a year and held to their year's reserve; the
      // pressing is already held to it, and the market buys what the pressing may make.
      const reserveRoom = getFoodProcessingProductionHeadroom(market, good.name, 0);
      const room = Math.max(
        0,
        demand * getMarketSettings().ruralGoodsStockMonths + portRoom - Math.max(0, marketGood.stock),
        Number.isFinite(reserveRoom) ? reserveRoom : 0
      );
      const dealer = good.name === "Wool" ? (this.woolDealerRoom.get(market.i) ?? 0) : 0;
      bought = Math.min(offered, room + dealer);
      if (dealer > 0) this.woolDealerRoom.set(market.i, Math.max(0, dealer - Math.max(0, bought - room)));
    }
    // Whatever its price: woad's does not follow its stock, and stood over the value on a century of it.
    bought = Math.min(bought, getStockRoom(market, good, 0));
    if (bought < offered && HOME_EATEN_TREE_CROPS.has(good.name)) recordHomeEaten(market, good, offered - bought);
    else {
      const unsold =
        good.name === "Cheese" && bought < offered
          ? keepHomeCheese(market, good.i, offered - bought, this.getFarmCheeseNeed(market))
          : offered - bought;
      if (unsold > 0) {
        market.unsoldRuralGoods ??= {};
        market.unsoldRuralGoods[good.i] = rn((market.unsoldRuralGoods[good.i] ?? 0) + unsold, 4);
        recordAnnualUnsold(market, good.i, unsold);
      }
    }
    if (!(bought > 0)) return 0;
    this.payForRuralGood(market, good, marketGood, bought);
    return bought;
  }

  /** Pays the farms for `bought` units at the farmgate. */
  private payForRuralGood(market: Market, good: Good, marketGood: Market["goods"][number], bought: number): void {
    // The farms are paid the new crop's price, the one the market's last pricing gives with the bought
    // lots in stock. The month before a vintage or a shearing, the old stock is short and dear; paying
    // that for the whole year's crop gave the wine farms twice its value.
    const intakePrice = getFarmgateIntakePrice(market, good, marketGood, Math.max(0, marketGood.stock) + bought);
    const cap = good.name === "Wool" ? this.woolIntakeCaps.get(market.i) : undefined;
    const price = cap === undefined ? intakePrice : Math.min(intakePrice, cap);
    payFarmsForRuralGoods(market, bought * price, "rural.goodsPurchase");
    observeMarketGoodMoney({
      marketId: market.i,
      goodId: good.i,
      channel: "rural.goodsPurchase",
      amount: -bought * price * FARMGATE_PRICE_SHARE,
      units: bought
    });
  }

  /**
   * Horses and the other live animals nobody eats are taken up to the months of demand the market can
   * sell, at any price: taking every horse once the price reached the value filled the stock for the
   * next month to send back. Their keepers bred no more foals than were wanted, so
   * the rest are counted as unsold and never reach the market: herd sales had put 13 times the horses
   * used into the stocks, holding the price at its floor (docs/plan/livestock-values-1300.md §7).
   */
  private takeUneatenLiveAnimals(
    market: Market,
    good: Good,
    marketGood: Market["goods"][number],
    offered: number
  ): number {
    const demand = market.rawGoodDemand?.[good.i];
    if (demand === undefined) return offered;
    const keep = demand * getMarketSettings().ruralGoodsStockMonths;
    // Dealers keep no more than they can sell; the rest, years of unused horses in a save from before
    // this rule, go back to the farms' work. The farms buy them back at the farmgate price of the
    // overfull stock, and only as many as they can pay for (docs/plan/uneaten-live-animal-payment.md).
    if (marketGood.stock > keep) {
      const returned = this.returnUneatenLiveAnimals(market, good, marketGood, marketGood.stock - keep);
      if (returned > 0) {
        recordGoodFlow({
          direction: "sink",
          category: "farmReturn",
          goodId: good.i,
          units: returned,
          marketId: market.i
        });
        setStock(marketGood, good.i, marketGood.stock - returned, "rural.farmReturn");
      }
    }
    const room = Math.max(0, keep - Math.max(0, marketGood.stock));
    const taken = Math.min(offered, room);
    if (taken < offered) {
      market.unsoldRuralGoods ??= {};
      market.unsoldRuralGoods[good.i] = rn((market.unsoldRuralGoods[good.i] ?? 0) + offered - taken, 4);
      recordAnnualUnsold(market, good.i, offered - taken);
    }
    if (taken > 0) this.payForUneatenLiveAnimals(market, good, marketGood, taken);
    return taken;
  }

  /** The market pays the farms for the live animals it took, at the farmgate price of the other rural goods. */
  private payForUneatenLiveAnimals(
    market: Market,
    good: Good,
    marketGood: Market["goods"][number],
    taken: number
  ): void {
    const price = getFarmgateIntakePrice(market, good, marketGood, Math.max(0, marketGood.stock) + taken);
    payFarmsForRuralGoods(market, taken * price, "rural.liveAnimalPurchase");
    observeMarketGoodMoney({
      marketId: market.i,
      goodId: good.i,
      channel: "rural.liveAnimalPurchase",
      amount: -taken * price * FARMGATE_PRICE_SHARE,
      units: taken
    });
  }

  /**
   * The farms buy back the live animals above the market's keep at the farmgate price of the stock as
   * it stands, low with the surplus, as many as their purse pays for. Returns the heads sent back. A market without a
   * cash ledger or a farm purse sends all back unpaid, as it took them unpaid.
   */
  private returnUneatenLiveAnimals(
    market: Market,
    good: Good,
    marketGood: Market["goods"][number],
    excess: number
  ): number {
    const treasury = market.marketTreasury;
    if (!treasury || !market.foodLedger) return excess;
    const unitPrice = getFarmgateIntakePrice(market, good, marketGood, marketGood.stock) * FARMGATE_PRICE_SHARE;
    if (!(unitPrice > 0)) return excess;
    const bill = rn(excess * unitPrice, 2);
    if (!(bill > 0)) return excess;
    const paid = debitRuralHouseholdWealth(market, bill, "rural.liveAnimalReturn");
    if (paid > 0) postMarketCash(treasury, paid, "rural.liveAnimalReturn");
    return paid >= bill ? excess : (excess * paid) / bill;
  }
}
