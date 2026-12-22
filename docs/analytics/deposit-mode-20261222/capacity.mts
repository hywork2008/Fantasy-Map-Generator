// A map's mineral deposits by metal (docs/analytics/deposit-mode-20261222.md): mineralDepositMode, the annual capacity
// and reserve of every deposit and of the deposits with an active mine, and the mining towns.
// Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getMineOperations, getMineralDeposits, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { MINING_TOWN_GROUP } from "../../../src/generators/burgDemographics";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const [input] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const world = getWorldContext();
const open = new Set(getMineOperations().filter(m => m.active).map(m => m.depositId));
const all: Record<string, number> = {};
const opened: Record<string, number> = {};
for (const d of getMineralDeposits())
  for (const y of d.yields) {
    all[y.commodity] = (all[y.commodity] ?? 0) + y.annualCapacityTons;
    if (open.has(d.i)) opened[y.commodity] = (opened[y.commodity] ?? 0) + y.annualCapacityTons;
  }
const pick = (o: Record<string, number>) =>
  Object.fromEntries(["iron", "copper", "tin", "lead", "silver", "gold"].map(c => [c, Number((o[c] ?? 0).toFixed(2))]));
console.log(
  JSON.stringify({
    map: input.split("/").slice(-2).join("/"),
    mode: world.options.mineralDepositMode,
    capacity: pick(all),
    openCapacity: pick(opened),
    mines: open.size,
    miningTowns: world.pack.burgs.filter(b => b?.i && !b.removed && b.group === MINING_TOWN_GROUP).length
  })
);
