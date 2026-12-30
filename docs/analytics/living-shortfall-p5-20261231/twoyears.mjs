/**
 * Two bad harvests running (years 2 and 3), with and without the work lost. Usage: node twoyears.mjs <dir> <seed>
 *
 * Reads <dir>/two/{on,onbad2,offbad2} (60 months) and <dir>/{onbad,offbad} (one bad year, 48 months). Everything is set
 * against the same month of the normal year with the loss: without a bad harvest the loss moves next to nothing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, seed] = process.argv.slice(2);
const REASONS = ["age", "childhood", "crowding", "hunger", "cold", "water", "childhoodWeak", "coldWeak", "waterWeak"];
const fixed = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : "-");
const change = (value, base, digits = 1) => `${value >= base ? "+" : ""}${fixed((value / base - 1) * 100, digits)}%`;
const table = (head, rows) => {
  for (const row of [head, head.map((_, i) => (i ? "---:" : "---")), ...rows]) console.log(`| ${row.join(" | ")} |`);
  console.log();
};
function read(path) {
  const [head, ...months] = readFileSync(join(dir, `${path}-${seed}.jsonl`), "utf8")
    .trim()
    .split("\n")
    .map(row => JSON.parse(row));
  return { at: Object.fromEntries(head.columns.map((column, i) => [column, i])), months };
}
const normal = read("two/on");
const RUNS = {
  "one year, without": read("offbad"),
  "one year, with": read("onbad"),
  "two years, without": read("two/offbad2"),
  "two years, with": read("two/onbad2")
};
const names = Object.keys(RUNS);

function sums({ at, months }, from, to, keep = () => true) {
  const out = { people: 0, purse: 0, deaths: 0, reserve: 0, income: 0, need: 0, short: 0, bills: 0 };
  for (const month of months.slice(from - 1, to))
    for (const row of month.rows) {
      if (!keep(row[0])) continue;
      out.people += row[at.people];
      out.purse += row[at.purse];
      out.bills += row[at.foodBill] + row[at.fuelBill];
      out.reserve += row[at.bodyReserve] * row[at.people];
      out.need += row[at.foodNeed];
      out.short += row[at.foodNeed] - row[at.foodEaten];
      for (const reason of REASONS) out.deaths += month.vital[row[0]]?.[reason] ?? 0;
      for (const [key, value] of Object.entries(month.money[row[0]] ?? {})) if (key[0] === "+") out.income += value;
    }
  return out;
}
const perHead = (sum, key) => sum[key] / sum.people;

console.log(`## ${seed}\n`);
const same = RUNS["two years, with"].months
  .slice(0, 23)
  .every((month, i) => JSON.stringify(month.rows) === JSON.stringify(RUNS["one year, with"].months[i].rows));
console.log(`Same as the one bad year until month 23: ${same}\n`);
console.log("Town deaths a head against the normal year (food short in the year):\n");
table(
  ["year", ...names],
  [2, 3, 4, 5].map(year => [
    year,
    ...names.map(name => {
      if (RUNS[name].months.length < 12 * year) return "-";
      const [a, b] = [normal, RUNS[name]].map(run => sums(run, 12 * year - 11, 12 * year));
      return `${change(perHead(b, "deaths"), perHead(a, "deaths"))} (${fixed((b.short / b.need) * 100)}%)`;
    })
  ])
);
const lost = name => {
  const run = RUNS[name];
  const to = run.months.length;
  let deaths = 0;
  for (let month = 13; month <= to; month++) {
    const [a, b] = [normal, run].map(each => sums(each, month, month));
    deaths += b.deaths - perHead(a, "deaths") * b.people;
  }
  const people = months => sums({ at: run.at, months }, to, to).people;
  return [Math.round(deaths), change(people(run.months), sums(normal, to, to).people, 2)];
};
table(
  ["from month 13 to the end", ...names],
  [
    ["further deaths", ...names.map(name => lost(name)[0])],
    ["town people at the end", ...names.map(name => lost(name)[1])]
  ]
);

const hit = new Set();
for (const month of RUNS["two years, without"].months)
  for (const row of month.rows) if (row[RUNS["two years, without"].at.bodyReserve] < 0.7) hit.add(row[0]);
const isHit = id => hit.has(id);
console.log(`The ${hit.size} towns hit hardest in the two bad years:\n`);
const two = ["two years, without", "two years, with"];
table(
  ["month", "food short: without", "with", "body reserve: without", "with", "purse: without", "with", "income: without", "with", "deaths: without", "with"],
  Array.from({ length: 19 }, (_, i) => 24 + 2 * i).map(month => {
    const a = sums(normal, month, month, isHit);
    const runs = two.map(name => sums(RUNS[name], month, month, isHit));
    return [
      month,
      ...runs.map(b => `${fixed((b.short / b.need) * 100)}%`),
      ...runs.map(b => fixed(perHead(b, "reserve"), 2)),
      ...["purse", "income", "deaths"].flatMap(key => runs.map(b => change(perHead(b, key), perHead(a, key), 0)))
    ];
  })
);
const recovered = (name, ok) => {
  const length = RUNS[name].months.length;
  let first = length + 1;
  for (let month = length; month >= 25; month--) {
    if (!ok(sums(normal, month, month, isHit), sums(RUNS[name], month, month, isHit))) break;
    first = month;
  }
  return first > length ? `after ${length}` : first;
};
table(
  ["the same towns back for good", ...names],
  [
    ["body reserve over 0.95", (_, b) => perHead(b, "reserve") > 0.95],
    ["deaths within 3% of normal", (a, b) => perHead(b, "deaths") / perHead(a, "deaths") < 1.03],
    ["purse within 5% of normal", (a, b) => perHead(b, "purse") / perHead(a, "purse") > 0.95]
  ].map(([label, ok]) => [label, ...names.map(name => recovered(name, ok))])
);
/** Towns whose purse still covers less than a month of food and fuel at the end, against the normal year. */
const poor = run => {
  const last = run.months.at(-1);
  return last.rows.filter(row => row[run.at.purse] < row[run.at.foodBill] + row[run.at.fuelBill]).length;
};
console.log(`Towns with less than a month's purse at month 60: normal ${poor(normal)}, ${two.map(name => `${name} ${poor(RUNS[name])}`).join(", ")}.\n`);
