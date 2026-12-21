// H27 (docs/analytics/price-followups-20261221.md §8): every month, the market each iron mine and smelter is anchored to,
// its crew, its ore and ingots, and the markets that exist with their town people, cash and Iron Ore, Charcoal and
// Iron Ingot stocks. Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { setExtractionObserver } from "../../../src/extensions/economy/generators/extractionObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const r = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const id = (n: string) => getGoods().find(g => g.name === n)!.i;
const ORE = id("Iron Ore");
const CHARCOAL = id("Charcoal");
const INGOT = id("Iron Ingot");
let works: any[] = [];
setExtractionObserver({
  mine(o) {
    const iron = o.yields.find(y => y.commodity === "iron");
    if (!iron) return;
    works.push(["mine", o.mineId, o.marketId, r(o.workers ?? 0), r(o.requiredWorkers ?? 0), iron.gate, r(iron.suppliedUnits ?? 0)]);
  },
  smelter(o) {
    const iron = o.ores.find(x => x.commodity === "iron");
    if (!iron && !o.stoppedBy) return;
    works.push(["smelter", o.smelterId, o.marketId, r(o.monthlyCapacityTons ?? 0), iron?.gate ?? o.stoppedBy, r(iron?.ingotsDelivered ?? 0)]);
  }
});
writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= Number(length); month++) {
  works = [];
  await advanceWorld(host, { months: 1 });
  const people = new Map<number, number>();
  for (const burg of getWorldContext().pack.burgs)
    if (burg?.i && !burg.removed && burg.market) people.set(burg.market, (people.get(burg.market) ?? 0) + (burg.population ?? 0));
  const markets = Object.fromEntries(
    getMarkets().map(m => [
      m.i,
      [
        r(people.get(m.i) ?? 0),
        r(m.marketTreasury?.balance ?? 0, 1),
        r(m.goods[ORE]?.stock ?? 0),
        r(m.goods[CHARCOAL]?.stock ?? 0, 1),
        r(m.goods[INGOT]?.stock ?? 0),
        m.centerBurgId
      ]
    ])
  );
  appendFileSync(output, `${JSON.stringify({ month, works, markets })}\n`);
  console.error(`[works] month ${month}`);
}
process.exit(0);
