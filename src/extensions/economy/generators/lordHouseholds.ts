/**
 * The lords' households spend their purses (docs/plan/lords-share.md §2.3).
 *
 * Each month every undetailed lord's purse (rightsOwnership.ts `getLordPurses`) spends a share of its
 * balance at the market of its seat town, split as the household account of Thomas, Earl of Lancaster,
 * for 1313-14 (Stow, *Survay of London*; total about £7,958): pantry, buttery, kitchen, wine, groceries
 * and fish about 51%, of which the wine £105, 1.3%; liveries, furs, linen and the countess's wardrobe about 15%; great horses, their
 * keepers and saddles about 7%; wax and candles about 4%; silver plate and gifts about 3%; fees to
 * retainers, messengers and the rest about 20%. The household's people (family, servants, retainers)
 * already live in the seat town's population and eat by its demand, so the food share is paid to the
 * town's households as cash, like the fees and services; buying food again would feed them twice. Only
 * the goods a lord buys above a townsman's demand (fine clothing, horses, wax, plate, and the wine the
 * towns' demand leaves to the rich, docs/plan/wine-buyers.md §3.1) are bought directly. Goods the market lacks are paid as cash too, so no money stays idle. A lord who is a
 * simulated person spends through that person instead (characterLuxuryPurchases.ts).
 *
 * Part of the money for luxuries (`lordArtShare`) goes to works of art as orders, whatever is on the shelves: bought by
 * the largest stock, pictures were taken because too many had been made, and once the workshops stopped at their use
 * the lords of a European map took one a year (docs/plan/artworks-patronage.md §3). A parish orders for its churches
 * instead, by their number and not by an earl's account (§4), out of its money for fees and services.
 */

import { getGoods, getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getHoldingsLedger } from "@/extensions/nobility/nobilityContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { setLordPurseCash } from "./accounts";
import { collectPurchase } from "./artCollections";
import { creditHouseholdWealth } from "./burgMarketLedgers";
import { recordUnfilledOrder, WORKS_OF_ART } from "./clothUse";
import { isGoodEnabled } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import { getRuralPopulationByMarket } from "./householdWealth";
import { getTownPopulationByMarket } from "./ironwareHouseholds";
import { getReservedParishAlms } from "./lordsDues";
import { luxuryGoodsByTier } from "./luxuryDemand";
import { customerBuyPrice } from "./marketPricing";
import { buyMarketGoods } from "./marketPurchases";
import { getLordPurses } from "./rightsOwnership";

export type LordSpendingCategory = "food" | "wine" | "clothing" | "horses" | "lighting" | "luxuries" | "services";

/** Shares of a lord's household spending (Lancaster 1313-14). */
export const LORD_SPENDING_SHARES: Readonly<Record<LordSpendingCategory, number>> = {
  food: 0.497,
  wine: 0.013,
  clothing: 0.15,
  horses: 0.07,
  lighting: 0.04,
  luxuries: 0.03,
  services: 0.2
};

/** What a church orders: painted panels and carved images; its hangings are few. */
const CHURCH_ART = ["Artworks", "Sculptures"] as const;

/** Goods the other categories buy, by catalogue name. */
const CATEGORY_GOODS: Readonly<Record<"wine" | "clothing" | "horses" | "lighting", readonly string[]>> = {
  wine: ["Wine"],
  clothing: [
    "Fine Wool Cloth",
    "Scarlet Cloth",
    "Fine Wool Garments",
    "Cloth",
    "Garments",
    "Linen",
    "Linen Garments",
    "Furs",
    "Boots"
  ],
  horses: ["Horses", "Oats", "Fodder", "Harnesses"],
  lighting: ["Candles", "Beeswax"]
};

/** One line of a household's monthly buying: its share of the budget and its goods. */
interface SpendingLine {
  share: number;
  goods: Good[];
  /** Share of the line ordered as works of art before its other goods are bought. */
  artShare?: number;
}

export interface LordSpendingResult {
  spent: number;
  goods: number;
  cash: number;
}

/**
 * The seat town of a purse key: a holding's seat, a province's town, a parish's market centre town
 * (`holding:<id>`, `province:<id>`, `parish:<marketId>`); else its state's capital.
 */
