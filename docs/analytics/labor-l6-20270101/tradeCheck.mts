// A check of townHaulageLedger.ts against the goods annual balance: the kilograms of every good loaded and landed in
// the months run, by category. Usage: measure:maps -- --probe <this> --out <dir> --months 3 <map>
import { readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/economyContext";
import { GOOD_MEASURES } from "../../../src/extensions/economy/generators/goodMeasureCatalog";
import { addStockLedger } from "../../../src/extensions/economy/generators/stockMoves";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const [input, output, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
const names = new Map(getGoods().map(good => [good.i, good.name]));
// Every stock move whose channel is a journey's: what left or reached a market's stock, whoever recorded it.
const moves: Record<string, Record<string, number>> = {};
addStockLedger({
  post(goodId, channel, delta, store) {
    const name = names.get(goodId) ?? String(goodId);
    const key = `${store}:${channel}`;
    moves[key] ??= {};
    moves[key][name] = (moves[key][name] ?? 0) + Math.abs(delta) * (GOOD_MEASURES[name]?.kg ?? 0);
  }
});
await advanceWorld(host, { months: Number(months) });
const haulage = { tradeKg: 0, buildingKg: 0, drinkLiters: 0 };
for (const market of getMarkets())
  for (const row of market.townHaulage ?? []) {
    haulage.tradeKg += row.tradeKg;
    haulage.buildingKg += row.buildingKg;
    haulage.drinkLiters += row.drinkLiters;
  }
const people = getWorldContext().pack.burgs.reduce((sum, burg) => sum + (burg?.i && !burg.removed ? (burg.population ?? 0) : 0), 0);
writeFileSync(output, `${JSON.stringify({ people, haulage, moves, unmeasured: [...names.values()].filter(name => !GOOD_MEASURES[name]) })}\n`);
process.exit(0);
