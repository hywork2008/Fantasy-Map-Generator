/**
 * Sales tax by kind of deal (docs/analytics/town-blankets-20261121.md §6): just before each monthly tax
 * collection, sums the deals' sales tax and import duty by seller and buyer kind (a town's workshop
 * selling into its market, or one market trading with another) and by good.
 *   npx tsx docs/analytics/town-blankets-20261121/dealTax.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { getDeals, getGoods } from "../../../src/extensions/economy/context/trade";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 18);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));
const nameById = new Map(getGoods().map(g => [g.i, g.name]));
let month = 0;
const rows: { month: number; kinds: Record<string, { tax: number; importTax: number; value: number; n: number }>; goods: Record<string, number> }[] = [];
setTickStepObserver({
  enter(label) {
    if (label !== "production:taxes") return;
    const kinds: Record<string, { tax: number; importTax: number; value: number; n: number }> = {};
    const goods: Record<string, number> = {};
    for (const d of getDeals() as any[]) {
      const kind = `${d.sellerType}>${d.buyerType}${d.purpose ? ":" + d.purpose : ""}`;
      const k = (kinds[kind] ??= { tax: 0, importTax: 0, value: 0, n: 0 });
      k.tax += d.tax || 0;
      k.importTax += d.importTax || 0;
      k.value += (d.units || 0) * (d.price || 0);
      k.n++;
      if (d.sellerType === "market" && d.buyerType === "market") {
        const name = nameById.get(d.good) ?? String(d.good);
        goods[name] = (goods[name] ?? 0) + (d.tax || 0) + (d.importTax || 0);
      }
    }
    rows.push({ month, kinds, goods });
  },
  exit() {}
});
for (month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  console.log(`month ${month}`);
}
setTickStepObserver(null);
writeFileSync(output, JSON.stringify({ input, rows }));
