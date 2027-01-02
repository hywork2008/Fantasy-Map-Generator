// The Tools each market's farms and town ask, get and what holds them back (docs/plan/tools-iron-japan.md §4), a row a
// market over the last 12 months. Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setTownToolsPurchaseObserver } from "../../../src/extensions/economy/generators/townToolStock";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const id = (name: string) => getGoods().find(good => good.name === name)!.i;
const [tools, ingot] = [id("Tools"), id("Iron Ingot")];
const rows = new Map<number, Record<string, number>>();
let on = false;
const add = (market: number, key: string, value: number) => {
  if (!on) return;
  const row = rows.get(market) ?? rows.set(market, {}).get(market)!;
  row[key] = (row[key] ?? 0) + (value || 0);
};
// Tonnes: a set of Tools is half a tonne.
setTownToolsPurchaseObserver((p: any) => {
  add(p.marketId, "townAsked", p.asked / 2);
  add(p.marketId, "townGot", p.bought / 2);
  add(p.marketId, "farmAsked", p.farmAsked / 2);
  add(p.marketId, "monthsShortOfStock", p.stock < p.asked + p.farmAsked - 1e-6 ? 1 : 0);
});
setGoodFlowObserver(flow => {
  if (flow.goodId !== tools || !flow.marketId) return;
  if (flow.category === "householdFood") add(flow.marketId, "farmGot", flow.units / 2);
  if (flow.category === "burgCraft") add(flow.marketId, "made", flow.units / 2);
  if (flow.category === "importArrival") add(flow.marketId, "in", flow.units / 2);
  if (flow.category === "exportDeparture") add(flow.marketId, "out", flow.units / 2);
});
for (let month = 1; month <= Number(length); month++) {
  on = month > Number(length) - 12;
  await advanceWorld(host, { months: 1 });
  for (const market of getMarkets()) {
    add(market.i, "toolsPrice", (market.goods[tools]?.price ?? 0) / 12);
    add(market.i, "ingotPrice", (market.goods[ingot]?.price ?? 0) / 12);
    add(market.i, "ingotStock", (market.goods[ingot]?.stock ?? 0) / 12);
    add(market.i, "monthsNoIngot", (market.goods[ingot]?.stock ?? 0) < 1 ? 1 : 0);
  }
}
for (const [i, row] of rows) {
  const centre = getMarkets().find(m => m.i === i)?.centerBurgId ?? 0;
  process.stderr.write(`TOOLS ${(getWorldContext() as any).pack.burgs[centre]?.name} ${JSON.stringify(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Math.round(v * 10) / 10])))}\n`);
}
process.exit(0);