function seatBurg(key: string): Burg | undefined {
  const { pack } = getWorldContext();
  const [kind, idText] = key.split(":");
  const id = Number(idText);
  let burgId = 0;
  let stateId = 0;
  if (kind === "holding") {
    const holding = getHoldingsLedger().find(h => h.id === id);
    burgId = holding?.seatBurgId ?? 0;
    stateId = holding?.stateId ?? 0;
  } else if (kind === "parish") {
    burgId = getMarkets().find(market => market.i === id)?.centerBurgId ?? 0;
    stateId = pack.burgs?.[burgId]?.state ?? 0;
  } else if (kind === "province") {
    const province = pack.provinces?.[id];
    burgId = province?.burg ?? 0;
    stateId = province?.state ?? 0;
  }
  const live = (bid: number) => {
    const burg = pack.burgs?.[bid] as Burg | undefined;
    return burg?.i && !burg.removed ? burg : undefined;
  };
  return live(burgId) ?? live(pack.states?.[stateId]?.capital ?? 0);
}

function goodsByName(names: readonly string[]): Good[] {
  const wanted = new Set(names.map(name => goodInRole(name)));
  return getGoods().filter(good => wanted.has(good.name) && isGoodEnabled(good));
}

function spendingLines(): SpendingLine[] {
  const byTier = luxuryGoodsByTier();
  const works: ReadonlySet<string> = new Set(WORKS_OF_ART);
  return [
    ...(["wine", "clothing", "horses", "lighting"] as const).map(category => ({
      share: LORD_SPENDING_SHARES[category],
      goods: goodsByName(CATEGORY_GOODS[category])
    })),
    {
      share: LORD_SPENDING_SHARES.luxuries,
      goods: [...(byTier.get("precious") ?? []), ...(byTier.get("fine") ?? [])].filter(good => !works.has(good.name)),
      artShare: getMarketSettings().lordArtShare
    }
  ];
}

/** Who keeps the art and jewels a purchase brings home (artCollections.ts); none for a parish. */
type Collector = { key: string; stateId: number } | undefined;

/**
 * Buys up to `budget` of `goods` at the burg's market, the largest stock by value first. Returns the
 * amount spent.
 */
function buyGoods(burg: Burg, goods: readonly Good[], budget: number, collector?: Collector): number {
  const market = getMarkets().find(m => m.i === burg.market);
  if (!market || !(budget > 0.01)) return 0;
  let left = budget;
  const candidates = goods
    .map(good => ({ good, row: market.goods[good.i] }))
    .filter(entry => (entry.row?.stock ?? 0) > 0.01)
    .sort((a, b) => b.row.stock * b.row.price - a.row.stock * a.row.price);
  for (const { good, row } of candidates) {
    if (!(left > 0.01)) break;
    const unitPrice = customerBuyPrice(row.price, burg.i, good.i);
    if (!(unitPrice > 0)) continue;
    const units = Math.floor((left / unitPrice) * 100) / 100;
    if (units < 0.01) continue;
    const deal = buyMarketGoods({ burg, good, units, budget: left, flow: { category: "lordHousehold" } });
    if (!deal) continue;
    const cost = rn(deal.units * deal.price, 2);
    left -= cost;
    if (collector) collectPurchase(collector, good, deal.units, cost, market.i);
  }
  return rn(budget - Math.max(0, left), 2);
}

/** An order for works of art: the money kept for each kind. */
type ArtOrders = readonly { good: Good; budget: number }[];

/** The price of a work of art to a buyer in the town, at its value where the market has never sold one. */
const workPrice = (burg: Burg, good: Good): number =>
  customerBuyPrice(getMarkets().find(m => m.i === burg.market)?.goods[good.i]?.price || good.value, burg.i, good.i);

/** Orders `budget` of works of art, an equal part on each kind. */
function lordArtOrders(budget: number): ArtOrders {
  const works = goodsByName(WORKS_OF_ART);
  return works.map(good => ({ good, budget: budget / works.length }));
}

/**
 * A month's orders of a market's churches, half of them painted pictures and half carved images: what its people's
 * churches must replace (`churchArtPiecesPerMillion`), up to `limit` of money.
 */
