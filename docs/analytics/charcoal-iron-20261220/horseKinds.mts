// Grown horses by kind at load: the herd target split into draught (cultivated ha x DRAUGHT_HEADS_PER_CULTIVATED_HA,
// capped by people x DRAUGHT_HEADS_PER_RURAL_PERSON_MAX, x the period's horse share), the town's horse mills, and the
// rest (pastoral herds), with the grown horses of the herd table, summed over the map. docs/analytics/charcoal-iron-20261220.md §7.
// Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getCultivatedArea, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getOrCreateFaunaStockTable } from "../../../src/extensions/economy/context/cellTables";
import { getLivestockHerdTargets } from "../../../src/extensions/economy/generators/husbandry";
import { getHorseMillHorsesAtCell } from "../../../src/extensions/economy/generators/millCapacity";
import {
  DRAUGHT_HEADS_PER_CULTIVATED_HA,
  DRAUGHT_HEADS_PER_RURAL_PERSON_MAX,
  getHorseDraughtShare
} from "../../../src/extensions/economy/generators/livestockHerdTargetPolicy";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const [input] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const world = getWorldContext();
const cells = world.pack.cells;
// husbandry.ts getCellCultivatedHectares (not exported): the land-use allocation, else the cultivated area.
const cultivatedArea = getCultivatedArea();
const getCellCultivatedHectares = (w: typeof world, id: number) =>
  Math.max(0, (w.pack as any).landUse?.cells[id]?.allocatedAreaHa ?? cultivatedArea[id] ?? 0);
const share = getHorseDraughtShare(world.options?.historicalPeriod);
const table = getOrCreateFaunaStockTable() ?? {};
let target = 0;
let draught = 0;
let mills = 0;
let grown = 0;
let grownDraught = 0;
let grownMill = 0;
let people = 0;
for (const id of cells.i) {
  const horses = getLivestockHerdTargets(world, id).Horses ?? 0;
  const c = table[`${id}:Horses`];
  const g = c ? Math.max(0, c.breeding ?? 0) + Math.max(0, c.old ?? 0) : 0;
  grown += g;
  if ((cells.h[id] ?? 0) >= 20) people += Math.max(0, cells.pop[id] ?? 0) * Math.max(1, world.populationRate || 1);
  if (!(horses > 0)) continue;
  const p = Math.max(0, cells.pop[id] ?? 0) * Math.max(1, world.populationRate || 1);
  const d = Math.min(getCellCultivatedHectares(world, id) * DRAUGHT_HEADS_PER_CULTIVATED_HA, p * DRAUGHT_HEADS_PER_RURAL_PERSON_MAX) * share;
  const m = getHorseMillHorsesAtCell(id);
  target += horses;
  draught += Math.min(d, horses);
  mills += Math.min(m, Math.max(0, horses - d));
  grownDraught += g * Math.min(1, d / horses);
  grownMill += g * Math.min(1, m / horses);
}
const r = (v: number) => Math.round(v);
console.log(
  JSON.stringify({
    file: input,
    period: world.options?.historicalPeriod,
    horseDraughtShare: share,
    ruralPeople: r(people),
    target: r(target),
    draught: r(draught),
    mills: r(mills),
    pastoral: r(target - draught - mills),
    grown: r(grown),
    grownDraught: r(grownDraught),
    grownMill: r(grownMill)
  })
);
process.exit(0);
