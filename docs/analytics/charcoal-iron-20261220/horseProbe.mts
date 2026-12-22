// The farm budget's horseshoes and harness (horseIronwareBudget.ts getHorseMarketsByState): each month, summed over
// the markets, the lots the grown horses wear out (needed), the lots the budget buys (affordable) and their money,
// and the median market price; with the states' treasuries. docs/analytics/charcoal-iron-20261220.md §6.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getHorseMarketsByState } from "../../../src/extensions/economy/generators/horseIronwareBudget";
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
const names = new Map(getGoods().map(g => [g.i, g.name]));
const r2 = (v: number) => Math.round(v * 100) / 100;
writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  const byGood: Record<string, { needed: number; affordable: number; money: number; prices: number[] }> = {};
  let horses = 0;
  for (const entries of getHorseMarketsByState().values())
    for (const entry of entries) {
      horses += entry.horses;
      for (const order of entry.orders) {
        const row = (byGood[names.get(order.goodId) ?? String(order.goodId)] ??= { needed: 0, affordable: 0, money: 0, prices: [] });
        row.needed += order.needed;
        row.affordable += order.affordable;
        row.money += order.affordable * order.price;
        row.prices.push(order.price);
      }
    }
  const states = (getWorldContext().pack.states ?? []).filter((s: any) => s?.i && !s.removed);
  const treasury = states.reduce((t: number, s: any) => t + Math.max(0, s.treasury ?? 0), 0);
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      horses: Math.round(horses),
      treasury: Math.round(treasury),
      goods: Object.fromEntries(
        Object.entries(byGood).map(([k, v]) => {
          const p = v.prices.sort((a, b) => a - b);
          return [k, { needed: r2(v.needed), affordable: r2(v.affordable), money: r2(v.money), price: r2(p[p.length >> 1] ?? 0) }];
        })
      )
    })}\n`
  );
}
process.exit(0);
