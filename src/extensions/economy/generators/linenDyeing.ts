/**
 * The dye the households have put on their linen clothes (ramie in Japan), after making or buying them: the family took
 * its cloth to the dyer and paid for the vat (docs/plan/clothing-light-sake-japan.md §4.1.1). A cost of the household and
 * no recipe of the clothes, since most of them are made at home from the garden's fibre and never pass a workshop, and
 * a market out of dye leaves the clothes undyed rather than unmade.
 */
import { getGoods } from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { postMarketCash } from "./accounts";
import { recordUnfilledOrder } from "./clothUse";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { observeMarketGoodMoney } from "./marketGoodMoney";
import type { Market } from "./marketTypes";
import { setStock } from "./stockMoves";
import { LINEN_BALES_PER_GARMENT, WOOL_CLOTH_DYE_SHARE } from "./textileRecipeContracts";

export interface LinenDyeBuyer {
  budget: number;
  debit: (amount: number) => number;
}

/** Bags of dye for a lot of linen wardrobes dyed throughout: a tenth of the cloth's weight, as for wool cloth. */
export function getDyeBagsPerLinenGarment(): number {
  const clothKg = LINEN_BALES_PER_GARMENT * (GOOD_MEASURES[goodInRole("Linen")]?.kg ?? 0);
  const bagKg = GOOD_MEASURES[goodInRole("Woad")]?.kg ?? 0;
  return bagKg > 0 ? (clothKg * WOOL_CLOTH_DYE_SHARE) / bagKg : 0;
}

/**
 * Each buyer pays from what its clothes left of its budget for the dye of the dyed share of `garments` (lots of linen
 * wardrobes it got this month); a short stock is shared among them. Returns the bags used.
 */
export function dyeLinenGarments(
  market: Market,
  orders: readonly { buyer: LinenDyeBuyer; garments: number }[]
): number {
  const bagsPerGarment = getMarketSettings().dyedLinenWardrobeShare * getDyeBagsPerLinenGarment();
  if (!(bagsPerGarment > 0)) return 0;
  const dye = getGoods().find(good => good.name === goodInRole("Woad") && isGoodEnabled(good));
  const row = dye && market.goods[dye.i];
  if (!dye || !row || !(row.price > 0) || !Number.isFinite(row.price)) return 0;
  const wanted = orders.map(({ buyer, garments }) =>
    Math.min(Math.max(0, garments) * bagsPerGarment, Math.max(0, buyer.budget) / row.price)
  );
  const totalWanted = wanted.reduce((sum, bags) => sum + bags, 0);
  if (!(totalWanted > 0)) return 0;
  const stock = Math.max(0, row.stock);
  const stockShare = Math.min(1, stock / totalWanted);
  // What the shelf lacks still counts as the market's need, or a market without dye would never buy a crop of it in.
  recordUnfilledOrder(market, dye.i, totalWanted - stock);
  let used = 0;
  for (const [index, { buyer }] of orders.entries()) {
    const cost = Math.floor(wanted[index] * stockShare * row.price * 100 + 1e-9) / 100;
    if (!(cost > 0)) continue;
    const paid = buyer.debit(cost);
    const units = paid / row.price;
    if (!(units > 0)) continue;
    buyer.budget = Math.max(0, buyer.budget - paid);
    setStock(row, dye.i, Math.max(0, row.stock - units), "textile.householdDye");
    market.marketTreasury ??= { balance: 0 };
    postMarketCash(market.marketTreasury, paid, "household.textiles");
    observeMarketGoodMoney({ marketId: market.i, goodId: dye.i, channel: "household.textiles", amount: paid, units });
    recordGoodFlow({ direction: "sink", category: "householdTextiles", goodId: dye.i, units, marketId: market.i });
    used += units;
  }
  return used;
}
