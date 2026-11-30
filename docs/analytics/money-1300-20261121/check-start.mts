/**
 * Start-money check (docs/analytics/money-1300-20261121.md §7): loads a map, sets the generation option
 * `startMoneyScale` and runs `settleStartMoney` as a new map's generation does at its end, then advances one
 * month and prints the money held.
 *   FMG_START_MONEY=2 npx tsx docs/analytics/money-1300-20261121/check-start.mts <map.fmg>
 */
import { readFileSync } from "node:fs";
import { createMoneyFlowRecorder } from "../../../scripts/lib/observeViews.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { settleStartMoney } from "../../../src/extensions/economy/generators/startMoney";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const recorder = createMoneyFlowRecorder(() => host.world);
const held = () =>
  Math.round(Object.entries(recorder.totals()).reduce((sum, [k, v]) => (k === "marketPayable" ? sum : sum + v), 0));
const loaded = held();
getWorldContext().options.startMoneyScale = Number(process.env.FMG_START_MONEY ?? 1);
settleStartMoney();
const settled = held();
await advanceWorld(host, { months: 1 });
console.log(JSON.stringify({ loaded, settled, month1: held() }));
