// The farms' monthly Tools order against what the market treasury's share pays (docs/plan/iron-distribution.md §5 J-1.6
// step 1): loads a map, advances 30 then 330 more days with the default settings, and prints, for markets 1-6, the ask,
// the budget (a twelfth of 15% of the treasury), the price, the sets affordable and the treasury, then the totals.
// Usage (repo root): npx tsx docs/analytics/iron-farm-tools-20261213/farmToolsBudget.mts <map.fmg>
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getCultivatedHectaresByMarket } from "../../../src/extensions/economy/generators/farmToolsDemand";
import { getFarmToolsDemandByMarket, getFarmToolsMonthlyOrder } from "../../../src/extensions/economy/generators/farmToolsOrder";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
const host = createNodeSimulationHost();
const bytes = readFileSync(process.argv[2]);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
for (const months of [1, 12]) {
  await advanceWorld(host, { days: months === 1 ? 30 : 330 });
  const tools = getGoods().find(g => g.name === "Tools")!;
  const ha = getCultivatedHectaresByMarket();
  const demand = getFarmToolsDemandByMarket(tools);
  let ask = 0, afford = 0;
  for (const m of getMarkets()) {
    if (!m) continue;
    const o = getFarmToolsMonthlyOrder(m, ha.get(m.i) ?? 0);
    const price = m.goods[tools.i]?.price || tools.value;
    ask += o.requested; afford += demand.get(m.i) ?? 0;
    if (m.i <= 6) console.log(`day ${months} market ${m.i} ask ${o.requested.toFixed(2)} budget ${o.budget.toFixed(0)} price ${price.toFixed(1)} affordable ${(o.budget / price).toFixed(2)} treasury ${(m.marketTreasury?.balance ?? 0).toFixed(0)}`);
  }
  console.log(`total ask ${ask.toFixed(1)} affordable floor ${afford.toFixed(1)}`);
}
