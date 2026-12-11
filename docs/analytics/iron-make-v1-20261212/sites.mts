// The iron works of a map as loaded (docs/plan/iron-supply.md §26): for every active smelter on an iron deposit, its
// annual ore capacity and the factors of its processing (`getProcessingFactor()`: water power, fuel access,
// technology, crew), so the furnaces' month of ore can be split by what holds it under the deposits' capacity.
// One map a process (a process holds one simulation host). Usage (repo root): npx tsx <this> <map.fmg> > sites-<seed>.json
import { readFileSync } from "node:fs";
import {
  getMineOperations,
  getMineralDeposits,
  getSmelterOperations
} from "../../../src/extensions/economy/context/industry";
import { getSmelterRequiredWorkers } from "../../../src/extensions/economy/generators/smelterOperations";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const out: Record<string, unknown> = {};
const input = process.argv[2];
{
  const host = createNodeSimulationHost();
  const bytes = readFileSync(input);
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const deposits = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
  const ironCapacity = (depositId: number) =>
    deposits.get(depositId)?.yields.find(entry => entry.commodity === "iron")?.annualCapacityTons ?? 0;
  const smelters = getSmelterOperations()
    .filter(smelter => smelter.active && ironCapacity(smelter.depositId) > 0)
    .map(smelter => ({
      smelter: smelter.i,
      market: smelter.marketId,
      ironOreTonsYear: round(ironCapacity(smelter.depositId), 1),
      allOreTonsYear: round(smelter.annualCapacityTons, 1),
      waterPower: smelter.waterPower,
      fuelAccess: smelter.fuelAccess,
      technology: round(smelter.technology),
      crew: round(Math.min(1, smelter.workers / getSmelterRequiredWorkers(smelter)))
    }));
  const mines = getMineOperations()
    .filter(mine => mine.active && ironCapacity(mine.depositId) > 0)
    .map(mine => ({ mine: mine.i, market: mine.marketId, ironOreTonsYear: round(ironCapacity(mine.depositId), 1) }));
  out[input.match(/world-(\d+)/)?.[1] ?? input] = { smelters, mines };
}
console.log(JSON.stringify(out, null, 1));
