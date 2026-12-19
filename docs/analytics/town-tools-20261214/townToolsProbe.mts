// The town tool stock (docs/plan/iron-distribution.md §5 J-1.10 option F-town) on the four measurement maps: the
// month of every good as allGoodsProbe.mts (docs/analytics/iron-distribution-20261214) records it, so the run compares
// with its `ac` runs (option S1, I37), and by market the town tool stock (`townToolStock`), the town's Tools asked and
// bought so far this year (`townToolsYear`), the iron shortfall's loss (`observeIronShortfall`, farms and towns) and
// the mean guild technique stock.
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
const { observeIronShortfall } = await load("src/extensions/economy/generators/ironShortfallObservation.ts");
const { getGuildKnowledgeStocks } = await load("src/extensions/economy/economyContext.ts");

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

function townRecord() {
  const iron = observeIronShortfall();
  const guilds = getGuildKnowledgeStocks();
  return {
    markets: iron.markets.map((market: any) => {
      const row = getMarkets().find((candidate: any) => candidate?.i === market.marketId);
      return {
        i: market.marketId,
        stock: market.townToolStock,
        year: row?.townToolsYear ?? null,
        craftDays: round(market.town.craftDays, 0),
        extraCraftDays: round(market.town.extraCraftDays, 0),
        lossValue: round(market.lossValue, 1)
      };
    }),
    total: {
      lossValue: round(iron.total.lossValue, 1),
      craftDays: round(iron.total.town.craftDays, 0),
      extraCraftDays: round(iron.total.town.extraCraftDays, 0),
      extraFieldDays: round(iron.total.farm.extraFieldDays, 0)
    },
    guildMean: guilds.length ? round(guilds.reduce((sum: number, g: any) => sum + g.stock, 0) / guilds.length, 4) : 0,
    guilds: guilds.length
  };
}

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
      town: townRecord(),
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
  console.error(`[town-tools] month ${month}`);
}
setTradeStageObserver(null);
setGoodFlowObserver(null);
process.exit(0);
