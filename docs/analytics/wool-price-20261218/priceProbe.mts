// Why wool sits at 0.6 of its value (docs/plan/labor-per-good.md §10.16). Each month and market, at the raw-good
// pricing (`initializeMarketPrices`): the wool stock it prices against, the demand (`rawGoodDemand`), the pricing
// demand with the port's export demand (`ruralPriceTerms`), the farms' unsold wool, the price over the value before
// and after; at the month's end the stock, the export shipped, the families' kept wool, need and shortfall.
// Rows: { month, markets: [{ m, port, s0: stock priced, d: rawGoodDemand, pd: pricing demand, un: unsold,
//   p0, p1: price ÷ value before and after pricing, s1: stock at the month's end, ex: export shipped, hk, wn, ws }] }.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMarketPriceLevel } from "../../../src/extensions/economy/generators/currencySufficiency";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { getWoolExportPortIds } from "../../../src/extensions/economy/generators/woolExport";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  ...JSON.parse(process.env.PROBE_WORLD_SETTINGS || "{}")
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });
const round = (v: number | undefined, d = 3) => (v != null && Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : 0);
const wool = getGoods().find(good => good.name === "Wool")!;
const ratio = (market: any) => (market.goods[wool.i]?.price ?? 0) / (wool.value * getMarketPriceLevel(market));
let rows = new Map<number, Record<string, number>>();
const initialize = Markets.initializeMarketPrices.bind(Markets);
Markets.initializeMarketPrices = () => {
  const before = new Map(getMarkets().map(m => [m.i, { s0: m.goods[wool.i]?.stock ?? 0, p0: ratio(m) }]));
  initialize();
  for (const m of getMarkets()) {
    const b = before.get(m.i)!;
    rows.set(m.i, {
      s0: round(b.s0),
      p0: round(b.p0),
      d: round(m.rawGoodDemand?.[wool.i]),
      pd: round(m.ruralPriceTerms?.[wool.i]?.[2]),
      un: round(m.unsoldRuralGoods?.[wool.i]),
      p1: round(ratio(m))
    });
  }
};
writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= Number(length); month++) {
  rows = new Map();
  await advanceWorld(host, { months: 1 });
  const ports = getWoolExportPortIds();
  const markets = getMarkets().map(m => ({
    m: m.i,
    port: ports.has(m.i) ? 1 : 0,
    ...(rows.get(m.i) ?? {}),
    s1: round(m.goods[wool.i]?.stock),
    ex: round((m.woolExportShipped ?? 0) + (m.woolExportCoinShipped ?? 0)),
    hk: round(m.homeWoolStock),
    wn: round(m.ruralTextileProduction?.woolNeedLots),
    ws: round(m.ruralTextileProduction?.woolShortLots)
  }));
  appendFileSync(output, `${JSON.stringify({ month, markets })}\n`);
  console.error(`[woolPrice] month ${month}`);
}
process.exit(0);
