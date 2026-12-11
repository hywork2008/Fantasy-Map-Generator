// Iron Ingot price at the markets with a working smelter: stock, pricing demand and price right
// before and after Markets.initializeMarketPrices(), and at each month's end.
// Usage (repo root): npx tsx <this> <map.fmg> <out.json> [months=6]
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "6"] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
applyConflictAutonomyFromEnv();
const ingot = () => getGoods().find(g => g.name === "Iron Ingot")!;
const ironMarkets = () => [...new Set(getSmelterOperations().filter(s => s.active).map(s => s.marketId))];
const row = (when: string) => {
  const good = ingot();
  return Object.fromEntries(
    ironMarkets().map(id => {
      const m = getMarkets().find(x => x.i === id)!;
      const g = m.goods[good.i];
      return [id, { when, stock: g?.stock ?? 0, price: (g?.price ?? 0) / good.value, demand: (m as any).rawGoodDemand?.[good.i] ?? null }];
    })
  );
};
const events: any[] = [];
let month = 0;
const original = Markets.initializeMarketPrices.bind(Markets);
(Markets as any).initializeMarketPrices = (...args: unknown[]) => {
  events.push({ month, ...{ before: row("before") } });
  const result = (original as any)(...args);
  events.push({ month, ...{ after: row("after") } });
  return result;
};
const sim = host.simulation as any;
for (month = 1; month <= Number(length); month++) {
  const start = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === start && days < 40);
  events.push({ month, end: row("end") });
  console.error(`[ingot-price] month ${month}`);
}
writeFileSync(output, JSON.stringify(events));
