// Mining towns on a saved map (docs/plan/mineral-earth-composition.md §4.5): each town of the mining-town group,
// its people, port and roads, the mines it houses (crew at full staffing) and their haul to the market's centre
// (km, legs by way). Usage (repo root): npx tsx <this> <map.fmg> [<map.fmg> ...]
import { readFileSync } from "node:fs";
import {
  getMineOperations,
  getMineralDeposits,
  getWorldContext
} from "../../../src/extensions/economy/economyContext";
import { getMineEmploymentPeople, getMineHaul } from "../../../src/extensions/economy/generators/mineOperations";
import { MINING_TOWN_GROUP } from "../../../src/generators/burgDemographics";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
for (const input of process.argv.slice(2)) {
  const bytes = readFileSync(input);
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const world = getWorldContext();
  const { burgs, cells } = world.pack;
  const deposits = new Map(getMineralDeposits().map(d => [d.i, d]));
  const towns = burgs.filter(b => b?.i && !b.removed && b.group === MINING_TOWN_GROUP);
  console.log(`${input.split("/").pop()} burgs ${burgs.filter(b => b?.i && !b.removed).length} miningTowns ${towns.length}`);
  for (const town of towns) {
    const mines = getMineOperations().filter(m => m.burgId === town.i);
    const legs = Object.keys(cells.routes[town.cell] ?? {}).length;
    console.log(
      `  burg ${town.i} cell ${town.cell} state ${town.state} people ${Math.round((town.population ?? 0) * world.populationRate)} port ${town.port ? 1 : 0} river ${cells.r[town.cell] ? 1 : 0} roadLegs ${legs}`
    );
    for (const m of mines) {
      const d = deposits.get(m.depositId)!;
      const haul = getMineHaul(m, d);
      const ways: Record<string, number> = {};
      for (const s of haul.segments ?? []) ways[s.type] = (ways[s.type] ?? 0) + 1;
      console.log(
        `    mine ${m.i} ${d.type} ${d.yields.map(y => `${y.commodity}:${y.annualCapacityTons}`).join(" ")} crew ${Math.round(getMineEmploymentPeople(d, m))} haulKm ${Math.round(haul.km)} legs ${JSON.stringify(ways)}`
      );
    }
  }
}
