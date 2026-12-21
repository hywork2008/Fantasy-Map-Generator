// Each copper-bearing deposit on a saved map: district type, primary, copper capacity, accessibility, State,
// market, discovered, and the mine on it (docs/analytics/copper-deposits-20261221.md §3).
// Usage (repo root): npx tsx <this> <map.fmg> [<map.fmg> ...]
import { readFileSync } from "node:fs";
import { getMarketCellColumn } from "../../../src/extensions/economy/context/cellTables";
import {
  getMineOperations,
  getMineralDeposits,
  getWorldContext
} from "../../../src/extensions/economy/economyContext";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const metal = process.env.METAL ?? "copper";
const host = createNodeSimulationHost();
for (const input of process.argv.slice(2)) {
  const bytes = readFileSync(input);
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const cells = getWorldContext().pack.cells;
  const market = getMarketCellColumn();
  const mines = new Map(getMineOperations().map(m => [m.depositId, m]));
  console.log(input.split("/").pop());
  for (const d of getMineralDeposits()) {
    const y = d.yields.find(entry => entry.commodity === metal);
    if (!y) continue;
    const mine = mines.get(d.i);
    console.log(
      `  #${d.i} ${d.type.padEnd(18)} primary=${d.primaryCommodity.padEnd(10)} cap=${y.annualCapacityTons} acc=${d.accessibility.toFixed(2)} state=${cells.state?.[d.cell] ?? 0} market=${market[d.cell] ?? 0} disc=${d.discovered} mine=${mine ? `${mine.active ? "on" : "off"} out=${Math.round(mine.annualOutputTons[metal as "copper"] ?? 0)} workers=${mine.workers}` : "-"}`
    );
  }
}
