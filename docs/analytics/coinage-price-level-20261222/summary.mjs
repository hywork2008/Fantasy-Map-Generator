// mint.mts output, before and after (docs/analytics/coinage-price-level-20261222.md): the people-weighted price level
// and money ÷ 12 months of demand at months 12, 24 and 36, the year-3 coin minted, the States whose price level moved
// most, and the Lead Ingot stock, median price ÷ value and the lead poured in year 3.
// Usage: node <this> <raw dir>
import { readFileSync } from "node:fs";

const dir = process.argv[2];
const read = file => readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
for (const seed of ["2101", "2103", "2104", "2113"]) {
  console.log(`\n## ${seed}`);
  const runs = Object.fromEntries(["before", "after"].map(tag => [tag, read(`${dir}/${tag}-${seed}.jsonl`)]));
  for (const [tag, rows] of Object.entries(runs)) {
    const at = month => rows.find(r => r.month === month);
    const weighted = (row, f) => {
      const people = row.states.reduce((s, x) => s + x.people, 0);
      return row.states.reduce((s, x) => s + f(x) * x.people, 0) / Math.max(1, people);
    };
    const level = [12, 24, 36].map(m => weighted(at(m), x => x.priceLevel).toFixed(3)).join(" / ");
    const suff = [12, 24, 36].map(m => weighted(at(m), x => (x.yearDemand ? x.money / x.yearDemand : 1)).toFixed(3)).join(" / ");
    const y3 = rows.filter(r => r.month >= 25);
    const minted = y3.reduce((s, r) => s + r.states.reduce((a, x) => a + x.minted, 0), 0);
    const money36 = at(36).states.reduce((s, x) => s + x.money, 0);
    const levels = at(36).states.map(x => x.priceLevel);
    const lead = y3.reduce((s, r) => s + (r.ingots.lead ?? 0), 0);
    const l36 = at(36).lead;
    console.log(
      `${tag}: P (12/24/36) ${level} | money÷demand ${suff} | P min-max ${Math.min(...levels).toFixed(3)}-${Math.max(...levels).toFixed(3)} | minted y3 ${Math.round(minted)} money36 ${Math.round(money36)} | lead y3 ${Math.round(lead)} t, stock ${l36.stock}, median ÷ value ${(l36.medianPrice / l36.value).toFixed(2)} (stock m12 ${at(12).lead.stock}, m24 ${at(24).lead.stock})`
    );
  }
}
