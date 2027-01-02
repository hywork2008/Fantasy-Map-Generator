/**
 * The conditions of docs/plan/famine-mortality-japan.md §5 for one map, from the runs of
 * docs/analytics/great-famine-20261231/probe.mts.
 *
 *   node check.mjs <dir of normal> <dir of the bad harvests> <seed> [case...]
 *
 * Further deaths and their base are those of great-famine-20261231/summary.mjs: deaths above the normal run's rate, over
 * the people of month 12. "Starved" is the part of them by long hunger, "poor" the body reserve of the poor at its worst.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [normalDir, dir, seed, ...wanted] = process.argv.slice(2);
const TOWN = ["age", "childhood", "crowding", "hunger", "cold", "water", "childhoodWeak", "coldWeak", "waterWeak", "refugeeSickness"];
const RURAL = ["age", "childhood", "crowding", "hunger", "childhoodWeak"];
const index = columns => Object.fromEntries(columns.map((column, i) => [column, i]));

function read(path) {
  const [head, ...lines] = readFileSync(path, "utf8").trim().split("\n");
  const { columns, cellColumns, marketColumns, harvests } = JSON.parse(head);
  const [t, c, m] = [columns, cellColumns, marketColumns].map(index);
  const months = lines.map(line => {
    const month = JSON.parse(line);
    const sum = (rows, i) => (i === undefined ? 0 : rows.reduce((total, row) => total + row[i], 0));
    const mean = (rows, i, people) => rows.reduce((total, row) => total + (row[i] ?? 1) * row[people], 0) / sum(rows, people);
    const vital = Object.values(month.vital);
    const died = reasons => vital.reduce((total, row) => total + reasons.reduce((s, reason) => s + (row[reason] ?? 0), 0), 0);
    const people = new Map();
    for (const row of month.cells) people.set(row[c.market], (people.get(row[c.market]) ?? 0) + row[c.people]);
    let price = 0;
    let weight = 0;
    for (const row of month.markets) {
      price += (row[m.price] / row[m.basePrice]) * (people.get(row[m.id]) ?? 0);
      weight += people.get(row[m.id]) ?? 0;
    }
    return {
      town: sum(month.rows, t.people),
      rural: sum(month.cells, c.people),
      townDeaths: died(TOWN),
      ruralDeaths: RURAL.reduce((total, reason) => total + sum(month.cells, c[reason]), 0),
      townStarved: died(["hunger"]),
      townSick: died(["refugeeSickness"]),
      ruralStarved: sum(month.cells, c.hunger),
      townShort: 1 - sum(month.rows, t.foodEaten) / sum(month.rows, t.foodNeed),
      ruralShort: 1 - (sum(month.cells, c.fromLarder) + sum(month.cells, c.fromMarket)) / sum(month.cells, c.needed),
      reserve: mean(month.rows, t.bodyReserve, t.people),
      poorReserve: mean(month.rows, t.poorReserve ?? t.bodyReserve, t.people),
      ruralPoorReserve: mean(month.cells, c.poorReserve, c.people),
      larder: sum(month.cells, c.larder) / sum(month.cells, c.needed),
      purse: sum(month.rows, t.purse),
      treasury: sum(month.rows, t.treasury),
      ruralPurse: sum(month.markets, m.ruralPurse),
      granary: sum(month.markets, m.granary),
      price: price / weight,
      fled: month.refugees?.left ?? 0,
      fledDeaths: month.refugees?.died ?? 0,
      there: month.refugees?.there ?? 0
    };
  });
  return { harvests, months };
}

const normal = read(join(normalDir, `normal-${seed}.jsonl`)).months;
const pct = (value, digits = 1) => `${value >= 0 ? "" : "-"}${Math.abs(value * 100).toFixed(digits)}%`;
const year = (months, y) => months.slice(12 * y - 12, 12 * y);
const mean = (months, key) => months.reduce((sum, month) => sum + month[key], 0) / months.length;
const rate = (months, side) => (mean(months, `${side}Deaths`) * 12) / mean(months, side);

const cases = (wanted.length ? wanted : ["one", "mild", "famine"]).filter(name => existsSync(join(dir, `${name}-${seed}.jsonl`)));
for (const name of cases) {
  const { harvests, months } = read(join(dir, `${name}-${seed}.jsonl`));
  const further = (side, key = "Deaths") => {
    let sum = 0;
    for (let i = 12; i < months.length; i++)
      sum += months[i][side + key] - (normal[i][side + key] / normal[i][side]) * months[i][side];
    return sum;
  };
  const base = normal[11];
  const all = key => months.reduce((sum, month) => sum + month[key], 0);
  // Those who died in the towns' shelters are the countryside's dead.
  const [town, rural] = [further("town"), further("rural") + all("fledDeaths")];
  console.log(`\n### ${seed} ${name}: ${harvests.join(", ") || "none"}\n`);
  console.log(`Both ${pct((town + rural) / (base.town + base.rural), 2)}, towns ${pct(town / base.town, 2)}, countryside ${pct(rural / base.rural, 2)}; towns over countryside ${(town / base.town / (rural / base.rural)).toFixed(2)}. Starved: towns ${pct(further("town", "Starved") / base.town, 2)}, countryside ${pct(further("rural", "Starved") / base.rural, 2)}.\n`);
  if (all("fled"))
    console.log(`Fled to the towns ${Math.round(all("fled"))} (${pct(all("fled") / base.rural, 2)} of the countryside), of whom ${pct(all("fledDeaths") / all("fled"))} died there; at most ${pct(Math.max(...months.map(month => month.there / month.town)))} of the townspeople at once, ${Math.round(months.at(-1).there)} left at the end. Townspeople dead of their sickness: ${pct(all("townSick") / base.town, 2)}. Dead in the towns, refugees included: ${pct((town + all("fledDeaths")) / base.town, 2)} of the townspeople.\n`);
  console.log("| year | price x base | town short | country short | larder, least months | reserve: town | town poor | country poor | town deaths | country deaths |");
  console.log(`|${" ---: |".repeat(10)}`);
  for (let y = 1; y <= months.length / 12; y++) {
    const [a, b] = [year(normal, y), year(months, y)];
    const least = key => Math.min(...b.map(month => month[key])).toFixed(2);
    const deaths = side => `${(rate(b, side) * 1000).toFixed(1)} (${pct(rate(b, side) / rate(a, side) - 1)})`;
    console.log(`| ${y} | ${mean(b, "price").toFixed(2)} | ${pct(mean(b, "townShort"))} | ${pct(mean(b, "ruralShort"))} | ${least("larder")} | ${least("reserve")} | ${least("poorReserve")} | ${least("ruralPoorReserve")} | ${deaths("town")} | ${deaths("rural")} |`);
  }
}
