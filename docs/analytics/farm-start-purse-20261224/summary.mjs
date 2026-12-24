// Before and after of probe.mts by map (docs/analytics/farm-start-purse-20261224.md): year 3 against economy-calibration-standard.
// Usage: node summary.mjs [--year N] <raw dir> <seed> ...   Money in SP; GDP as in japan-staples-20261223/summary.mjs.
import { existsSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
const year = args[0] === "--year" ? Number(args.splice(0, 2)[1]) : 3;
const [dir, ...seeds] = args;
const LOT_KG = 200 / 0.43;
const sum = v => v.reduce((a, b) => a + b, 0);
const mean = v => sum(v) / v.length;
const median = v => [...v].sort((a, b) => a - b)[v.length >> 1];
const INDUSTRY = ["burgCraft", "ruralCraft", "mineSupply", "smelterSupply", "forestGlass", "forestTar", "hearthAsh", "vesselSalvage", "smelting", "recipeInput"];
const columns = {};
const prices = {};
for (const seed of seeds)
  for (const tag of ["before", "after"]) {
    const file = `${dir}/${tag}-${seed}.jsonl`;
    if (!existsSync(file)) continue;
    const rows = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
    const m = rows.slice(year * 12 - 11, year * 12 + 1);
    if (m.length < 12) continue;
    const last = m.at(-1);
    const people = x => x.all.rural + x.all.town;
    const flow = key => sum(m.map(x => x.valueAdded[key] ?? 0));
    const food = key => sum(m.map(x => x.foodLots[key] ?? 0));
    const farm = sum(m.map(x => x.stapleValue)) + flow("ruralHarvest") + flow("clearanceSupply") + flow("livestockFeed");
    const services = sum(m.map(x => x.services));
    const gdp = farm + sum(INDUSTRY.map(flow)) + services;
    const staple = mean(m.map(x => mean(x.prices[x.stapleGood])));
    const money = x => sum(Object.values(x.holders));
    const heads = mean(m.map(people));
    columns[`${seed} ${tag}`] = {
      "farm purses at start, 10,000s": rows[0].holders.country / 1e4,
      "farm purses, 10,000s": last.holders.country / 1e4,
      "money a head at start": money(rows[0]) / people(rows[0]),
      "money a head": money(last) / people(last),
      "GDP a head, staple kg": (gdp / heads / staple) * LOT_KG,
      "money, months of GDP": money(last) / (gdp / 12),
      "services in GDP %": (100 * services) / gdp,
      "agriculture in GDP %": (100 * farm) / gdp,
      "staple price": staple,
      "country people, 10,000s": last.all.rural / 1e4,
      "town people, 10,000s": last.all.town / 1e4,
      "country food met %": (100 * food("ruralSupplied")) / food("ruralNeed"),
      "town food met %": (100 * food("urbanSupplied")) / food("urbanNeed"),
      "worst month, towns %": 100 * Math.min(...m.map(x => x.foodLots.urbanSupplied / x.foodLots.urbanNeed)),
      "feed met %": (100 * sum(m.map(x => x.feedEaten))) / sum(m.map(x => x.feedNeeded))
    };
    prices[`${seed} ${tag}`] = Object.fromEntries(Object.keys(last.allGoods).map(g => [g, mean(m.map(x => x.allGoods[g]?.[0] ?? Number.NaN))]));
  }
const names = Object.keys(columns);
console.log(["", ...names].join("\t"));
for (const label of Object.keys(columns[names[0]])) console.log([label, ...names.map(n => Number(columns[n][label].toPrecision(4)))].join("\t"));
const pairs = seeds.filter(s => prices[`${s} before`] && prices[`${s} after`]);
if (pairs.length) {
  const goods = Object.keys(prices[`${pairs[0]} before`]);
  const ratio = (g, s) => prices[`${s} after`][g] / prices[`${s} before`][g];
  const all = goods.map(g => [g, pairs.map(s => ratio(g, s))]).filter(([, v]) => v.every(Number.isFinite));
  console.log(`\nmedian price, after / before: median of ${all.length} goods by map`, pairs.map((s, i) => `${s}: ${median(all.map(([, v]) => v[i])).toFixed(3)}`).join(", "));
  const moved = all.map(([g, v]) => [g, v, median(v)]).filter(([, v]) => v.every(x => x > 1.1) || v.every(x => x < 1 / 1.1));
  console.log(`goods whose price moved over 10% the same way on every map (${moved.length}):`);
  for (const [g, v] of moved.sort((a, b) => b[2] - a[2])) console.log(`  ${g}\t${v.map(x => x.toFixed(2)).join("\t")}`);
}
