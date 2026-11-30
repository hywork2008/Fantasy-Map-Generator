/**
 * Who owes whom and where the cash and grain are, for some markets at a checkpoint
 * (grain-integration-20261126.md §10).
 *
 *   npx tsx docs/analytics/grain-integration-20261126/ledger11.mts <checkpoint.fmg> <marketId>...
 */
import { readFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getBurgMarketLedger } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getRuralHouseholdWealth } from "../../../src/extensions/economy/generators/householdWealth";
import { getAverageMonthlyFarmgateCost } from "../../../src/extensions/economy/generators/merchantTradeCapital";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const [file, ...ids] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(file)));
await host.prepare();
const r = (n: number | undefined) => Math.round(n ?? 0);
const staple = getGoods().find(g => g.tags?.includes("stapleFood"))!;
const { pack } = getWorldContext();
for (const id of ids.map(Number)) {
  const m = getMarkets().find(x => x.i === id)!;
  const t = m.marketTreasury!;
  const l = m.foodLedger!;
  const stock = l.foodStockAge0 + l.foodStockAge1 + l.foodStockAge2 + (l.foodStockAge3 ?? 0);
  const towns = (pack.burgs ?? []).filter(b => b?.i && !b.removed && b.market === id);
  const townCash = towns.reduce((s, b) => s + (getBurgMarketLedger(b.i!)?.householdWealth ?? 0), 0);
  const townTreasury = towns.reduce((s, b) => s + (b.treasury ?? 0), 0);
  const c = l.monthlyConsumption as Record<string, number> | undefined;
  const owedToIt = getMarkets()
    .filter(x => (x.marketTreasury?.tradePayables?.[id] ?? 0) > 0)
    .map(x => `${x.i}:${r(x.marketTreasury!.tradePayables![id])}`);
  console.log(
    JSON.stringify({
      market: id,
      price: m.goods?.[staple.i]?.price,
      marketCash: r(t.balance),
      tradeWorkingCapital: r(t.tradeWorkingCapital),
      owesFarmsGrain: r(t.ruralGrainPayable),
      owesFarmsGoods: r(t.ruralGoodsPayable),
      owesMarkets: Object.fromEntries(Object.entries(t.tradePayables ?? {}).map(([k, v]) => [k, r(v)])),
      marketsOweIt: owedToIt,
      granaryGrain: r(stock),
      yearGrainNeed: r(l.staplePriceTerms?.yearSupplyNeed),
      tradedGrainNet: r(l.tradedGrainNet),
      farmHouseholdCash: r(getRuralHouseholdWealth(m)),
      townHouseholdCash: r(townCash),
      townTreasuries: r(townTreasury),
      farmgatePerMonth: r(getAverageMonthlyFarmgateCost(t)),
      monthUrbanPaid: r(c?.urbanPaid),
      monthUrbanSupplied: r(c?.urbanSupplied),
      monthRuralPaid: r(c?.ruralPaid),
      monthUrbanBudgetGap: r(c?.urbanBudgetGap)
    })
  );
}
process.exit(0);
