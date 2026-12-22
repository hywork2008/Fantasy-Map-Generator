// Stone and Brick each market's builders need a year (getAnnualMasonryNeedByMarket) against the quarries, the Clay in
// the market and the Clay offered by the farms, after a few months. Usage (repo root): npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getConstructionOperations, getQuarryOperations } from "../../../src/extensions/economy/context/industry";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getAnnualMasonryNeedByMarket } from "../../../src/extensions/economy/generators/constructionEmployment";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const id = (name: string) => getGoods().find(g => g.name === name)!.i;
const [stone, brick, clay] = [id("Stone"), id("Brick"), id("Clay")];
const months = Number(length);
let flows = new Map<string, number>();
setGoodFlowObserver(f => {
  if (f.goodId !== stone && f.goodId !== brick && f.goodId !== clay) return;
  const key = `${f.marketId}|${f.goodId}|${f.direction}|${f.category}`;
  flows.set(key, (flows.get(key) ?? 0) + f.units);
});
for (let m = 1; m <= months; m++) {
  flows = new Map();
  await advanceWorld(host, { months: 1 });
}
const f = (market: number, good: number, tail: string) => flows.get(`${market}|${good}|${tail}`) ?? 0;
const needs = getAnnualMasonryNeedByMarket();
const { pack } = getWorldContext();
const rate = Number((getWorldContext() as any).populationRate ?? 1000);
const people = new Map<number, number>();
for (const op of getConstructionOperations())
  people.set(op.marketId, (people.get(op.marketId) ?? 0) + (pack.burgs[op.burgId]?.population ?? 0) * rate);
const quarryMarkets = new Set(getQuarryOperations().filter(q => q.active).map(q => q.marketId));
const r = (v: number) => Math.round(v * 100) / 100;
const rows = getMarkets().map(m => {
  const need = needs.get(m.i) ?? { stoneTonnes: 0, brickWains: 0 };
  return {
    market: m.i,
    quarry: quarryMarkets.has(m.i),
    people: Math.round(people.get(m.i) ?? 0),
    stoneNeedMonth: r(need.stoneTonnes / 12),
    stoneUsed: r(f(m.i, stone, "sink|construction")),
    stoneCut: r(f(m.i, stone, "source|mineSupply")),
    stoneStock: r(m.goods[stone]?.stock ?? 0),
    stonePrice: m.goods[stone]?.price,
    quarryCrew: r(getQuarryOperations().filter(q => q.active && q.marketId === m.i).reduce((s, q) => s + q.quarryWorkers, 0)),
    brickNeedMonth: r(need.brickWains / 12),
    brickMade: r(f(m.i, brick, "source|burgCraft")),
    brickUsed: r(f(m.i, brick, "sink|construction")),
    brickStock: r(m.goods[brick]?.stock ?? 0),
    brickPrice: m.goods[brick]?.price,
    clayBought: r(f(m.i, clay, "source|ruralHarvest")),
    clayUnsold: r(m.unsoldRuralGoods?.[clay] ?? 0),
    clayStock: r(m.goods[clay]?.stock ?? 0),
    clayPrice: m.goods[clay]?.price,
    clayDug: r((m as any).clayPits?.lots ?? 0),
    clayCapacity: r((m as any).clayPits?.capacityLots ?? 0)
  };
});
console.table(rows);
const total = (key: keyof (typeof rows)[number]) => r(rows.reduce((s, row) => s + Number(row[key] ?? 0), 0));
console.log(input.split("/").pop(), "month", months, Object.fromEntries(
  (["people", "stoneNeedMonth", "stoneUsed", "stoneCut", "stoneStock", "quarryCrew", "brickNeedMonth", "brickMade", "brickUsed", "brickStock", "clayBought", "clayUnsold", "clayStock", "clayDug", "clayCapacity"] as const).map(k => [k, total(k)])
), "quarry-market people", r(rows.filter(x => x.quarry).reduce((s, x) => s + x.people, 0) / total("people")));
process.exit(0);
