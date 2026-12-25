// The ingot price's month: at each change of it, who moved it (docs/plan/iron-production-japan.md §4).
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <months> <market id> [good]
import { readFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, length, marketId] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const ingot = getGoods().find(good => good.name === (process.argv[5] ?? "Iron Ingot"))!.i;
const row: any = getMarkets().find(market => market.i === Number(marketId))!.goods[ingot];
let price = row.price;
let moves: Record<string, [number, number]> = {};
Object.defineProperty(row, "price", {
  enumerable: true,
  configurable: true,
  get: () => price,
  set: value => {
    const at = (new Error().stack ?? "").split("\n").slice(2, 5).map(line => line.trim().split(" ")[1]).join("<");
    const move = (moves[at] ??= [0, 0]);
    move[0] += value - price;
    move[1]++;
    price = value;
  }
});
const start = Date.now();
for (let month = 1; month <= Number(length); month++) {
  moves = {};
  await advanceWorld(host, { months: 1 });
  const market = getMarkets().find(m => m.i === Number(marketId))!;
  const same = market.goods[ingot] === row;
  process.stderr.write(`${month} ${same} price ${price.toFixed(4)} stock ${row.stock.toFixed(0)} demand ${(market.rawGoodDemand?.[ingot] ?? 0).toFixed(0)} ${JSON.stringify(Object.fromEntries(Object.entries(moves).map(([k, [d, n]]) => [k, `${d.toFixed(4)} x${n}`])))}\n`);
}
process.exit(0);
