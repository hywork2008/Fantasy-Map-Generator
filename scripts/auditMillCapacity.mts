/**
 * Flour milled, Flour stock and prices per month, with the towns' water mills (docs/plan/watermill-stream-capacity.md §6).
 * Caravan raids off, so two runs of the same map and code give the same result.
 * Usage: npx tsx scripts/auditMillCapacity.mts <archive.fmg> <output.json> [months]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../src/simulation/adapters/node";
import { getGoods, getMarkets } from "../src/extensions/economy/economyContext";
import { getOrCreateMarketGoodProductionTotals } from "../src/extensions/economy/context/cellTables";
import { millCountsForBurg } from "../src/extensions/economy/generators/millCapacity";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
const [input, output, length = "12"] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
const sim = host.simulation as { worldSettings?: Record<string, string> };
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
const rows: unknown[] = [];
const byName = (n: string) => getGoods().find(g => g.name === n);
let lastMilled = 0;
for (let month = 0; month <= months; month++) {
  if (month) await advanceWorld(host, { months: 1 });
  const flour = byName("Flour")!, bread = byName("Bread"), grain = getGoods().find(g => g.tags?.includes("stapleFood"))!;
  const totals = getOrCreateMarketGoodProductionTotals() ?? {};
  const milled = Object.entries(totals).filter(([k]) => k.endsWith(`:${flour.i}`)).reduce((n, [, v]) => n + v, 0);
  const markets = getMarkets();
  const mean = (g: { i: number } | undefined, f: "price" | "stock") =>
    g ? markets.reduce((n, m) => n + (m.goods[g.i]?.[f] ?? 0), 0) / (f === "price" ? markets.length : 1) : null;
  const burgs = getWorldContext().pack.burgs.filter((b: { i?: number; removed?: boolean }) => b?.i && !b.removed);
  const water = burgs.reduce((n: number, b: { i: number }) => n + millCountsForBurg(b.i).water, 0);
  const exportable = markets.reduce((n, m) => n + (m.foodLedger?.exportable ?? 0), 0);
  const row = { month, waterMills: water, flourMilledMonth: Math.round((milled - lastMilled) * 100) / 100, flourStock: mean(flour, "stock"), flourPrice: mean(flour, "price"), breadPrice: mean(bread, "price"), grainPrice: mean(grain, "price"), grainExportable: Math.round(exportable) };
  lastMilled = milled;
  rows.push(row);
  console.error(JSON.stringify(row));
  writeFileSync(output, JSON.stringify(rows, null, 1));
}
process.exit(0);
