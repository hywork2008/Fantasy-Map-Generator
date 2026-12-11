// Why a yard's market lacks Nails (docs/plan/arms-stockpile.md §9.8): for the watched markets, each month,
// the Nails and Iron Ingot flows there by direction and category, their stock (end of month, daily low,
// days under 3), price over value, and the yards there waiting for materials; and, over the world,
// the Nails made, the Nails arriving by trade and the Iron Ingot used, by market.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <marketId,...>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getShipbuildingRuntimeState } from "../../../src/extensions/shipbuilding/shipbuildingContext";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length, marketList] = process.argv.slice(2);
const months = Number(length);
const watched = marketList.split(",").map(Number);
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
setMarketSettings({ harvestVariability: 0 });

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const goodId = (name: string) => getGoods().find(good => good.name === name)!.i;
const NAILS = goodId("Nails");
const INGOT = goodId("Iron Ingot");
const burgs = () => (getWorldContext() as any).pack.burgs ?? [];

type Month = {
  flows: Record<string, Record<string, number>>;
  world: { nailsMade: Record<number, number>; nailsArrived: Record<number, number>; ingotUsed: Record<number, number> };
  low: Record<string, number>;
  under3: Record<string, number>;
  yards: Record<string, { days: number; missing: Record<string, number> }>;
};
const newMonth = (): Month => ({
  flows: {},
  world: { nailsMade: {}, nailsArrived: {}, ingotUsed: {} },
  low: {},
  under3: {},
  yards: {}
});
let current = newMonth();
const add = (record: Record<string | number, number>, key: string | number, units: number) => {
  record[key] = (record[key] ?? 0) + units;
};

setGoodFlowObserver(flow => {
  if (flow.goodId !== NAILS && flow.goodId !== INGOT) return;
  const market = flow.marketId ?? -1;
  if (flow.goodId === NAILS && flow.category === "burgCraft") add(current.world.nailsMade, market, flow.units);
  if (flow.goodId === NAILS && flow.category === "importArrival")
    add(current.world.nailsArrived, market, flow.units);
  if (flow.goodId === INGOT && flow.direction === "sink") add(current.world.ingotUsed, market, flow.units);
  if (!watched.includes(market)) return;
  const name = flow.goodId === NAILS ? "Nails" : "Iron Ingot";
  const related = flow.relatedGoodId !== undefined ? `>${getGoods().find(g => g.i === flow.relatedGoodId)?.name}` : "";
  add((current.flows[`${market}:${name}`] ??= {}), `${flow.direction}|${flow.category}${related}`, flow.units);
});

const sampleDay = () => {
  for (const marketId of watched) {
    const market = getMarkets().find(m => m?.i === marketId);
    for (const [name, id] of [
      ["Nails", NAILS],
      ["Iron Ingot", INGOT]
    ] as const) {
      const stock = market?.goods[id]?.stock ?? 0;
      const key = `${marketId}:${name}`;
      current.low[key] = Math.min(current.low[key] ?? Infinity, stock);
      if (stock < 3) add(current.under3, key, 1);
    }
  }
  const runtime = getShipbuildingRuntimeState() as any;
  const visit = (burgId: string, entry: any, queue: string) => {
    if (entry?.blockedReason !== "insufficientMaterials") return;
    const market = burgs()[Number(burgId)]?.market;
    if (!watched.includes(market)) return;
    const yard = (current.yards[`${market}:${burgId}:${queue}:${entry.owner}:${entry.shipClassId}:${round(entry.progress, 1)}`] ??=
      { days: 0, missing: {} });
    yard.days++;
    yard.missing = entry.missingMaterials ?? {};
  };
  for (const [burgId, entry] of Object.entries(runtime.queues ?? {})) visit(burgId, entry, "queue");
  for (const [burgId, entry] of Object.entries(runtime.surplusQueues ?? {})) visit(burgId, entry, "surplus");
};

const header = {
  header: true,
  file: input,
  watched: watched.map(marketId => ({
    marketId,
    burgs: burgs()
      .filter((burg: any) => burg?.i && !burg.removed && burg.market === marketId)
      .map((burg: any) => ({ i: burg.i, population: round(burg.population ?? 0), port: Boolean(burg.port) }))
  }))
};
writeFileSync(output, `${JSON.stringify(header)}\n`);

const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    sampleDay();
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  const end: Record<string, { stock: number; priceOverValue: number }> = {};
  for (const marketId of watched) {
    const market = getMarkets().find(m => m?.i === marketId);
    for (const [name, id] of [
      ["Nails", NAILS],
      ["Iron Ingot", INGOT]
    ] as const) {
      const row = market?.goods[id];
      const value = getGoods().find(g => g.i === id)!.value;
      end[`${marketId}:${name}`] = { stock: round(row?.stock ?? 0), priceOverValue: round((row?.price ?? 0) / value) };
    }
  }
  const roundAll = (record: Record<string | number, number>) =>
    Object.fromEntries(Object.entries(record).map(([k, v]) => [k, round(v)]));
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      days,
      end,
      low: roundAll(current.low),
      under3: current.under3,
      flows: Object.fromEntries(Object.entries(current.flows).map(([k, v]) => [k, roundAll(v)])),
      world: {
        nailsMade: roundAll(current.world.nailsMade),
        nailsArrived: roundAll(current.world.nailsArrived),
        ingotUsed: roundAll(current.world.ingotUsed)
      },
      yards: current.yards
    })}\n`
  );
  console.error(`[nails-wait] month ${month}`);
  current = newMonth();
}
setGoodFlowObserver(null);
