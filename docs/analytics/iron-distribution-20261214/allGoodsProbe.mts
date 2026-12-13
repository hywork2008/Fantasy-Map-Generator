// Every good's month under the trade's ordering before and after options R1 and R2 (docs/plan/iron-distribution.md
// §5 J-1.6 step 3): by good, the market-days its stock was empty (below 0.05, markets with a row for it), the deals
// struck ([count, units]), every recorded flow summed over the markets by direction and category, the stock summed
// over the markets and the mean price over value; with the towns' people. Uses only what the code before R1 and R2
// has, so the same probe runs on both (a worktree of the commit before, and the working tree).
// For the goods named in PROBE_STAGE_GOODS (comma-separated), also each trade stage by pair (`stages`: good|exporter>
// importer|stage[:reason] → [count, units, needed]) and each market's reserve and stock as the trade read them, with the
// cargo on the way and the least target where the code has them (`reserves`: good → market → [reserve, stock, inbound,
// least target]).
// Peace, no caravan raids, normal weather, as ingotFlowProbe.mts. Market settings from PROBE_MARKET_SETTINGS.
// Usage: npx tsx <this> <map.fmg> <out.jsonl> <months>  (run from the root of the code to measure)
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const load = (path: string) => import(resolve(root, path));
const { getGoods, getMarkets } = await load("src/extensions/economy/context/trade.ts");
const tradeStages = await load("src/extensions/economy/generators/tradeStageObserver.ts");
const { setTradeStageObserver } = tradeStages;
const { setGoodFlowObserver } = await load("src/extensions/economy/generators/goodsBalanceLedger.ts");
const { advanceWorld, createNodeSimulationHost, loadWorld } = await load("src/simulation/adapters/node.ts");
const { setMarketSettings } = await load("src/simulation/marketSettings.ts");
const { applyConflictAutonomyFromEnv } = await load("scripts/lib/conflictAutonomyFromEnv.mts");
const { getWorldContext } = await load("src/extensions/economy/context/economyApi.ts");

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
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
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const nameOf = (goodId: number) => getGoods().find((good: any) => good.i === goodId)?.name ?? String(goodId);

const stageGoods = new Set((process.env.PROBE_STAGE_GOODS || "").split(",").filter(Boolean));
let stages: Record<string, [number, number, number]> = {};
let reserves: Record<string, Record<number, number[]>> = {};
tradeStages.setTradeReserveObserver?.((event: any) => {
  const name = nameOf(event.goodId);
  if (!stageGoods.has(name)) return;
  (reserves[name] ??= {})[event.marketId] = [
    round(event.reserve, 3),
    round(event.stock, 3),
    round(event.inbound ?? 0, 3),
    round(event.leastTarget ?? event.reserve, 3)
  ];
});
let deals: Record<string, [number, number]> = {};
setTradeStageObserver((event: any) => {
  const goodName = nameOf(event.goodId);
  if (stageGoods.has(goodName)) {
    const key = `${goodName}|${event.exporterId}>${event.importerId}|${event.stage}${event.reason ? `:${event.reason}` : ""}`;
    const row = (stages[key] ??= [0, 0, 0]);
    row[0]++;
    row[1] += event.units ?? 0;
    row[2] += event.flowBudgetUnits?.needed ?? 0;
  }
  if (event.stage !== "deal") return;
  const row = (deals[nameOf(event.goodId)] ??= [0, 0]);
  row[0]++;
  row[1] += event.units ?? 0;
});
let flows: Record<string, number> = {};
setGoodFlowObserver((flow: any) => {
  if (!(flow.units > 0)) return;
  const key = `${nameOf(flow.goodId)}|${flow.direction}|${flow.category}`;
  flows[key] = (flows[key] ?? 0) + flow.units;
});

const sim = host.simulation as any;
writeFileSync(output, `${JSON.stringify({ header: true, file: input, root })}\n`);
for (let month = 1; month <= months; month++) {
  const empty: Record<string, number> = {};
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
    for (const market of getMarkets()) {
      if (!market) continue;
      for (const [goodId, row] of Object.entries(market.goods) as [string, any][])
        if (!((row?.stock ?? 0) > 0.05)) {
          const name = nameOf(Number(goodId));
          empty[name] = (empty[name] ?? 0) + 1;
        }
    }
  } while (sim.currentMonth === startMonth && days < 40);
  const stock: Record<string, number> = {};
  const price: Record<string, number> = {};
  const rows: Record<string, number> = {};
  for (const good of getGoods()) {
    let total = 0;
    let ratio = 0;
    let count = 0;
    for (const market of getMarkets()) {
      const row = market?.goods[good.i];
      if (!row) continue;
      total += row.stock ?? 0;
      ratio += (row.price ?? 0) / (good.value || 1);
      count++;
    }
    if (!count) continue;
    stock[good.name] = round(total);
    price[good.name] = round(ratio / count, 3);
    rows[good.name] = count;
  }
  const burgs = getWorldContext().pack.burgs ?? [];
  const townPeople = burgs.reduce((sum: number, burg: any) => sum + (burg?.i && !burg.removed ? burg.population || 0 : 0), 0);
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      days,
      townPeople: round(townPeople, 3),
      rows,
      empty,
      deals: Object.fromEntries(Object.entries(deals).map(([k, v]) => [k, [v[0], round(v[1])]])),
      flows: Object.fromEntries(Object.entries(flows).map(([k, v]) => [k, round(v, 3)])),
      stock,
      price,
      ...(stageGoods.size
        ? {
            stages: Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, [v[0], round(v[1]), round(v[2])]])),
            reserves
          }
        : {})
    })}\n`
  );
  stages = {};
  reserves = {};
  deals = {};
  flows = {};
  console.error(`[all-goods] month ${month}`);
}
setTradeStageObserver(null);
setGoodFlowObserver(null);
process.exit(0);
