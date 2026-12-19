// Why Iron Ingot keeps its price at the 2101 markets where ingots pile (docs/plan/iron-supply.md §26.10.1, item 3):
// each day, for the markets given, the Iron Ingot stock, price over value and the demand the last price pass priced it
// from (`market.rawGoodDemand`), so a price can be read against "base value × demand ÷ stock" (getRawGoodTargetPrice).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <market,market,...>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length, list] = process.argv.slice(2);
const months = Number(length);
const watched = list.split(",").map(Number);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const ingot = getGoods().find(good => good.name === "Iron Ingot")!;
const sim = host.simulation as any;
writeFileSync(output, "");
let day = 0;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
    day++;
    const row: Record<number, [number, number, number]> = {};
    for (const market of getMarkets()) {
      if (!market || !watched.includes(market.i)) continue;
      const entry = market.goods[ingot.i];
      row[market.i] = [
        round(entry?.stock ?? 0, 1),
        round((entry?.price ?? 0) / (ingot.value || 1)),
        round(market.rawGoodDemand?.[ingot.i] ?? 0, 2)
      ];
    }
    appendFileSync(output, `${JSON.stringify({ month, day, row })}\n`);
  } while (sim.currentMonth === startMonth && days < 40);
  console.error(`[price] month ${month}`);
}
