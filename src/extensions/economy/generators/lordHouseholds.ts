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
 */

import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getHoldingsLedger } from "@/extensions/nobility/nobilityContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { setLordPurseCash } from "./accounts";
import { creditHouseholdWealth } from "./burgMarketLedgers";
import { isGoodEnabled } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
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
  return [
    ...(["wine", "clothing", "horses", "lighting"] as const).map(category => ({
      share: LORD_SPENDING_SHARES[category],
      goods: goodsByName(CATEGORY_GOODS[category])
    })),
    {
      share: LORD_SPENDING_SHARES.luxuries,
      goods: [...(byTier.get("precious") ?? []), ...(byTier.get("fine") ?? [])]
    }
  ];
}

/**
 * Buys up to `budget` of `goods` at the burg's market, the largest stock by value first. Returns the
 * amount spent.
 */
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
  const lines = spendingLines();
  for (const key of Object.keys(purses).sort()) {
    const balance = purses[key] ?? 0;
    // The parish's alms are kept for townspeople who cannot buy their grain (foodLedgerConsumption.ts).
    const budget = rn(Math.max(0, balance - getReservedParishAlms(key)) * share, 2);
    if (!(budget > 0.01)) continue;
    const burg = seatBurg(key);
    if (!burg?.i) continue;
    let onGoods = 0;
    for (const line of lines) onGoods += buyGoods(burg, line.goods, budget * line.share);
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
