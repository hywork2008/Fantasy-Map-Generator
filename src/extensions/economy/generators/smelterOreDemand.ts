/**
 * The Ore stock each market's smelters need to work at full capacity next month, by market and Ore
 * (docs/plan/iron-supply.md §11.5 案F). A furnace draws only `MARKET_SMELTING_STOCK_SHARE` of the
 * market's Ore a month, so the stock it needs is its month's capacity over that share, bounded by the
 * charcoal it can coal. Without it the Ore its furnace drew was demand nowhere: the price fell to its
 * floor wherever a mine put out more than 15 t, the mines laid off, and no market bought Ore from a
 * treeless mining district. SmelterOperations replaces it after each month's smelting; the pricing and
 * the inter-market trade read it. Not saved: after a load it is empty until the next month's smelting.
 */
class SmelterOreDemandModule {
  private demandByMarket = new Map<number, Map<number, number>>();

  /** Replaces the demand with this month's outlook (market id → Ore good id → units). */
  update(demandByMarket: ReadonlyMap<number, ReadonlyMap<number, number>>): void {
    this.demandByMarket = new Map([...demandByMarket].map(([marketId, byGood]) => [marketId, new Map(byGood)]));
  }

  /** Ore units the market's smelters need in stock, by Ore good id. */
  getDemandByGood(marketId: number): ReadonlyMap<number, number> {
    return this.demandByMarket.get(marketId) ?? new Map();
  }

  /** Market ids with a demand. */
  getMarketIds(): number[] {
    return [...this.demandByMarket.keys()];
  }

  clear(): void {
    this.demandByMarket.clear();
  }
}

export const SmelterOreDemand = new SmelterOreDemandModule();
