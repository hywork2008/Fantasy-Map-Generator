/**
 * Each market's treasury at a checkpoint: cash, what it owes its farms and other markets, what other
 * markets owe it, its average monthly farmgate buying and its grain price (grain-integration §9).
 *
 *   npx tsx docs/analytics/grain-integration-20261126/treasury.mts <checkpoint.fmg>
 */
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getAverageMonthlyFarmgateCost } from "../../../src/extensions/economy/generators/merchantTradeCapital";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const staple = getGoods().find(g => g.tags?.includes("stapleFood"))!;
const r = (n: number | undefined) => Math.round(n ?? 0);
const credits = new Map<number, number>();
for (const m of getMarkets())
  for (const [k, v] of Object.entries(m?.marketTreasury?.tradePayables ?? {}))
    credits.set(Number(k), (credits.get(Number(k)) ?? 0) + v);
console.log("market price cash ruralGrainOwed hayOwed goodsOwed tradeOwed owedToIt workingCapital farmgate/mo");
for (const m of getMarkets()) {
  const t = m?.marketTreasury;
  if (!m?.i || !t) continue;
  const owed = Object.values(t.tradePayables ?? {}).reduce((s, v) => s + v, 0);
  console.log(
    [m.i, m.goods?.[staple.i]?.price?.toFixed(2), r(t.balance), r(t.ruralGrainPayable), r(t.ruralHayPayable), r(t.ruralGoodsPayable), r(owed), r(credits.get(m.i)), r(t.tradeWorkingCapital), r(getAverageMonthlyFarmgateCost(t))].join(" ")
  );
}
process.exit(0);
