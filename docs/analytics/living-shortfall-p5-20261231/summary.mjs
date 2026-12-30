/**
 * The loop of hunger, work and money, with and without the work lost (P5). Usage: node summary.mjs <dir> <seed>
 *
 * Reads on, off, onbad and offbad. Yearly deaths against the normal year of the same rule; the towns' income by craft
 * and building; and how the towns the bad year hit hardest (body reserve under 0.7 at some time in the bad run without
 * the loss: the same towns in every run) come back, month by month, against the same month of the normal year.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, seed] = process.argv.slice(2);
const REASONS = ["age", "childhood", "crowding", "hunger", "cold", "water", "childhoodWeak", "coldWeak", "waterWeak"];
const CRAFT = ["+craft.wages", "+craft.workshopProfit"];
const BUILDING = ["+construction.wages"];
const fixed = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : "-");
const change = (value, base, digits = 1) => `${value >= base ? "+" : ""}${fixed((value / base - 1) * 100, digits)}%`;
const table = (head, rows) => {
  for (const row of [head, head.map((_, i) => (i ? "---:" : "---")), ...rows]) console.log(`| ${row.join(" | ")} |`);
  console.log();
};

function read(name) {
  const [head, ...months] = readFileSync(join(dir, `${name}-${seed}.jsonl`), "utf8")
    .trim()
    .split("\n")
    .map(row => JSON.parse(row));
  return { at: Object.fromEntries(head.columns.map((column, i) => [column, i])), months };
}
const runs = Object.fromEntries(["on", "off", "onbad", "offbad"].map(name => [name, read(name)]));

/** Sums over the months from..to and the towns `keep` lets through. */
function sums({ at, months }, from, to, keep = () => true) {
  const out = { people: 0, purse: 0, needs: 0, deaths: 0, reserve: 0, income: 0, craft: 0, building: 0, short: 0, need: 0 };
  for (const month of months.slice(from - 1, to))
    for (const row of month.rows) {
      if (!keep(row[0])) continue;
      const people = row[at.people];
      out.people += people;
      out.purse += row[at.purse];
      out.needs += row[at.foodBill] + row[at.fuelBill];
      out.reserve += row[at.bodyReserve] * people;
      out.need += row[at.foodNeed];
      out.short += row[at.foodNeed] - row[at.foodEaten];
      for (const reason of REASONS) out.deaths += month.vital[row[0]]?.[reason] ?? 0;
      for (const [key, value] of Object.entries(month.money[row[0]] ?? {})) {
        if (key[0] !== "+") continue;
        out.income += value;
        if (CRAFT.includes(key)) out.craft += value;
        if (BUILDING.includes(key)) out.building += value;
      }
    }
  return out;
}
const percentOf = value => `${fixed(value * 100, 0)}%`;
const perHead = (sum, key) => sum[key] / sum.people;

console.log(`## ${seed}\n`);
table(
  ["year", "rule", "deaths, normal /1000", "deaths, bad", "bad against normal", "food short, bad", "income a head, bad against normal", "craft", "building"],
  [2, 3, 4].flatMap(year =>
    [["without", "off", "offbad"], ["with", "on", "onbad"]].map(([label, normal, bad]) => {
      const [a, b] = [normal, bad].map(name => sums(runs[name], 12 * year - 11, 12 * year));
      return [
        year,
        label,
        fixed(perHead(a, "deaths") * 12000),
        fixed(perHead(b, "deaths") * 12000),
        `**${change(perHead(b, "deaths"), perHead(a, "deaths"))}**`,
        `${fixed((b.short / b.need) * 100)}%`,
        change(perHead(b, "income"), perHead(a, "income")),
        change(perHead(b, "craft"), perHead(a, "craft")),
        change(perHead(b, "building"), perHead(a, "building"))
      ];
    })
  )
);
const normalOff = sums(runs.off, 25, 48);
const normalOn = sums(runs.on, 25, 48);
console.log(
  `Normal years 3 and 4, with against without: people ${change(normalOn.people, normalOff.people, 2)}, purse ${change(normalOn.purse, normalOff.purse, 2)}, deaths a head ${change(perHead(normalOn, "deaths"), perHead(normalOff, "deaths"), 2)}, income a head ${change(perHead(normalOn, "income"), perHead(normalOff, "income"), 2)}.\n`
);

const hit = new Set();
for (const month of runs.offbad.months)
  for (const row of month.rows) if (row[runs.offbad.at.bodyReserve] < 0.7) hit.add(row[0]);
const isHit = id => hit.has(id);
console.log(`The ${hit.size} towns hit hardest, bad year against normal:\n`);
const monthly = (rule, month) => {
  const [a, b] = [rule, `${rule}bad`].map(name => sums(runs[name], month, month, isHit));
  return { a, b };
};
table(
  ["month", "food short: without", "with", "body reserve: without", "with", "purse a head: without", "with", "deaths: without", "with"],
  Array.from({ length: 27 }, (_, i) => i + 22).map(month => {
    const [off, on] = [monthly("off", month), monthly("on", month)];
    const pair = pick => [off, on].map(pick);
    return [
      month,
      ...pair(({ b }) => `${fixed((b.short / b.need) * 100, 1)}%`),
      ...pair(({ b }) => fixed(perHead(b, "reserve"))),
      ...pair(({ a, b }) => change(perHead(b, "purse"), perHead(a, "purse"), 0)),
      ...pair(({ a, b }) => change(perHead(b, "deaths"), perHead(a, "deaths"), 0))
    ];
  })
);
console.log("The same towns' income in the bad year, with against without:\n");
table(
  ["months", "work managed", "craft", "building", "all income", "craft and building in all income, without"],
  [
    [25, 33],
    [34, 48]
  ].map(([from, to]) => {
    const [without, withLoss] = ["offbad", "onbad"].map(name => sums(runs[name], from, to, isHit));
    return [
      `${from}-${to}`,
      percentOf(1 - 0.3 * (1 - perHead(withLoss, "reserve"))),
      change(perHead(withLoss, "craft"), perHead(without, "craft")),
      change(perHead(withLoss, "building"), perHead(without, "building")),
      change(perHead(withLoss, "income"), perHead(without, "income")),
      percentOf((without.craft + without.building) / without.income)
    ];
  })
);
/** The first month from which a measure stays back to the end of the run. */
const recovered = (rule, ok) => {
  let first = 49;
  for (let month = 48; month >= 25 && ok(monthly(rule, month)); month--) first = month;
  return first > 48 ? "after 48" : first;
};
table(
  ["hardest hit towns back for good", "without", "with"],
  [
    ["fed (under 1% short)", ({ b }) => b.short / b.need < 0.01],
    ["body reserve over 0.95", ({ b }) => perHead(b, "reserve") > 0.95],
    ["deaths within 3% of normal", ({ a, b }) => perHead(b, "deaths") / perHead(a, "deaths") < 1.03],
    ["purse within 5% of normal", ({ a, b }) => perHead(b, "purse") / perHead(a, "purse") > 0.95]
  ].map(([label, ok]) => [label, recovered("off", ok), recovered("on", ok)])
);
