/**
 * Which stock moves write the staple food's and the staple crops' market rows other than the granary copy
 * (`food.granarySync`): those rows only copy the part of the granary that may leave it, so units posted to them on
 * any other channel are overwritten at the next copy unless the granary took them too
 * (docs/plan/economy/advance-time-economy-pipeline.md Phase 4, 5th batch).
 *
 *   FMG_SETTINGS='{...}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
 *     npx tsx docs/analytics/goods-gap-20261202/staplerows.mts <map.fmg> <out.json> [months=2]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { startStockMoveTotals } from "../../../src/extensions/economy/generators/stockMoves";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg = "2"] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: staplerows.mts <map.fmg> <out.json> [months]");
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
applyConflictAutonomyFromEnv();
if (process.env.FMG_CARAVAN_RAIDS === "off") {
  const sim = host.simulation as { worldSettings?: Record<string, string> };
  sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
}
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const staples = new Map(
  getGoods()
    .filter(good => good.tags?.includes("stapleFood") || good.tags?.includes("stapleCrop"))
    .map(good => [good.i, good.name])
);
const moves = startStockMoveTotals();
const months = Number(monthsArg);
for (let m = 1; m <= months; m++) {
  await advanceWorld(host, { months: 1 });
  console.error(`[staplerows] month ${m}/${months}`);
}
moves.stop();

const rows: { step: string; channel: string; good: string; net: number }[] = [];
for (const [step, channels] of moves.totals.byStep)
  for (const [channel, goods] of channels)
    for (const [goodId, net] of goods) {
      const good = staples.get(goodId);
      if (good && Math.abs(net) > 1e-6) rows.push({ step, channel, good, net: Math.round(net * 1000) / 1000 });
    }
rows.sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
writeFileSync(output, `${JSON.stringify({ input, months, rows }, null, 2)}\n`);
for (const row of rows.filter(r => r.channel !== "food.granarySync").slice(0, 30))
  console.log(row.step.padEnd(34), row.channel.padEnd(28), row.good.padEnd(12), row.net);
