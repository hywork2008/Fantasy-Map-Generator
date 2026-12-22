// Every good in year 3 (months 25-36 by default) of price-basis-20261221/probe.mts output, before and after.
// Usage: node <this> <raw dir> [fromMonth] [toMonth] [minChange]   (reads before-<seed>.jsonl and after-<seed>.jsonl)
//   price = mean over the months of the good's median market price (markets pricing it, allGoods)
//   made  = craft make units summed over the months (craftMoneyObserver "make")
//   stock = all markets' stock at the last month
// Lists, map by map, the goods whose price or made moved by more than minChange (default 0.15) either way, and the
// count of goods per band of price change over all four maps.
import { existsSync, readFileSync } from "node:fs";

const [dir, fromArg, toArg, minArg] = process.argv.slice(2);
const from = Number(fromArg ?? 25);
const to = Number(toArg ?? 36);
const minChange = Number(minArg ?? 0.15);
const SEEDS = ["2101", "2103", "2104", "2113"];

const read = file => readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));

function summarize(file) {
  const lines = read(file);
  const header = lines[0];
  const rows = lines.slice(1).filter(r => r.month >= from && r.month <= to);
  const goods = {};
  for (const name of Object.keys(rows[0].allGoods)) {
    const prices = rows.map(r => r.allGoods[name]?.[0] ?? 0);
    const made = rows.reduce((t, r) => t + (r.craft[name]?.makeUnits ?? 0), 0);
    goods[name] = {
      value: header.goods[name]?.value,
      price: prices.reduce((t, p) => t + p, 0) / prices.length,
      made,
      stock: rows.at(-1).allGoods[name]?.[1] ?? 0
    };
  }
  return goods;
}

const ratio = (a, b) => (a > 0 ? b / a : b > 0 ? Infinity : 1);
const f = v => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en") : v.toFixed(2));
const bands = [0.5, 0.8, 0.95, 1.05, 1.25, 2, Infinity];
const bandCount = new Array(bands.length).fill(0);

for (const seed of SEEDS) {
  const files = ["before", "after"].map(tag => `${dir}/${tag}-${seed}.jsonl`);
  if (!files.every(existsSync)) continue;
  const [before, after] = files.map(summarize);
  console.log(`\n## world-${seed} (months ${from}-${to})\n`);
  console.log("| good | price before → after (×) | made before → after (×) | stock after |");
  console.log("| --- | --- | --- | ---: |");
  const names = Object.keys(after).filter(name => before[name]);
  const moved = names
    .map(name => {
      const b = before[name];
      const a = after[name];
      return { name, b, a, pr: ratio(b.price, a.price), mr: ratio(b.made, a.made) };
    })
    .filter(row => row.b.price > 0 || row.a.price > 0);
  for (const row of moved) {
    const band = bands.findIndex(limit => row.pr < limit);
    bandCount[band]++;
  }
  moved
    .filter(row => Math.abs(row.pr - 1) > minChange || (Math.abs(row.mr - 1) > minChange && row.b.made + row.a.made > 10))
    .sort((x, y) => Math.abs(Math.log(y.pr || 1)) - Math.abs(Math.log(x.pr || 1)))
    .forEach(row =>
      console.log(
        `| ${row.name} | ${f(row.b.price)} → ${f(row.a.price)} (${row.pr.toFixed(2)}) | ${f(row.b.made)} → ${f(row.a.made)} (${Number.isFinite(row.mr) ? row.mr.toFixed(2) : "new"}) | ${f(row.a.stock)} |`
      )
    );
}
console.log("\n## Price change bands, all maps (goods × maps)\n");
console.log("| < 0.5 | 0.5-0.8 | 0.8-0.95 | 0.95-1.05 | 1.05-1.25 | 1.25-2 | ≥ 2 |");
console.log("| ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
console.log(`| ${bandCount.join(" | ")} |`);
