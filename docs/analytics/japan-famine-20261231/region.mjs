/**
 * What a famine in the north alone did inside and outside it (docs/plan/famine-mortality-japan.md §9), from runs of
 * docs/analytics/great-famine-20261231/probe.mts with FMG_STRUCK_NORTH_OF.
 *
 *   node region.mjs <dir of normal> <dir of the regional famine> <seed> <case>
 *
 * Further deaths are counted as in check.mjs. Refugees who died are not kept by origin: they are given for the whole map.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [normalDir, dir, seed, name] = process.argv.slice(2);
const TOWN = ["age", "childhood", "crowding", "hunger", "cold", "water", "childhoodWeak", "coldWeak", "waterWeak", "refugeeSickness"];
const RURAL = ["age", "childhood", "crowding", "hunger", "childhoodWeak"];
const read = path => {
  const [head, ...lines] = readFileSync(path, "utf8").trim().split("\n");
  return { head: JSON.parse(head), months: lines.map(line => JSON.parse(line)) };
};
const run = read(join(dir, `${name}-${seed}.jsonl`));
const normal = read(join(normalDir, `normal-${seed}.jsonl`));
const index = columns => Object.fromEntries(columns.map((column, i) => [column, i]));
const [t, c, m] = [run.head.columns, run.head.cellColumns, run.head.marketColumns].map(index);
const [states, towns] = [new Set(run.head.struck), new Set(run.head.struckTowns)];
// A cell belongs to the side it was on before the famine, whoever holds it later.
const cellsIn = new Set(normal.months[11].cells.filter(row => states.has(row[c.state])).map(row => row[c.id]));
const sum = (rows, i) => rows.reduce((total, row) => total + row[i], 0);

function side(month, inside) {
  const rows = month.rows.filter(row => towns.has(row[t.id]) === inside);
  const cells = month.cells.filter(row => cellsIn.has(row[c.id]) === inside);
  const people = new Map();
  for (const row of cells) people.set(row[c.market], (people.get(row[c.market]) ?? 0) + row[c.people]);
  const price = month.markets.reduce((s, row) => s + (row[m.price] / row[m.basePrice]) * (people.get(row[m.id]) ?? 0), 0);
  let townDeaths = 0;
  for (const [id, row] of Object.entries(month.vital))
    if (towns.has(Number(id)) === inside) for (const reason of TOWN) townDeaths += row[reason] ?? 0;
  return {
    town: sum(rows, t.people),
    rural: sum(cells, c.people),
    townDeaths,
    ruralDeaths: RURAL.reduce((total, reason) => total + sum(cells, c[reason]), 0),
    short: 1 - (sum(cells, c.fromLarder) + sum(cells, c.fromMarket)) / sum(cells, c.needed),
    price: price / [...people.values()].reduce((a, b) => a + b, 0)
  };
}

const pct = value => `${(value * 100).toFixed(2)}%`;
console.log(`\n### ${seed} ${run.head.harvests.join(", ")}: ${states.size} States struck`);
for (const inside of [true, false]) {
  const [a, b] = [normal, run].map(({ months }) => months.map(month => side(month, inside)));
  const further = key => b.slice(12).reduce((s, month, i) => s + month[`${key}Deaths`] - (a[i + 12][`${key}Deaths`] / a[i + 12][key]) * month[key], 0);
  const [town, rural] = [further("town"), further("rural")];
  const base = a[11];
  const change = month => (b[month].town + b[month].rural) / (a[month].town + a[month].rural) - 1;
  console.log(`${inside ? "inside" : "outside"}: ${Math.round(base.town + base.rural)} people; deaths both ${pct((town + rural) / (base.town + base.rural))}, towns ${pct(town / base.town)}, countryside ${pct(rural / base.rural)}; people against normal at month 45 ${pct(change(44))}, 60 ${pct(change(59))}`);
  for (const y of [2, 3, 4, 5]) {
    const year = b.slice(12 * y - 12, 12 * y);
    console.log(`  year ${y}: price x base ${(year.reduce((s, x) => s + x.price, 0) / 12).toFixed(2)}, country short ${pct(year.reduce((s, x) => s + x.short, 0) / 12)}`);
  }
}
const refugees = key => run.months.reduce((s, month) => s + (month.refugees?.[key] ?? 0), 0);
console.log(`refugees ${Math.round(refugees("left"))}, died ${Math.round(refugees("died"))} (${pct(refugees("died") / sum(normal.months[11].cells.filter(r => cellsIn.has(r[c.id])), c.people))} of the struck countryside)`);
