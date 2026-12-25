// Who books bar iron in and out of the markets, tonnes over the run by flow and caller (iron-production-japan.md §4).
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getCaravans, getExportStagingLots, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const ingot = getGoods().find(good => good.name === "Iron Ingot")!.i;
const total = (list: readonly any[], of: (x: any) => number) => list.reduce((sum, x) => sum + (of(x) || 0), 0);
/** Every tonne there is: on the shelves, waiting for a carrier, on the road, held at the furnaces. */
const held = () => ({
  stock: total(getMarkets(), m => m.goods[ingot]?.stock),
  staged: total(getExportStagingLots(), lot => (lot.goodId === ingot ? lot.units : 0)),
  onTheRoad: total(getCaravans(), c =>
    ["loading", "traveling", "travelling", "transit"].includes(c.state) || c.state !== "lost" && c.state !== "arrived" && c.state !== "completed"
      ? total(c.payload ?? [], item => (item.goodId === ingot ? item.units : 0))
      : 0
  ),
  atWorks: total(getSmelterOperations(), s => s.heldIngots?.[ingot])
});
process.stderr.write(`FLOW held at the start ${JSON.stringify(held())}\n`);
const flows: Record<string, number> = {};
setGoodFlowObserver(flow => {
  if (flow.goodId !== ingot) return;
  const callers = (new Error().stack ?? "").split("\n").slice(3, 7).map(line => line.trim().split(" ")[1]);
  const key = `${flow.direction}:${flow.category} ${callers.join(" < ")}`;
  flows[key] = (flows[key] ?? 0) + flow.units;
});
await advanceWorld(host, { months: Number(length) });
process.stderr.write(`FLOW held at the end ${JSON.stringify(held())}\n`);
for (const [key, units] of Object.entries(flows).sort((a, b) => b[1] - a[1])) process.stderr.write(`FLOW ${units.toFixed(1)}\t${key}\n`);
process.exit(0);
