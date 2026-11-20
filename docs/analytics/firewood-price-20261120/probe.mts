/**
 * Firewood price probe (docs/analytics/firewood-price-20261120.md): why Wood sells at about 0.3 of its
 * value. Every month: Wood flows by direction and category. Months 6, 9 and 12, per market: Wood stock,
 * price, value, the price's demand (rawGoodDemand), the rural supply ledger (woodSupply: rural fuel,
 * market wood, clearance burned, smoothed draw) and the heating ledger's wood use.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/firewood-price-20261120/probe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getMarketPriceLevel } from "../../../src/extensions/economy/generators/currencySufficiency";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 12);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const wood = getGoods().find(g => g.name === "Wood")!;
let flows: Record<string, number> = {};
setGoodFlowObserver(flow => {
  if (flow.goodId !== wood.i || !(flow.units > 0)) return;
  const key = `${flow.direction === "source" ? "+" : "-"}${flow.category}`;
  flows[key] = (flows[key] ?? 0) + flow.units;
});
const snaps: unknown[] = [];
for (let month = 1; month <= months; month++) {
  flows = {};
  await advanceWorld(host, { months: 1 });
  const snap: Record<string, unknown> = { month, value: wood.value, flows };
  if (month % 3 === 0) {
    snap.markets = getMarkets()
      .filter(m => m?.goods)
      .map(m => ({
        i: m.i,
        level: getMarketPriceLevel(m),
        stock: m.goods[wood.i]?.stock ?? 0,
        price: m.goods[wood.i]?.price ?? 0,
        demand: m.rawGoodDemand?.[wood.i] ?? 0,
        supply: m.woodSupply,
        heatingWood: m.heatingLedger?.woodConsumption ?? 0,
        selfSupplied: m.heatingLedger?.selfSuppliedWood ?? 0
      }));
  }
  snaps.push(snap);
  console.log(`month ${month}`);
}
writeFileSync(output, JSON.stringify({ snaps }));
