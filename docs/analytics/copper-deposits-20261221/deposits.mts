// Deposits, mines and furnaces of each metal on a saved map (docs/analytics/copper-deposits-20261221.md):
// per commodity the deposits that carry it (as primary / as secondary), their reserve and annual capacity
// by district type, and the mines and furnaces standing on them. No months are run.
// Usage (repo root): npx tsx <this> <map.fmg> [<map.fmg> ...] > out.json
import { readFileSync } from "node:fs";
import {
  getMineOperations,
  getMineralDeposits,
  getSmelterOperations,
  getWorldContext
} from "../../../src/extensions/economy/economyContext";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const METALS = ["iron", "copper", "tin", "lead", "silver", "gold"];
const result: Record<string, unknown> = {};
const host = createNodeSimulationHost();
for (const input of process.argv.slice(2)) {
  const bytes = readFileSync(input);
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const deposits = getMineralDeposits();
  const mines = getMineOperations();
  const smelters = getSmelterOperations();
  const byDeposit = new Map(deposits.map(d => [d.i, d]));
  const perMetal: Record<string, unknown> = {};
  for (const metal of METALS) {
    const rows: Record<string, { n: number; primary: number; reserve: number; capacity: number }> = {};
    let reserve = 0;
    let capacity = 0;
    for (const d of deposits) {
      const y = d.yields.find(entry => entry.commodity === metal);
      if (!y) continue;
      const row = (rows[d.type] ??= { n: 0, primary: 0, reserve: 0, capacity: 0 });
      row.n += 1;
      if (d.primaryCommodity === metal) row.primary += 1;
      row.reserve += y.reserveTons;
      row.capacity += y.annualCapacityTons;
      reserve += y.reserveTons;
      capacity += y.annualCapacityTons;
    }
    const carries = (depositId: number) => byDeposit.get(depositId)?.yields.some(y => y.commodity === metal);
    const minesOn = mines.filter(m => carries(m.depositId));
    const smeltersOn = smelters.filter(s => carries(s.depositId));
    perMetal[metal] = {
      deposits: Object.values(rows).reduce((sum, row) => sum + row.n, 0),
      reserve: Math.round(reserve),
      capacity: Math.round(capacity),
      byType: rows,
      mines: minesOn.length,
      activeMines: minesOn.filter(m => m.active).length,
      minesOutput: Math.round(minesOn.reduce((sum, m) => sum + (m.annualOutputTons[metal as "iron"] ?? 0), 0)),
      smelters: smeltersOn.length,
      activeSmelters: smeltersOn.filter(s => s.active).length
    };
  }
  const cells = getWorldContext().pack.cells;
  let land = 0;
  for (let i = 0; i < cells.i.length; i++) if (cells.h[i] >= 20) land += 1;
  result[input.split("/").pop()!] = { land, deposits: deposits.length, perMetal };
}
console.log(JSON.stringify(result, null, 1));
