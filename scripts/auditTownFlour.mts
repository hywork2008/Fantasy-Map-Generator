/**
 * Town flour share (docs/plan/town-flour-share.md §5): per month, the towns' staple need, the part eaten
 * as Flour, mill capacity and use, Flour stock and prices, tradeable grain and the towns' food gaps.
 * Caravan raids off, so two runs of the same map, code and settings give the same result.
 * Usage: npx tsx scripts/auditTownFlour.mts <archive.fmg> <output.json> <townBreadDietShare> [months] [millSacksPerMonth]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../src/extensions/economy/economyContext";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { getOrCreateMarketGoodProductionTotals } from "../src/extensions/economy/context/cellTables";
import { millCountsForBurg } from "../src/extensions/economy/generators/millCapacity";
import { advanceWorld, createNodeSimulationHost } from "../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../src/simulation/marketSettings";
const [input, output, shareArg, length = "12", sacksArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
const sim = host.simulation as { worldSettings?: Record<string, string> };
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const rows: unknown[] = [];
let lastMilled = 0;
for (let month = 1; month <= Number(length); month++) {
  // Settings are re-applied each month in case an advance reloads them from the archive.
  setMarketSettings({ townBreadDietShare: Number(shareArg), ...(sacksArg ? { millSacksPerMonth: Number(sacksArg) } : {}) });
  await advanceWorld(host, { months: 1 });
  const goods = getGoods();
  const flour = goods.find(g => g.name === "Flour")!;
  const grain = goods.find(g => g.tags?.includes("stapleFood"))!;
  const markets = getMarkets();
  const burgs = getWorldContext().pack.burgs.filter((b: { i?: number; removed?: boolean }) => b?.i && !b.removed);
  let mills = 0;
  for (const b of burgs as { i: number }[]) {
    const c = millCountsForBurg(b.i);
    mills += c.wind * (c.windUtilization ?? 1) + c.water;
  }
  const totals = getOrCreateMarketGoodProductionTotals() ?? {};
  const milledTotal = Object.entries(totals).filter(([k]) => k.endsWith(`:${flour.i}`)).reduce((n, [, v]) => n + v, 0);
  const sum = (f: (m: (typeof markets)[number]) => number) => markets.reduce((n, m) => n + f(m), 0);
  const urbanNeed = sum(m => m.foodLedger?.monthlyConsumption?.urbanNeed ?? 0);
  const urbanFlour = sum(m => m.foodLedger?.monthlyConsumption?.urbanFlour ?? 0);
  const milled = milledTotal - lastMilled;
  lastMilled = milledTotal;
  const row = {
    month,
    settings: { townBreadDietShare: getMarketSettings().townBreadDietShare, millSacksPerMonth: getMarketSettings().millSacksPerMonth },
    urbanNeed: round(urbanNeed),
    urbanFlour: round(urbanFlour),
    flourShareEaten: urbanNeed > 0 ? round(urbanFlour / urbanNeed, 4) : 0,
    millCapacitySacks: round(mills * getMarketSettings().millSacksPerMonth),
    milledSacks: round(milled),
    millUse: mills > 0 ? round(milled / (mills * getMarketSettings().millSacksPerMonth), 4) : 0,
    flourStock: round(sum(m => m.goods[flour.i]?.stock ?? 0)),
    flourPrice: round(sum(m => m.goods[flour.i]?.price ?? 0) / markets.length, 4),
    grainPrice: round(sum(m => m.goods[grain.i]?.price ?? 0) / markets.length, 4),
    grainExportable: Math.round(sum(m => m.foodLedger?.exportable ?? 0)),
    urbanStockGap: round(sum(m => m.foodLedger?.monthlyConsumption?.urbanStockGap ?? 0)),
    urbanBudgetGap: round(sum(m => m.foodLedger?.monthlyConsumption?.urbanBudgetGap ?? 0)),
    ruralShort: round(sum(m => (m.foodLedger?.monthlyConsumption?.ruralNeed ?? 0) - (m.foodLedger?.monthlyConsumption?.ruralSupplied ?? 0))),
    marketsShortOfFlour: markets.filter(m => {
      const c = m.foodLedger?.monthlyConsumption;
      return c && c.urbanNeed > 0 && (c.urbanFlour ?? 0) < c.urbanNeed * Number(shareArg) * 0.99;
    }).length
  };
  rows.push(row);
  console.error(JSON.stringify(row));
  writeFileSync(output, JSON.stringify(rows, null, 1));
}
process.exit(0);
