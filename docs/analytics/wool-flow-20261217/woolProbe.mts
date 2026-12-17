// Where the wool goes (docs/plan/labor-per-good.md §10.6, the L3 wool question): is the clip short at home while
// the ports ship it off the map? Each month, per market: the wool shipped off the map for the return goods
// (`woolExportShipped`) and for coin (`woolExportCoinShipped`), the market's wool stock and priced demand, the
// families' kept wool (`homeWoolStock`), their homes' monthly wool need and shortfall (`ruralTextileProduction`
// woolNeedLots, woolShortLots), the wool the farms could not sell (`unsoldRuralGoods`), and whether it is a port
// market. After the last month, the world's annual goods balance (getGoodsAnnualBalance, last 12 complete months)
// for the wool goods.
// Rows: { month, sheep, sheepTarget, herds: { species: heads }, markets: [{ m, port, ex, exc, st, dm, hk, need, short, uns, pr: wool price over value,
//   hf: woolHerdFactor }] }, then { balance: [...] }.
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS, world settings from
// PROBE_WORLD_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getOrCreateFaunaStockTable, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getLivestockHerdTargets } from "../../../src/extensions/economy/generators/husbandry";
import { getMarketPriceLevel } from "../../../src/extensions/economy/generators/currencySufficiency";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { getWoolExportPortIds } from "../../../src/extensions/economy/generators/woolExport";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on",
  ...JSON.parse(process.env.PROBE_WORLD_SETTINGS || "{}")
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

const round = (value: number | undefined, digits = 3) =>
  value != null && Number.isFinite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : 0;
const WOOL_GOODS = new Set([
  "Wool",
  "Wool Cloth",
  "Undyed Wool Cloth",
  "Cloth",
  "Wool Garments",
  "Undyed Wool Garments",
  "Garments",
  "Wool Blankets",
  "Linen",
  "Linen Garments",
  "Flax",
  "Hemp"
]);

writeFileSync(output, `${JSON.stringify({ header: true, file: input, world: process.env.PROBE_WORLD_SETTINGS })}\n`);
for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  const wool = getGoods().find(good => good.name === "Wool");
  const ports = getWoolExportPortIds();
  const markets = getMarkets().flatMap(market => {
    if (!market || !wool) return [];
    const home = market.ruralTextileProduction;
    return [
      {
        m: market.i,
        port: ports.has(market.i) ? 1 : 0,
        ex: round(market.woolExportShipped),
        exc: round(market.woolExportCoinShipped),
        st: round(market.goods[wool.i]?.stock),
        dm: round(market.rawGoodDemand?.[wool.i]),
        hk: round(market.homeWoolStock),
        need: round(home?.woolNeedLots),
        short: round(home?.woolShortLots),
        uns: round(market.unsoldRuralGoods?.[wool.i]),
        pr: round((market.goods[wool.i]?.price ?? 0) / Math.max(1e-9, wool.value * getMarketPriceLevel(market))),
        hf: round((market as { woolHerdFactor?: number }).woolHerdFactor ?? 1)
      }
    ];
  });
  // The world's sheep (all age classes) and their target, at the month's end.
  const stock = getOrCreateFaunaStockTable() ?? {};
  let sheep = 0;
  const herds: Record<string, number> = {};
  for (const [key, cohorts] of Object.entries(stock)) {
    const heads = cohorts.young + cohorts.breeding + cohorts.old;
    const species = key.slice(key.indexOf(":") + 1);
    herds[species] = Math.round((herds[species] ?? 0) + heads);
    if (species === "Sheep") sheep += heads;
  }
  let sheepTarget = 0;
  const world = getWorldContext();
  for (const cellId of world.pack.cells.i) sheepTarget += getLivestockHerdTargets(world, cellId).Sheep ?? 0;
  appendFileSync(output, `${JSON.stringify({ month, sheep: Math.round(sheep), sheepTarget: Math.round(sheepTarget), herds, markets })}\n`);
  console.error(`[wool] month ${month}`);
}
const view = getGoodsAnnualBalance({ scope: "world", months: 12 });
const balance = view.rows
  .filter(row => WOOL_GOODS.has(row.goodName))
  .map(row => ({
    good: row.goodName,
    groups: Object.fromEntries(Object.entries(row.groups).map(([k, v]) => [k, round(v[0])])),
    entries: Object.fromEntries(Object.entries(row.entries).map(([k, v]) => [k, round(v[0])])),
    supply: round(row.supply[0]),
    uses: round(row.uses[0]),
    unused: round(row.unused[0]),
    stockChange: row.stockChange == null ? null : round(row.stockChange)
  }));
appendFileSync(output, `${JSON.stringify({ months: view.months, balance })}\n`);
process.exit(0);
