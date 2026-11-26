/**
 * Grain trade between markets at a checkpoint: each market's price, harvest coverage, stock, import
 * need and exportable surplus, and one pass of the food import network (attempts and flows).
 *
 *   npx tsx docs/analytics/grain-integration-20261126/flows.mts <checkpoint.fmg> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getHarvestCoverage } from "../../../src/extensions/economy/generators/foodLedgerConsumption";
import {
  getFoodImportAttempts,
  resolveFoodImportNetwork
} from "../../../src/extensions/economy/generators/foodImportNetwork";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);
await host.prepare();
setMarketSettings(settings);
const staple = getGoods().find(g => g.name === "Grain" && g.tags?.includes("stapleFood"))?.i ?? -1;
const markets: Record<number, Record<string, number>> = {};
for (const m of getMarkets()) {
  const l = m?.foodLedger;
  if (!m?.i || !l) continue;
  markets[m.i] = {
    price: m.goods?.[staple]?.price ?? 0,
    coverage: Math.round((getHarvestCoverage(l) ?? 1) * 1000) / 1000,
    stock: Math.round(l.foodStockAge0 + l.foodStockAge1 + l.foodStockAge2 + (l.foodStockAge3 ?? 0)),
    importNeed: Math.round(l.importNeed),
    exportable: Math.round(l.exportable),
    brewingReserve: Math.round(l.brewingReserve ?? 0),
    targetStock: Math.round(l.targetStock),
    cash: Math.round(m.marketTreasury?.balance ?? 0),
    burgs: (getWorldContext().pack.burgs ?? []).filter(b => b?.market === m.i && !b.removed).length
  };
}
// PAIRS=1: give every market a token import need first, so the attempts list every pair's travel days.
if (process.env.PAIRS) for (const m of getMarkets()) if (m?.foodLedger) m.foodLedger.importNeed = 1e-6;
const flows = resolveFoodImportNetwork(getWorldContext());
writeFileSync(output, JSON.stringify({ input, markets, attempts: getFoodImportAttempts(), flows }));
process.exit(0);
