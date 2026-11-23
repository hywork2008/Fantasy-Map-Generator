/**
 * The lords' households spend their purses (docs/plan/lords-share.md §2.3).
 *
 * Each month every undetailed lord's purse (rightsOwnership.ts `getLordPurses`) spends a share of its
 * balance at the market of its seat town, split as the household account of Thomas, Earl of Lancaster,
 * for 1313-14 (Stow, *Survay of London*; total about £7,958): pantry, buttery, kitchen, wine, groceries
 * and fish about 51%; liveries, furs, linen and the countess's wardrobe about 15%; great horses, their
 * keepers and saddles about 7%; wax and candles about 4%; silver plate and gifts about 3%; fees to
 * retainers, messengers and the rest about 20%. Goods the market lacks, and the fees and services, are
 * paid to the seat town's households as cash, so no money stays idle. A lord who is a simulated person
 * spends through that person instead (characterLuxuryPurchases.ts).
 */

import { getMarketSettings } from "../../../simulation/marketSettings";
import type { Burg } from "../../hostTypes";
import { rn } from "../../hostUtils";
import { getHoldingsLedger } from "../../nobility/nobilityContext";
import { getGoods, getMarkets, getWorldContext } from "../economyContext";
import { creditHouseholdWealth } from "./burgMarketLedgers";
import { isGoodEnabled } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import { luxuryGoodsByTier } from "./luxuryDemand";
import { customerBuyPrice } from "./marketPricing";
import { buyMarketGoods } from "./marketPurchases";
import { getLordPurses } from "./rightsOwnership";

export type LordSpendingCategory = "food" | "clothing" | "horses" | "lighting" | "luxuries" | "services";

/** Shares of a lord's household spending (Lancaster 1313-14). */
export const LORD_SPENDING_SHARES: Readonly<Record<LordSpendingCategory, number>> = {
  food: 0.51,
  clothing: 0.15,
  horses: 0.07,
  lighting: 0.04,
  luxuries: 0.03,
  services: 0.2
};

/** Goods each category buys, by catalogue name. Grain is the Food Ledger and is bought as flour and bread. */
const CATEGORY_GOODS: Readonly<Record<Exclude<LordSpendingCategory, "luxuries" | "services">, readonly string[]>> = {
  food: [
    "Bread",
    "Flour",
    "Meat",
    "Fish",
    "Cheese",
    "Beer",
    "Wine",
    "Mead",
    "Cider",
    "Spices",
    "Salt",
    "Peas",
    "Broad Beans",
    "Honey"
  ],
  clothing: ["Fine Wool Cloth", "Fine Wool Garments", "Cloth", "Garments", "Linen", "Linen Garments", "Furs", "Boots"],
  horses: ["Horses", "Oats", "Fodder", "Harnesses"],
  lighting: ["Candles", "Beeswax"]
};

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

function categoryGoods(category: LordSpendingCategory): Good[] {
  if (category === "services") return [];
  if (category === "luxuries") {
    const byTier = luxuryGoodsByTier();
    return [...(byTier.get("precious") ?? []), ...(byTier.get("fine") ?? [])];
  }
  const names = new Set(CATEGORY_GOODS[category]);
  return getGoods().filter(good => names.has(good.name) && isGoodEnabled(good));
}

/** Buys up to `budget` of `goods` at the burg's market, largest stock by value first. Returns the amount spent. */
function buyGoods(burg: Burg, goods: readonly Good[], budget: number): number {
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
    if (deal) left -= rn(deal.units * deal.price, 2);
  }
  return rn(budget - Math.max(0, left), 2);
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
  const goodsByCategory = new Map(
    (Object.keys(LORD_SPENDING_SHARES) as LordSpendingCategory[]).map(category => [category, categoryGoods(category)])
  );
  for (const key of Object.keys(purses).sort()) {
    const balance = purses[key] ?? 0;
    const budget = rn(balance * share, 2);
    if (!(budget > 0.01)) continue;
    const burg = seatBurg(key);
    if (!burg?.i) continue;
    let onGoods = 0;
    for (const [category, categoryShare] of Object.entries(LORD_SPENDING_SHARES) as [LordSpendingCategory, number][])
      onGoods += buyGoods(burg, goodsByCategory.get(category) ?? [], budget * categoryShare);
    const cash = rn(Math.max(0, budget - onGoods), 2);
    creditHouseholdWealth(burg.i, cash);
    purses[key] = rn(balance - onGoods - cash, 2);
    result.spent += onGoods + cash;
    result.goods += onGoods;
    result.cash += cash;
  }
  result.spent = rn(result.spent, 2);
  result.goods = rn(result.goods, 2);
  result.cash = rn(result.cash, 2);
  return result;
}
