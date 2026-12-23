/**
 * What people hold the first winter after the map is made (docs/plan/start-provisioning.md). The
 * towns and villages are already lived in: last year's salt, clothes and bedding sit in their
 * markets, they live in houses and farm the fields their forebears cleared, so the first months do not open on empty shelves and a doubled price. Runs once per
 * world, only before it is first advanced; an advanced world keeps the stock it has.
 */

import { getEconomySlice } from "@/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "@/extensions/economy/context/trade";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { seedStartHousing } from "./constructionEmployment";
import { DevelopmentPotential } from "./developmentPotential";
import { isGoodEnabled } from "./goods-generator";
import { seedWorldBirthSaltStock } from "./saltLogistics";
import { markStartLineStockPending } from "./startLineStock";
import { seedStartToolsStock } from "./startToolsStock";
import { setStock } from "./stockMoves";
import {
  estimateHomeWoolNeedLots,
  getMarketBlanketDemandProfile,
  getMarketTextileDemandProfile
} from "./textileDemand";
import { getLinenWardrobeShare } from "./textileHouseholdPolicy";
import { isUnadvancedWorld } from "./worldBirthHerds";

/** Saved in the economy slice once a world's start stock is seeded. */
export const START_PROVISIONING_KEY = "startProvisioning";
// 4: the start Tools (iron-distribution.md §5 J-1.11). 5: the families' kept wool (labor-per-good.md §10.14).
const START_PROVISIONING_VERSION = 5;
/** Months of household clothing and bedding replacement the markets hold at the start (provisional). */
export const START_TEXTILE_STOCK_MONTHS = 3;

/** Seeds the start stock once, on a world that has not been advanced. Returns true when it seeded. */
export function settleStartProvisioning(): boolean {
  const slice = getEconomySlice();
  if (!slice || slice[START_PROVISIONING_KEY] === START_PROVISIONING_VERSION) return false;
  slice[START_PROVISIONING_KEY] = START_PROVISIONING_VERSION;
  if (!isUnadvancedWorld()) return false;
  // A save made at world birth kept fields sized by an earlier, smaller plan (start-provisioning.md §4.2).
  DevelopmentPotential.replanWorldBirth();
  seedStartHousing();
  seedWorldBirthSaltStock();
  seedStartTextileStock();
  seedStartToolsStock();
  // The families' kept wool waits for the first settled plan of their homes (settleStartHomeWool).
  slice[START_HOME_WOOL_PENDING_KEY] = true;
  // Metal ingots and harness open at their settled stock at the next pricing (§6.6).
  markStartLineStockPending();
  return true;
}

function seedStartTextileStock(): void {
  const enabled = (name: string) => getGoods().find(good => good.name === name && isGoodEnabled(good));
  // The ordinary household garment; dearer linen and wool clothes come from the textile chains. Where linen is
  // most of what people wear, as hemp was in Japan, a stock of the other clothes would only keep it from being made.
  const garments =
    (getLinenWardrobeShare() > 0.5 ? enabled(goodInRole("Linen Garments")) : undefined) ??
    enabled("Garments") ??
    enabled("Wool Garments") ??
    enabled(goodInRole("Linen Garments"));
  const blankets = enabled("Wool Blankets");
  for (const market of getMarkets()) {
    if (garments) {
      const units = getMarketTextileDemandProfile(market.i).monthlyDemand * START_TEXTILE_STOCK_MONTHS;
      seed(market, garments.i, garments.value, units);
    }
    if (blankets) {
      const units = getMarketBlanketDemandProfile(market.i).monthlyDemand * START_TEXTILE_STOCK_MONTHS;
      seed(market, blankets.i, blankets.value, units);
    }
  }
}

/** Saved in the economy slice from the start provisioning until the families' kept wool is seeded. */
export const START_HOME_WOOL_PENDING_KEY = "startHomeWoolPending";

/**
 * The wool the farm families kept from last summer's clip for their own homes (`homeWoolStock`): the months of
 * their homes' wool need they keep (`homeWoolKeepMonths`). Without it they kept the whole first year's clip
 * and the towns' weavers found no wool (docs/plan/labor-per-good.md §10.13). Runs once, after the first
 * production has settled the homes' plan (`woolNeedLots`); a market without one is estimated. Returns true
 * when it seeded.
 */
export function settleStartHomeWool(): boolean {
  const slice = getEconomySlice();
  if (!slice?.[START_HOME_WOOL_PENDING_KEY]) return false;
  delete slice[START_HOME_WOOL_PENDING_KEY];
  const months = Math.max(0, getMarketSettings().homeWoolKeepMonths);
  if (!(months > 0)) return true;
  for (const market of getMarkets()) {
    const need = market.ruralTextileProduction?.woolNeedLots ?? estimateHomeWoolNeedLots(market);
    const kept = rn(Math.max(0, need) * months, 4);
    if (kept > (market.homeWoolStock ?? 0)) market.homeWoolStock = kept;
  }
  return true;
}

function seed(market: ReturnType<typeof getMarkets>[number], goodId: number, value: number, units: number): void {
  if (!(units > 0)) return;
  market.goods[goodId] ??= { stock: 0, price: value };
  setStock(market.goods[goodId], goodId, rn(Math.max(market.goods[goodId].stock, units), 4), "start.provisioning");
}
