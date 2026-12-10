// The goods in WATCH (env, comma-separated; default Charcoal,Wood) month by month: what each production stage made
// and what stopped it (production diagnostics), the grown horses and the state's monthly horse-good requests, and the
// market stocks of the goods and of Iron Ingot (docs/plan/arms-stockpile.md §9.5; A1's smithDiag.mts with WATCH).
// Usage (repo root): [WATCH=...] npx tsx <this> <map.fmg> <out.json> [months=5] [skipMonths=2] [harnessLifetimeYears]
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getHarnessAnnualLotsPerHorse } from "../../../src/extensions/economy/generators/armsStockpile";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getGrownHorsesByMarket, HORSESHOE_LOTS_PER_HORSE } from "../../../src/extensions/economy/generators/horseshoeDemand";
import { getUrbanCraftCapacityRecords } from "../../../src/extensions/economy/generators/urbanCraftCapacity";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "5", skip = "2", harnessYears] = process.argv.slice(2);
const months = Number(length);
const skipMonths = Number(skip);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...(harnessYears ? { harnessLifetimeYears: Number(harnessYears) } : {}) });

const WATCH = (process.env.WATCH ?? "Charcoal,Wood").split(",");
const byName = (name: string) => getGoods().find(g => g.name === name)!;
const nameOf = (id: number | null) => getGoods().find(g => g.i === id)?.name ?? `#${id}`;
let recording = false;
const flows: Record<string, Record<string, number>> = {};
setGoodFlowObserver(flow => {
  if (!recording) return;
  const name = nameOf(flow.goodId);
  if (!WATCH.includes(name)) return;
  const key = `${flow.direction}|${flow.category}`;
  const row = (flows[name] ??= {});
  row[key] = (row[key] ?? 0) + flow.units;
});

type Tally = { outputLots: number; laborPoints: number; constraints: Record<string, number> };
const stages: Record<string, Record<string, Tally>> = {};
const monthly: unknown[] = [];
const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  recording = month > skipMonths;
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  console.error(`[smith-diag] month ${month}`);
  if (!recording) continue;
  // Production diagnostics of the month just settled, by good and stage.
  for (const record of getUrbanCraftCapacityRecords()) {
    for (const row of (record as any).productionDiagnostics?.rows ?? []) {
      const name = nameOf(row.goodId);
      if (!WATCH.includes(name)) continue;
      const tally = ((stages[name] ??= {})[row.stage] ??= { outputLots: 0, laborPoints: 0, constraints: {} });
      tally.outputLots += row.outputLots ?? 0;
      tally.laborPoints += row.laborPoints ?? 0;
      const reason = row.constraints.join("+") || "ok";
      tally.constraints[reason] = (tally.constraints[reason] ?? 0) + row.count;
    }
  }
  const horses = [...getGrownHorsesByMarket().values()].reduce((a, b) => a + b, 0);
  const stock = (name: string) => getMarkets().reduce((sum, m) => sum + (m.goods[byName(name).i]?.stock ?? 0), 0);
  const emptyIngot = getMarkets().filter(m => (m.goods[byName("Iron Ingot").i]?.stock ?? 0) < 0.5).length;
  monthly.push({
    month,
    grownHorses: Math.round(horses),
    horseshoeRequestLots: Math.round(((horses * HORSESHOE_LOTS_PER_HORSE) / 12) * 10) / 10,
    harnessRequestLots: Math.round(((horses * getHarnessAnnualLotsPerHorse()) / 12) * 10) / 10,
    stock: Object.fromEntries(["Iron Ingot", ...WATCH].map(n => [n, Math.round(stock(n))])),
    marketsWithoutIngot: emptyIngot
  });
}
setGoodFlowObserver(null);
const recorded = months - skipMonths;
const per = (v: number) => Math.round((v / recorded) * 100) / 100;
writeFileSync(
  output,
  JSON.stringify(
    {
      file: input,
      harnessLifetimeYears: getMarketSettings().harnessLifetimeYears,
      recordedMonths: recorded,
      monthly,
      flowsPerMonth: Object.fromEntries(
        Object.entries(flows).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([c, u]) => [c, per(u)]))])
      ),
      productionPerMonth: Object.fromEntries(
        Object.entries(stages).map(([good, byStage]) => [
          good,
          Object.fromEntries(
            Object.entries(byStage).map(([stage, t]) => [
              stage,
              {
                outputLots: per(t.outputLots),
                laborPoints: Math.round((t.laborPoints / recorded) * 1000) / 1000,
                constraints: Object.fromEntries(Object.entries(t.constraints).map(([c, n]) => [c, per(n)]))
              }
            ])
          )
        ])
      )
    },
    null,
    1
  )
);
