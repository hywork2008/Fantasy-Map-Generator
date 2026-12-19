// Summary of saltBalanceProbe.mts output: by species and by distance to the sea, over a window of months, the body
// need, grass, bought and deficit (g Na a day summed over the months), the deficit's share of need, and the months and
// markets with a deficit. Usage: node <this> <balance.jsonl> [fromMonth] [toMonth]
import { readFileSync } from "node:fs";

const rows = readFileSync(process.argv[2], "utf8")
  .trim()
  .split("\n")
  .map(line => JSON.parse(line))
  .slice(1);
const from = Number(process.argv[3] ?? 25);
const to = Number(process.argv[4] ?? 36);
const window = rows.filter(r => r.month >= from && r.month <= to);
const sum = key => {
  const out = {};
  for (const r of window)
    for (const [k, v] of Object.entries(r[key])) {
      const t = (out[k] ??= { heads: 0, need: 0, grass: 0, bought: 0, deficit: 0, shortHeads: 0, months: 0 });
      for (const f of ["heads", "need", "grass", "bought", "deficit", "shortHeads"]) t[f] += v[f];
      if (v.deficit > 0) t.months++;
    }
  return out;
};
const pct = (a, b) => (b > 0 ? `${((100 * a) / b).toFixed(1)}%` : "-");
for (const key of ["bySpecies", "byBand"]) {
  console.log(key, "| grass/need | bought/need | deficit/need | heads short (avg) | months with deficit");
  for (const [k, t] of Object.entries(sum(key)))
    console.log(
      `  ${k} | ${pct(t.grass, t.need)} | ${pct(t.bought, t.need)} | ${pct(t.deficit, t.need)} | ${Math.round(t.shortHeads / window.length)} of ${Math.round(t.heads / window.length)} | ${t.months}`
    );
}
const markets = Object.entries(sum("byMarket"))
  .filter(([, t]) => t.deficit > 0)
  .sort((a, b) => b[1].deficit / b[1].need - a[1].deficit / a[1].need);
console.log(`markets with a deficit: ${markets.length} of ${Object.keys(sum("byMarket")).length}`);
for (const [k, t] of markets.slice(0, 8))
  console.log(`  market ${k}: deficit/need ${pct(t.deficit, t.need)}, bought/need ${pct(t.bought, t.need)}, months ${t.months}`);
