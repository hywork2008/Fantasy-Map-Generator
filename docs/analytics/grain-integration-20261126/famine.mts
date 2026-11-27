/**
 * Famine deaths by State over the kept history, and each State's markets with their granary,
 * grain price and food-stress quarters, at a checkpoint (grain-integration-20261126.md §11).
 *
 *   npx tsx docs/analytics/grain-integration-20261126/famine.mts <checkpoint.fmg>
 */
import { readFileSync } from "node:fs";
import { simulationContext } from "../../../src/context/simulationContext";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const byState: Record<string, number> = {};
for (const bucket of simulationContext.populationLoss.history)
  for (const [s, t] of Object.entries(bucket.byState)) byState[s] = (byState[s] ?? 0) + ((t as { famine?: number }).famine ?? 0);
const { pack } = getWorldContext();
const staple = getGoods().find(g => g.tags?.includes("stapleFood"))!;
const markets: Record<string, string[]> = {};
for (const m of getMarkets()) {
  if (!m?.i || !m.foodLedger) continue;
  const s = String(pack.burgs[m.centerBurgId]?.state ?? 0);
  const l = m.foodLedger;
  const stock = l.foodStockAge0 + l.foodStockAge1 + l.foodStockAge2 + (l.foodStockAge3 ?? 0);
  (markets[s] ??= []).push(
    `${m.i}(p${m.goods?.[staple.i]?.price?.toFixed(2)} s${Math.round(stock)} rq${l.ruralFoodStressQuarters} uq${l.urbanFoodStressQuarters} rc${Math.round(l.ruralHouseholdWealth ?? 0)})`
  );
}
for (const [s, f] of Object.entries(byState).sort((a, b) => b[1] - a[1]))
  if (f > 0) console.log(s, Math.round(f), pack.states?.[Number(s)]?.droughtStage ?? "", (markets[s] ?? []).join(" "));
process.exit(0);
