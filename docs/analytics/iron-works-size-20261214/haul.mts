// The carting and fuel of the iron works of a map as loaded (docs/plan/iron-distribution.md §5 J-1.6 step 2): for
// each iron mine, its haulage to its town and that carting over the ore's base price; for each iron smelter's market,
// its Wood and Charcoal stock and price. Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { getMarketPriceLevel } from "../../../src/extensions/economy/generators/currencySufficiency";
import { getMineHaulageKm, getMineHaulagePerUnit } from "../../../src/extensions/economy/generators/mineOperations";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
const bytes = readFileSync(process.argv[2]);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings };
const good = (name: string) => getGoods().find(g => g.name === name)!;
const [ore, wood, charcoal] = [good("Iron Ore"), good("Wood"), good("Charcoal")];
const deposits = new Map(getMineralDeposits().map(d => [d.i, d]));
const markets = new Map(getMarkets().filter(Boolean).map(m => [m!.i, m!]));
const r = (v: number) => Math.round(v * 100) / 100;
for (const mine of getMineOperations()) {
  const deposit = deposits.get(mine.depositId);
  const iron = deposit?.yields.find(y => y.commodity === "iron");
  if (!mine.active || !deposit || !iron) continue;
  const market = markets.get(mine.marketId);
  const km = getMineHaulageKm(mine, deposit);
  const base = ore.value * (market ? getMarketPriceLevel(market) : 1);
  const smelter = getSmelterOperations().find(s => s.depositId === deposit.i);
  const row = (g: typeof ore) => [r(market?.goods[g.i]?.stock ?? 0), r((market?.goods[g.i]?.price ?? 0) / (g.value || 1))];
  console.log(JSON.stringify({ dep: deposit.i, ironYr: iron.annualCapacityTons, market: mine.marketId, burg: mine.burgId,
    km: r(km), haulOverBase: r(getMineHaulagePerUnit(ore, km) / base), smelterFuel: smelter?.fuelAccess,
    wood: row(wood), charcoal: row(charcoal), ore: row(ore) }));
}