function churchArtOrders(burg: Burg, people: number, limit: number): ArtOrders {
  const pieces = (people / 1e6) * (getMarketSettings().churchArtPiecesPerMillion / 12);
  const works = goodsByName(CHURCH_ART);
  const orders = works.map(good => ({ good, budget: (pieces / works.length) * workPrice(burg, good) }));
  const cost = orders.reduce((sum, order) => sum + order.budget, 0);
  const share = cost > limit ? limit / cost : 1;
  return orders.map(({ good, budget }) => ({ good, budget: budget * share }));
}

/**
 * Buys the works of art ordered, and leaves what the market lacks of a kind as an order for its workshops. The money of
 * an unfilled order buys another kind on sale; the rest is not spent here.
 */
function buyWorksOfArt(burg: Burg, orders: ArtOrders, collector?: Collector): number {
  const market = getMarkets().find(m => m.i === burg.market);
  const budget = orders.reduce((sum, order) => sum + order.budget, 0);
  if (!market || !(budget > 0.01)) return 0;
  let spent = 0;
  for (const order of orders) {
    const paid = buyGoods(burg, [order.good], order.budget, collector);
    spent += paid;
    const price = workPrice(burg, order.good);
    // Under 0.01 of a piece cannot be bought and is no order.
    if (order.budget - paid > price * 0.01) recordUnfilledOrder(market, order.good.i, (order.budget - paid) / price);
  }
  const others = orders.map(order => order.good);
  return rn(spent + buyGoods(burg, others, budget - spent, collector), 2);
}

/** The people of each market, town and country, whose churches its parish purse keeps. */
function getPeopleByMarket(): Map<number, number> {
  const rate = Math.max(1, getWorldContext().populationRate ?? 1000);
  const people = new Map<number, number>();
  for (const points of [getTownPopulationByMarket(), getRuralPopulationByMarket(getMarketCellColumn())])
    for (const [marketId, population] of points) people.set(marketId, (people.get(marketId) ?? 0) + population * rate);
  return people;
}

let lastSpending: LordSpendingResult | null = null;

/** The last month's spending this session, for measurement probes. */
export function getLastLordSpending(): LordSpendingResult | null {
  return lastSpending;
}

/** One month of every undetailed lord's household. Money only moves; none is created or lost. */
export function spendLordPurses(): LordSpendingResult {
  const share = getMarketSettings().lordPurseMonthlySpend;
  const result: LordSpendingResult = { spent: 0, goods: 0, cash: 0 };
  lastSpending = result;
  if (!(share > 0)) return result;
  const purses = getLordPurses();
  const lines = spendingLines();
  let peopleByMarket: Map<number, number> | undefined;
  for (const key of Object.keys(purses).sort()) {
    const balance = purses[key] ?? 0;
    // The parish's alms are kept for townspeople who cannot buy their grain (foodLedgerConsumption.ts).
    const budget = rn(Math.max(0, balance - getReservedParishAlms(key)) * share, 2);
    if (!(budget > 0.01)) continue;
    const burg = seatBurg(key);
    if (!burg?.i) continue;
    let onGoods = 0;
    const [kind, marketId] = key.split(":");
    const parish = kind === "parish";
    const collector = parish ? undefined : { key, stateId: burg.state ?? 0 };
    if (parish) {
      peopleByMarket ??= getPeopleByMarket();
      const people = peopleByMarket.get(Number(marketId)) ?? 0;
      onGoods += buyWorksOfArt(burg, churchArtOrders(burg, people, budget * LORD_SPENDING_SHARES.services));
    }
    for (const line of lines) {
      const lineBudget = budget * line.share;
      const onArt =
        line.artShare && !parish ? buyWorksOfArt(burg, lordArtOrders(lineBudget * line.artShare), collector) : 0;
      onGoods += onArt + buyGoods(burg, line.goods, lineBudget - onArt, collector);
    }
    const cash = rn(Math.max(0, budget - onGoods), 2);
    creditHouseholdWealth(burg.i, cash, "lord.spending");
    setLordPurseCash(purses, key, rn(balance - onGoods - cash, 2), "lord.spending");
    result.spent += onGoods + cash;
    result.goods += onGoods;
    result.cash += cash;
  }
  result.spent = rn(result.spent, 2);
  result.goods = rn(result.goods, 2);
  result.cash = rn(result.cash, 2);
  return result;
}
