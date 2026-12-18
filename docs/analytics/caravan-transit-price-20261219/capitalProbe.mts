// The houses' working capital (`tradeCapital`) and locked capital, by posting channel, monthly over the whole map: what
// the capital gains and loses besides cargo sales (docs/plan/labor-per-good.md §10.26). Also the markets' cash and the
// trade debts importers owe the houses (`claims.trade`) at each month's end.
// Usage (repo root of the tree to measure): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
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
let flows = new Map<string, number>();
addMoneyLedger({
  post(kind, channel, delta) {
    if (!String(kind).startsWith("trade")) return;
    const key = `${kind}|${channel}`;
    flows.set(key, (flows.get(key) ?? 0) + delta);
  }
});
const sum = (key: "balance" | "tradeWorkingCapital" | "tradeCapitalLocked") =>
  Math.round(getMarkets().reduce((t, m) => t + (m.marketTreasury?.[key] ?? 0), 0));
const owed = () =>
  Math.round(
    getMarkets().reduce(
      (t, m) => t + Object.values(m.marketTreasury?.claims?.trade ?? {}).reduce((a, v) => a + (v ?? 0), 0),
      0
    )
  );
writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= Number(length); month++) {
  flows = new Map();
  await advanceWorld(host, { months: 1 });
  const rounded = Object.fromEntries([...flows].map(([k, v]) => [k, Math.round(v)]));
  appendFileSync(
    output,
    `${JSON.stringify({ month, cash: sum("balance"), capital: sum("tradeWorkingCapital"), locked: sum("tradeCapitalLocked"), owed: owed(), flows: rounded })}\n`
  );
  console.error(`[capital] month ${month}`);
}
process.exit(0);
