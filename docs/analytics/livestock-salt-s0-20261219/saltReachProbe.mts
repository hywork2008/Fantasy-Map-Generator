// Why some markets' herds get almost no salt (docs/plan/livestock-salt-shortage.md §8 の残ること2). Each month, for
// every market: its salt order this month (`saltOrderLimit`: need, ordered, filled, held back by the buyer's cash, the
// cash and credit it had), the salt stock and price, the livestock salt sold (`salt.livestockSale` units and money),
// the farms' purse, the livestock salt receivable and the salt payable; the states whose people live in it; and for
// each state its active saltworks, their output and what held them back (`monthlyLimitBags`), and the state ledger's
// imports and unmet bags.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getSaltworks, getStateSaltLedgers } from "../../../src/extensions/economy/context/industry";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getApi, getMarketCellColumn, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getRuralHouseholdWealth } from "../../../src/extensions/economy/generators/householdWealth";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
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
const salt = getGoods().find(good => good.name === "Salt");
if (!salt) throw new Error("No Salt");
let sales = new Map<number, [number, number]>();
setMarketGoodMoneyObserver(event => {
  if (event.goodId !== salt.i || event.channel !== "salt.livestockSale") return;
  const row = sales.get(event.marketId) ?? [0, 0];
  row[0] += event.units;
  row[1] += event.amount;
  sales.set(event.marketId, row);
});
const r2 = (v: number) => Math.round(v * 100) / 100;
const sumClaim = (v: unknown): number =>
  typeof v === "number" ? v : v && typeof v === "object" ? Object.values(v).reduce((t: number, x) => t + sumClaim(x), 0) : 0;
// The states whose land cells lie in each market, with their share of the market's people.
const world = getWorldContext();
const statesByMarket = new Map<number, Map<number, number>>();
const column = getMarketCellColumn();
for (const id of world.pack.cells.i) {
  if (world.pack.cells.h[id] < 20) continue;
  const byState = statesByMarket.get(column[id]) ?? new Map<number, number>();
  byState.set(world.pack.cells.state[id], (byState.get(world.pack.cells.state[id]) ?? 0) + (world.pack.cells.pop[id] ?? 0));
  statesByMarket.set(column[id], byState);
}
writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    statesByMarket: Object.fromEntries(
      [...statesByMarket].map(([m, s]) => [m, Object.fromEntries([...s].map(([st, p]) => [st, Math.round(p)]))])
    )
  })}\n`
);
for (let month = 1; month <= Number(length); month++) {
  sales = new Map();
  await advanceWorld(host, { months: 1 });
  const context = getApi().simulationContext as any;
  const markets = Object.fromEntries(
    getMarkets().map(m => {
      const row = m.goods[salt.i];
      const sold = sales.get(m.i) ?? [0, 0];
      return [
        m.i,
        {
          order: m.saltOrderLimit
            ? Object.fromEntries(Object.entries(m.saltOrderLimit).map(([k, v]) => [k, r2(v as number)]))
            : null,
          stock: r2(row?.stock ?? 0),
          price: Math.round((row?.price ?? 0) * 1e4) / 1e4,
          livestockBags: r2(sold[0]),
          livestockMoney: r2(sold[1]),
          ruralWealth: r2(getRuralHouseholdWealth(m)),
          livestockReceivable: r2(sumClaim(m.marketTreasury?.claims?.ruralSaltReceivable)),
          saltPayable: r2(sumClaim(m.marketTreasury?.claims?.salt)),
          cash: r2(m.marketTreasury?.balance ?? 0)
        }
      ];
    })
  );
  const works: Record<string, { active: number; output: number; limits: Record<string, number> }> = {};
  for (const w of getSaltworks()) {
    if (!w.active) continue;
    const t = (works[w.stateId] ??= { active: 0, output: 0, limits: {} });
    t.active++;
    t.output += w.monthlyOutputBags ?? 0;
    for (const [k, v] of Object.entries(w.monthlyLimitBags ?? {})) t.limits[k] = (t.limits[k] ?? 0) + (v as number);
  }
  const ledgers = Object.fromEntries(
    getStateSaltLedgers().map(l => [
      l.stateId,
      {
        output: r2(l.monthlyOutputBags ?? 0),
        imported: r2(l.monthlyImportedBags ?? 0),
        livestockDemand: r2(l.monthlyLivestockDemandBags ?? 0),
        livestockSupplied: r2(l.monthlyLivestockSuppliedBags ?? 0),
        unmetHousehold: r2(l.monthlyUnmetHouseholdBags ?? 0)
      }
    ])
  );
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      calendar: `${context?.currentYear}-${context?.currentMonth}`,
      markets,
      works: Object.fromEntries(
        Object.entries(works).map(([k, v]) => [
          k,
          { active: v.active, output: r2(v.output), limits: Object.fromEntries(Object.entries(v.limits).map(([a, b]) => [a, r2(b)])) }
        ])
      ),
      ledgers
    })}\n`
  );
  console.error(`[saltReach] month ${month}`);
}
process.exit(0);
