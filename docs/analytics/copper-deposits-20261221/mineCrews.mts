// Each mine on a saved map: deposit type and metals, crew in people at full staffing (getMineEmploymentPeople),
// straight-line km to its town, and whether its cell has a river (docs/plan/mineral-earth-composition.md §4.5).
// Usage (repo root): npx tsx <this> <map.fmg> [<map.fmg> ...]
import { readFileSync } from "node:fs";
import {
  getMineOperations,
  getMineralDeposits,
  getWorldContext
} from "../../../src/extensions/economy/economyContext";
import { getMineEmploymentPeople } from "../../../src/extensions/economy/generators/mineOperations";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
for (const input of process.argv.slice(2)) {
  const bytes = readFileSync(input);
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const world = getWorldContext();
  const deposits = new Map(getMineralDeposits().map(d => [d.i, d]));
  const rows = getMineOperations().map(m => {
    const d = deposits.get(m.depositId)!;
    const p = world.pack.cells.p[d.cell];
    const b = world.pack.burgs[m.burgId];
    return {
      type: d.type,
      metals: d.yields.map(y => `${y.commodity}:${y.annualCapacityTons}`).join(" "),
      crew: Math.round(getMineEmploymentPeople(d, m)),
      km: Math.round(Math.hypot(b.x - p[0], b.y - p[1]) * (world.distanceScale || 1)),
      river: Boolean(world.pack.cells.r[d.cell]),
      townPop: Math.round((b.population ?? 0) * 1000)
    };
  });
  rows.sort((a, b) => b.crew - a.crew);
  console.log(input.split("/").pop(), "mines", rows.length);
  for (const r of rows) console.log(`  ${r.type.padEnd(18)} crew=${String(r.crew).padStart(5)} km=${String(r.km).padStart(3)} river=${r.river ? 1 : 0} town=${r.townPop} ${r.metals}`);
}
