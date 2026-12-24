import {
  getConstructionOperations,
  getMarketCellColumn,
  getMarkets,
  getQuarryOperations,
  getSaltworks,
  getVolcanicOperations,
  getWorldContext
} from "@/extensions/economy/economyContext";

/**
 * Quarries, volcanic works and builders trade on the market that serves their burg now. Catchments are redrawn when a
 * market is founded, dissolved or regenerated, so the number taken at `generate()` is brought up to date here; crews and
 * stocks stay as they are. A burg that no live market serves keeps its old number. Returns how many changed.
 *
 * Saltworks go by the cell they stand on. Left out until 2026-12-24, they went on selling through the market that had
 * the shore before a new one was founded, and the new market's people bought their own shore's salt back at four times
 * the others' cost, long haul included (docs/analytics/japan-east-ou-salt-20261224.md).
 */
export function reanchorBurgWorks(): number {
  const { burgs } = getWorldContext().pack;
  const marketColumn = getMarketCellColumn();
  const marketIds = new Set(getMarkets().map(market => market.i));
  let reanchored = 0;
  for (const operations of [getQuarryOperations(), getVolcanicOperations(), getConstructionOperations()]) {
    for (const operation of operations) {
      const burg = burgs[operation.burgId];
      if (!burg || burg.removed) continue;
      const marketId = marketColumn[burg.cell] || burg.market || 0;
      if (operation.marketId === marketId || !marketIds.has(marketId)) continue;
      operation.marketId = marketId;
      reanchored += 1;
    }
  }
  for (const works of getSaltworks()) {
    const marketId = marketColumn[works.cellId];
    if (works.marketId === marketId || !marketIds.has(marketId)) continue;
    works.marketId = marketId;
    reanchored += 1;
  }
  return reanchored;
}
