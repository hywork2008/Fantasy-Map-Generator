import { getEconomySlice, registerContextFallbackReset } from "@/extensions/economy/context/economyApi";
import { LAPLACE_PRICE_SMOOTHING } from "./marketPricing";

/** Share of its market's Ore (and Charcoal) stock a furnace draws in a month: it keeps twice a month's use. */
export const MARKET_SMELTING_STOCK_SHARE = 0.5;

/** One furnace's Ore need: the stock it needs and the most it would pay for a unit of the Ore. */
export interface SmelterOreBid {
  units: number;
  /** Its Ingot's market price times the yield, less the Charcoal a unit of Ore burns. */
  pricePerUnit: number;
}

/** Market id → Ore (or Wood) good id → the furnaces' bids. */
type SmelterOreBids = Record<number, Record<number, SmelterOreBid[]>>;

let fallbackBids: SmelterOreBids = {};
registerContextFallbackReset(() => {
  fallbackBids = {};
});

function readBids(): SmelterOreBids {
  const slice = getEconomySlice();
  return slice ? ((slice.smelterOreDemand as SmelterOreBids | undefined) ?? {}) : fallbackBids;
}

/**
 * The Ore stock each market's smelters need to work at full capacity next month, by market and Ore
 * (docs/plan/iron-supply.md §11.5 option F). A furnace draws only `MARKET_SMELTING_STOCK_SHARE` of the
 * market's Ore a month, so the stock it needs is its month's capacity over that share, bounded by the
 * charcoal it can coal. Without it the Ore its furnace drew was demand nowhere: the price fell to its
 * floor wherever a mine put out more than 15 t, the mines laid off, and no market bought Ore from a
 * treeless mining district. Each furnace also states what it can pay (§12.4 option H): an ironmaster bought
 * ore at what the bar iron fetched, less the charcoal, and no dearer.
 * The furnaces' Wood bids sit beside the Ore bids, in the same form: the cordwood they would coal at the works
 * for a full month (docs/plan/iron-distribution.md §5 J-1.6 step 2, option L2a).
 * SmelterOperations replaces it after each month's smelting; the pricing and the inter-market trade
 * read it. Saved on the Economy slice: the month after a load would otherwise see no furnace asking for Ore
 * (docs/analytics/reload-reproducibility-20261223.md). A map saved before that starts empty.
 */
class SmelterOreDemandModule {
  /** Replaces the demand with this month's outlook (market id → Ore good id → furnaces' bids). */
  update(bidsByMarket: ReadonlyMap<number, ReadonlyMap<number, readonly SmelterOreBid[]>>): void {
    const bids: SmelterOreBids = {};
    for (const [marketId, byGood] of bidsByMarket) {
      bids[marketId] = {};
      for (const [goodId, goodBids] of byGood) bids[marketId][goodId] = goodBids.map(bid => ({ ...bid }));
    }
    const slice = getEconomySlice();
    if (slice) slice.smelterOreDemand = bids;
    else fallbackBids = bids;
  }

  /** The furnaces' bids for one Ore in one market. */
  getBids(marketId: number, goodId: number): readonly SmelterOreBid[] {
    return readBids()[marketId]?.[goodId] ?? [];
  }

  /**
   * The Ore the market's furnaces would smelt in a month at the crews they have: the stock they ask for times the
   * share of it they draw (docs/plan/iron-supply.md §26.15).
   */
  getMonthlyUse(marketId: number, goodId: number): number {
    return (
      this.getBids(marketId, goodId).reduce((sum, bid) => sum + Math.max(0, bid.units), 0) * MARKET_SMELTING_STOCK_SHARE
    );
  }

  /** Ore good ids the market's furnaces ask for. */
  getGoodIds(marketId: number): number[] {
    return Object.keys(readBids()[marketId] ?? {}).map(Number);
  }

  /**
   * The Ore the market's furnaces ask for at the price it would fetch: the dearest bidders first,
   * each adding its stock while the raw-good price (`getRawGoodTargetPrice()`, base value × (demand
   * + 5) ÷ (stock + 5)) stays within its bid; the first furnace it would outbid takes only what
   * brings the price to its bid (§12.4 option H).
   */
  getAffordableDemand(marketId: number, goodId: number, stock: number, baseValue: number): number {
    if (!(baseValue > 0)) return 0;
    const bids = [...this.getBids(marketId, goodId)]
      .filter(bid => bid.units > 0 && bid.pricePerUnit > 0)
      .sort((a, b) => b.pricePerUnit - a.pricePerUnit);
    const pricedStock = Math.max(0, stock) + LAPLACE_PRICE_SMOOTHING;
    let demand = 0;
    for (const bid of bids) {
      const withBid = demand + bid.units;
      if ((baseValue * (withBid + LAPLACE_PRICE_SMOOTHING)) / pricedStock <= bid.pricePerUnit) {
        demand = withBid;
        continue;
      }
      const atBid = (bid.pricePerUnit * pricedStock) / baseValue - LAPLACE_PRICE_SMOOTHING;
      return Math.max(demand, Math.min(withBid, atBid));
    }
    return demand;
  }

  /** Market ids with a demand. */
  getMarketIds(): number[] {
    return Object.keys(readBids()).map(Number);
  }

  clear(): void {
    const slice = getEconomySlice();
    if (slice) delete slice.smelterOreDemand;
    fallbackBids = {};
  }
}

export const SmelterOreDemand = new SmelterOreDemandModule();
