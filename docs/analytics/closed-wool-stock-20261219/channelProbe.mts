// Which step and stock channel puts wool into one market's stock (docs/plan/labor-per-good.md §10.22). Each month,
// the market's wool stock change by tick step and stock channel (`postStock`/`setStock`), read by comparing the row
// after every posted move. Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <marketId>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setStockLedger } from "../../../src/extensions/economy/generators/stockMoves";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length, marketArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const wool = getGoods().find(good => good.name === "Wool")!;
const marketId = Number(marketArg);
const row = () => getMarkets().find(m => m.i === marketId)?.goods[wool.i];
const steps: string[] = [];
setTickStepObserver({ enter: label => void steps.push(label), exit: () => void steps.pop() });
let last = row()?.stock ?? 0;
let moves = new Map<string, number>();
setStockLedger({
  post(goodId, channel) {
    if (goodId !== wool.i) return;
    const now = row()?.stock ?? 0;
    if (Math.abs(now - last) > 1e-9) {
      const key = `${steps[steps.length - 1] ?? "-"}|${channel}`;
      moves.set(key, (moves.get(key) ?? 0) + (now - last));
      last = now;
    }
  }
});
writeFileSync(output, `${JSON.stringify({ header: true, file: input, marketId })}\n`);
for (let month = 1; month <= Number(length); month++) {
  moves = new Map();
  last = row()?.stock ?? 0;
  await advanceWorld(host, { months: 1 });
  const unseen = (row()?.stock ?? 0) - last;
  appendFileSync(output, `${JSON.stringify({ month, stock: row()?.stock, unseen, moves: Object.fromEntries([...moves].map(([k, v]) => [k, Math.round(v * 1000) / 1000])) })}\n`);
  console.error(`[channel] month ${month}`);
}
process.exit(0);
