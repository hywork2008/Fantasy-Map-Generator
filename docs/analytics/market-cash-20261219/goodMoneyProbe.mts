// What the markets pay and receive for each good (docs/plan/labor-per-good.md §10.28). Each month, over the whole map:
// - every per-good money event (`setMarketGoodMoneyObserver`), by good and channel, as [money, units]; goods the
//   households took for nothing (`household.freeTake`) also valued at the market's price at the take (`freeWorth`);
// - every market account posting by channel (`addMoneyLedger`), for the channels of one good (salt, hay, mines);
// - at the month's end, the markets' stock worth by good (stock × the market's price), cash and claims by kind;
// - and (§10.29) the farm families' purses, the town treasuries, the towns' and countryside's people, and each
//   household good's unmet demand and household consumption so far (`foodProcessingLedger`, cumulative).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getApi } from "../../../src/extensions/economy/economyContext";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { getRuralHouseholdWealth } from "../../../src/extensions/economy/generators/householdWealth";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { getMarketRuralPopulation } from "../../../src/extensions/economy/generators/marketPopulation";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const names = new Map(getGoods().map(good => [good.i, good.name]));
const nameOf = (goodId: number | undefined) => (goodId === undefined ? "?" : (names.get(goodId) ?? String(goodId)));
let goods = new Map<string, [number, number]>();
let freeWorth = new Map<string, number>();
let channels = new Map<string, number>();
setMarketGoodMoneyObserver(event => {
  const key = `${nameOf(event.goodId)}|${event.channel}`;
  const row = goods.get(key) ?? [0, 0];
  row[0] += event.amount;
  row[1] += event.units;
  goods.set(key, row);
  if (event.channel === "household.freeTake" && event.goodId !== undefined) {
    const price = getMarkets().find(m => m.i === event.marketId)?.goods[event.goodId]?.price ?? 0;
    const name = nameOf(event.goodId);
    freeWorth.set(name, (freeWorth.get(name) ?? 0) + event.units * Math.max(0, price));
  }
});
addMoneyLedger({
  post(kind, channel, delta) {
    if (kind !== "market") return;
    channels.set(channel, (channels.get(channel) ?? 0) + delta);
  }
});
const snapshot = () => {
  const worth: Record<string, number> = {};
  const claims: Record<string, number> = {};
  let cash = 0;
  for (const m of getMarkets()) {
    cash += m.marketTreasury?.balance ?? 0;
    for (const [kind, value] of Object.entries(m.marketTreasury?.claims ?? {})) {
      const total = (v: unknown): number =>
        typeof v === "number"
          ? v
          : Array.isArray(v)
            ? (v[1] ?? 0)
            : v && typeof v === "object"
              ? Object.values(v).reduce((t: number, x) => t + total(x), 0)
              : 0;
      claims[kind] = Math.round((claims[kind] ?? 0) + total(value));
    }
    for (const [goodId, row] of Object.entries(m.goods)) {
      const value = Math.max(0, row.stock ?? 0) * Math.max(0, row.price ?? 0);
      if (value > 0) worth[nameOf(Number(goodId))] = (worth[nameOf(Number(goodId))] ?? 0) + value;
    }
  }
  for (const key of Object.keys(worth)) worth[key] = Math.round(worth[key]);
  const world = getWorldContext();
  let ruralWealth = 0;
  let ruralPeople = 0;
  const unmet: Record<string, number> = {};
  const eaten: Record<string, number> = {};
  for (const m of getMarkets()) {
    ruralWealth += getRuralHouseholdWealth(m);
    ruralPeople += getMarketRuralPopulation(world, m.i);
    for (const [name, ledger] of Object.entries((m.foodProcessingLedger ?? {}) as Record<string, any>)) {
      unmet[name] = (unmet[name] ?? 0) + (ledger?.unmetDemand ?? 0);
      eaten[name] = (eaten[name] ?? 0) + (ledger?.householdConsumption ?? 0);
    }
  }
  let townTreasury = 0;
  let townPeople = 0;
  for (const burg of world.pack.burgs) {
    if (!burg?.i || burg.removed) continue;
    townTreasury += burg.treasury ?? 0;
    townPeople += (burg.population ?? 0) * Math.max(1, world.populationRate || 1) * (world.urbanization ?? 1);
  }
  const r2 = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  return {
    cash: Math.round(cash),
    claims,
    stockWorth: worth,
    extras: {
      ruralWealth: Math.round(ruralWealth),
      townTreasury: Math.round(townTreasury),
      ruralPeople: Math.round(ruralPeople),
      townPeople: Math.round(townPeople),
      unmet: r2(unmet),
      eaten: r2(eaten)
    }
  };
};
const round = (map: Map<string, number>) => Object.fromEntries([...map].map(([k, v]) => [k, Math.round(v)]));
writeFileSync(output, `${JSON.stringify({ header: true, file: input, ...snapshot() })}\n`);
for (let month = 1; month <= Number(length); month++) {
  goods = new Map();
  freeWorth = new Map();
  channels = new Map();
  await advanceWorld(host, { months: 1 });
  const context = getApi().simulationContext as any;
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      calendar: `${context?.currentYear}-${context?.currentMonth}`,
      ...snapshot(),
      goods: Object.fromEntries([...goods].map(([k, [a, u]]) => [k, [Math.round(a), Math.round(u * 100) / 100]])),
      freeWorth: round(freeWorth),
      channels: round(channels)
    })}\n`
  );
  console.error(`[goodMoney] month ${month}`);
}
process.exit(0);
