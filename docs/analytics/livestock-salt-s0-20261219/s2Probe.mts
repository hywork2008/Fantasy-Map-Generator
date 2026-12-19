// S2 of docs/plan/livestock-salt-shortage.md: the herds' salt deficit and its effects on the model's own ledger. Each
// month, by market: the body need and deficit of salt (LivestockFeedLedger saltNeedKg / saltDeficitKg), the share of the
// salt reserve spent weighted by need, the carcass factor by species (getMarketSaltCarcassFactors), and the milk lost:
// the breeding dairy heads weighted by 1 − getSaltMilkFactor. The same deficit sums by species. World totals of milk output (getMilkOutput) as well.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getOrCreateFaunaStockTable, getOrCreateLivestockFeedTable } from "../../../src/extensions/economy/context/cellTables";
import { getApi, getMarketCellColumn, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getMilkOutput } from "../../../src/extensions/economy/generators/dairy";
import {
  getMarketSaltCarcassFactors,
  getSaltMilkFactor,
  getSaltReserveSpent
} from "../../../src/extensions/economy/generators/livestockSodium";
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
writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
const r1 = (v: number) => Math.round(v * 10) / 10;
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  const context = getApi().simulationContext as any;
  const feed = getOrCreateLivestockFeedTable() ?? {};
  const fauna = getOrCreateFaunaStockTable() ?? {};
  const column = getMarketCellColumn();
  const markets: Record<string, { need: number; deficit: number; spent: number; dairy: number; milkLost: number; milk: number }> = {};
  const species: Record<string, { need: number; deficit: number; spent: number }> = {};
  // Heads as saltBalanceProbe.mts counts them (young as half), by market and species, and the salt sales share.
  const heads: Record<string, Record<string, number>> = {};
  const culls: Record<string, number> = {};
  for (const id of getWorldContext().pack.cells.i) {
    const row = feed[id];
    const need = row?.saltNeedKg ?? 0;
    const m = (markets[column[id]] ??= { need: 0, deficit: 0, spent: 0, dairy: 0, milkLost: 0, milk: 0 });
    m.milk += getMilkOutput(id);
    for (const sp of ["Cattle", "Sheep", "Goats", "Horses", "Camels"]) {
      const c = fauna[`${id}:${sp}`];
      if (!c) continue;
      const h = Math.max(0, c.young) * 0.5 + Math.max(0, c.breeding) + Math.max(0, c.old);
      const byMarket = (heads[column[id]] ??= {});
      byMarket[sp] = (byMarket[sp] ?? 0) + h;
      culls[sp] = (culls[sp] ?? 0) + h * (row?.saltCullShare?.[sp] ?? 0);
    }
    for (const [sp, spNeed] of Object.entries(row?.saltNeedKg ?? {})) {
      const s = (species[sp] ??= { need: 0, deficit: 0, spent: 0 });
      s.need += spNeed;
      s.deficit += row?.saltDeficitKg?.[sp] ?? 0;
      s.spent += spNeed * getSaltReserveSpent(id, sp);
      m.need += spNeed;
      m.deficit += row?.saltDeficitKg?.[sp] ?? 0;
      m.spent += spNeed * getSaltReserveSpent(id, sp);
    }
    for (const sp of ["Cattle", "Sheep", "Goats"]) {
      const dairy = Math.max(0, fauna[`${id}:${sp}`]?.breeding ?? 0);
      if (!(dairy > 0)) continue;
      m.dairy += dairy;
      m.milkLost += dairy * (1 - getSaltMilkFactor(id, sp));
    }
  }
  const carcass = getMarketSaltCarcassFactors();
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      calendar: `${context?.currentYear}-${context?.currentMonth}`,
      species: Object.fromEntries(
        Object.entries(species).map(([k, v]) => [k, { need: r1(v.need), deficit: r1(v.deficit), spentShare: v.need > 0 ? Math.round((1e4 * v.spent) / v.need) / 1e4 : 0 }])
      ),
      heads: Object.fromEntries(Object.entries(heads).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([sp, h]) => [sp, Math.round(h)]))])),
      saltCullHeads: Object.fromEntries(Object.entries(culls).map(([k, v]) => [k, Math.round(v)])),
      markets: Object.fromEntries(
        Object.entries(markets).map(([k, m]) => [
          k,
          {
            need: r1(m.need),
            deficit: r1(m.deficit),
            spentShare: m.need > 0 ? Math.round((1e4 * m.spent) / m.need) / 1e4 : 0,
            milkLossShare: m.dairy > 0 ? Math.round((1e4 * m.milkLost) / m.dairy) / 1e4 : 0,
            milk: r1(m.milk),
            carcass: Object.fromEntries([...(carcass.get(Number(k)) ?? new Map())].map(([sp, f]) => [sp, Math.round(f * 1e4) / 1e4]))
          }
        ])
      )
    })}\n`
  );
  console.error(`[s2] month ${month}`);
}
process.exit(0);
