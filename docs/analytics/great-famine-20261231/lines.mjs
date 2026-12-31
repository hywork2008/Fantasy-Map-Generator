/**
 * The deaths of long hunger under other lines and rates, on the recorded body reserves. Usage: node lines.mjs <dir>
 *
 * Reads <dir>/{normal,one,mild}-{2101,2113}. For each start (months without food after the reserve is spent) and each
 * further share of bread the land-poor buy (their shortage raised by it, the larder left as it was): the rate k that gives
 * the mean of the two maps 12% dead in `mild`, and what every condition of great-famine-mortality.md §5 comes to.
 * People already dead are taken out month by month; nothing else feeds back.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
const FLOOR = -2.5;
const LIMIT = 1.3;
const at = columns => Object.fromEntries(columns.map((c, i) => [c, i]));
const step = (n, short, floor) =>
  short >= 0.01 ? Math.max(Math.min(n, floor), n - 0.5 * short) : n < 0 ? Math.min(0, n + 0.5) : Math.min(1, n + 0.15);
function load(name) {
  const [head, ...lines] = readFileSync(join(dir, `${name}.jsonl`), "utf8").trim().split("\n");
  const h = JSON.parse(head);
  return { t: at(h.columns), c: at(h.cellColumns), m: at(h.marketColumns), months: lines.map(line => JSON.parse(line)) };
}
/** Each group's reserve by month and its people of month 12, and the month's deaths of all else a head. */
function track({ t, c, m, months }, extra) {
  const town = new Map();
  const country = new Map();
  const usual = [];
  months.forEach((month, i) => {
    const dear = new Map(month.markets.map(row => [row[m.id], row[m.basePrice] > 0 ? row[m.price] / row[m.basePrice] : 1]));
    const put = (map, key, people, short, dearness) => {
      const g = map.get(key) ?? { people: 0, reserves: [] };
      if (i === 11) g.people = people;
      g.reserves[i] = step(g.reserves[i - 1] ?? 1, short, dearness > LIMIT ? FLOOR : 0);
      map.set(key, g);
    };
    for (const row of month.rows)
      put(town, row[t.id], row[t.people], row[t.foodNeed] > 0 ? Math.max(0, 1 - row[t.foodEaten] / row[t.foodNeed]) : 0, dear.get(row[t.market]) ?? 1);
    for (const row of month.cells) {
      const need = row[c.needed];
      if (!(need > 0)) continue;
      const d = dear.get(row[c.market]) ?? 1;
      const short = need - row[c.fromLarder] - row[c.fromMarket] + (d > LIMIT ? extra * (1 - LIMIT / d) * 0.5 * need : 0);
      put(country, `p${row[c.id]}`, row[c.people] / 2, Math.min(1, Math.max(0, short / (need / 2))), d);
      put(country, `l${row[c.id]}`, row[c.people] / 2, Math.max(0, short - need / 2) / (need / 2), d);
    }
    let deaths = 0;
    for (const each of Object.values(month.vital))
      for (const [reason, people] of Object.entries(each)) if (!reason.startsWith("birth") && reason !== "hunger") deaths += people;
    const sum = (rows, k) => rows.reduce((s, row) => s + row[k], 0);
    usual.push({
      town: deaths / sum(month.rows, t.people),
      country: (sum(month.cells, c.age) + sum(month.cells, c.childhood) + sum(month.cells, c.childhoodWeak)) / sum(month.cells, c.people)
    });
  });
  return { town: [...town.values()], country: [...country.values()], usual };
}
/** Share of the people of month 12 dead of hunger over months from..to. */
function dead(groups, line, k, from, to) {
  let all = 0;
  let sum = 0;
  for (const { people, reserves } of groups) {
    let left = 1;
    for (let i = from - 1; i < Math.min(to, reserves.length); i++)
      if (reserves[i] < line) left *= 1 - (k * Math.min(1, (reserves[i] - line) / (FLOOR - line))) / 12;
    all += people;
    sum += people * (1 - left);
  }
  return sum / all;
}
const year = (usual, side, y) => usual.slice(12 * y - 12, 12 * y).reduce((s, month) => s + month[side], 0);
const pct = v => (100 * v).toFixed(1);
const runs = {};
for (const seed of [2101, 2113]) for (const name of ["normal", "one", "mild"]) runs[`${name}-${seed}`] = load(`${name}-${seed}`);
console.log("start months | bread bought | k | mild 2101: all, town, country | mild 2113 | one bad year 2101: town, country | 2113");
for (const extra of [0, 0.05, 0.1, 0.15]) {
  const tracks = Object.fromEntries(Object.entries(runs).map(([name, run]) => [name, track(run, extra)]));
  const people = seed => ["town", "country"].map(side => tracks[`normal-${seed}`][side].reduce((s, g) => s + g.people, 0));
  for (const start of [1.5, 2, 2.5, 3, 3.5]) {
    const line = -start * 0.5;
    const mild = (seed, k) => {
      const [t, c] = ["town", "country"].map(side => dead(tracks[`mild-${seed}`][side], line, k, 13, 60));
      const [pt, pc] = people(seed);
      return [(t * pt + c * pc) / (pt + pc), t, c];
    };
    let [low, high] = [0, 8];
    for (let i = 0; i < 30; i++) {
      const k = (low + high) / 2;
      if ((mild(2101, k)[0] + mild(2113, k)[0]) / 2 < 0.12) low = k;
      else high = k;
    }
    const one = (seed, side) => {
      const [a, b] = [`normal-${seed}`, `one-${seed}`].map(name => year(tracks[name].usual, side, 3));
      return (b + dead(tracks[`one-${seed}`][side], line, low, 25, 36)) / a - 1;
    };
    console.log(
      [start, (0.5 + extra).toFixed(2), low.toFixed(2), ...[2101, 2113].map(seed => mild(seed, low).map(pct).join(", ")), ...[2101, 2113].map(seed => `+${pct(one(seed, "town"))}, +${pct(one(seed, "country"))}`)].join(" | ")
    );
  }
}
