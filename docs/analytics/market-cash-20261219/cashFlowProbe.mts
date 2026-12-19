// Where the markets' cash goes (docs/plan/labor-per-good.md §10.27): each month, the change of every market account
// (`market`), the houses' capital (`tradeCapital`) and escrow (`tradeEscrow`) by posting channel, summed over the map,
// and at the month's end every market's cash and what it owes or is owed (`claims`, all kinds), and the houses'
// capital and locked capital; also the market stocks' worth at the market's own price, by good over the map
// (`stockWorth`). Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getApi } from "../../../src/extensions/economy/economyContext";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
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
const KINDS = new Set(["market", "tradeCapital", "tradeEscrow"]);
let flows = new Map<string, number>();
addMoneyLedger({
  post(kind, channel, delta) {
    if (!KINDS.has(kind)) return;
    const key = `${kind}|${channel}`;
    flows.set(key, (flows.get(key) ?? 0) + delta);
  }
});
const r = (v: number | undefined) => (v === undefined ? undefined : Math.round(v * 100) / 100);
const total = (value: unknown): number => {
  if (typeof value === "number") return value;
  if (Array.isArray(value)) return typeof value[1] === "number" ? value[1] : 0;
  if (value && typeof value === "object") return Object.values(value).reduce((t: number, v) => t + total(v), 0);
  return 0;
};
writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= Number(length); month++) {
  flows = new Map();
  await advanceWorld(host, { months: 1 });
  const context = getApi().simulationContext as any;
  const markets = getMarkets().map(m => {
    const t = m.marketTreasury;
    const claims = Object.fromEntries(Object.entries(t?.claims ?? {}).map(([k, v]) => [k, r(total(v))]));
    return {
      i: m.i,
      cash: r(t?.balance),
      capital: r(t?.tradeWorkingCapital),
      locked: r(t?.tradeCapitalLocked),
      escrow: r(t?.tradeEscrow),
      claims
    };
  });
  const names = new Map(getGoods().map(good => [good.i, good.name]));
  const stockWorth: Record<string, number> = {};
  for (const m of getMarkets())
    for (const [goodId, row] of Object.entries(m.goods)) {
      const worth = Math.max(0, row.stock ?? 0) * Math.max(0, row.price ?? 0);
      if (!(worth > 0)) continue;
      const name = names.get(Number(goodId)) ?? goodId;
      stockWorth[name] = (stockWorth[name] ?? 0) + worth;
    }
  for (const key of Object.keys(stockWorth)) stockWorth[key] = Math.round(stockWorth[key]);
  appendFileSync(
    output,
    `${JSON.stringify({ month, calendar: `${context?.currentYear}-${context?.currentMonth}`, stockWorth, flows: Object.fromEntries([...flows].map(([k, v]) => [k, Math.round(v)])), markets })}\n`
  );
  console.error(`[cash] month ${month}`);
}
process.exit(0);
