// A market's purse month by month, and its cash by channel in one month beside the mean of the 11 before it (1000 SP).
// Usage: node months.mjs <month> <out.jsonl> ...
import { readFileSync } from "node:fs";
const [at, ...files] = process.argv.slice(2);
const month = Number(at);
const k = v => (v / 1000).toFixed(1);
for (const file of files) {
  const rows = readFileSync(file, "utf8").trim().split("\n").slice(1).map(l => JSON.parse(l));
  for (const { i, area } of rows.at(-1).markets) {
    const m = [];
    for (const x of rows) (x.markets.find(a => a.i === i)?.months ?? []).forEach((v, n, all) => { m[x.year * 12 - all.length + n + 1] = v; });
    if (!m[month]) continue;
    console.log(`\n${file.split("/").at(-1)} ${area}: purse by month from ${month - 6}: ${m.slice(month - 6, month + 13).map(v => k(v.purse)).join(" ")}`);
    const before = m.slice(month - 11, month).filter(Boolean);
    const keys = new Set([...Object.keys(m[month].cash), ...before.flatMap(v => Object.keys(v.cash))]);
    const lines = [...keys].map(c => [c, m[month].cash[c] ?? 0, before.reduce((a, v) => a + (v.cash[c] ?? 0), 0) / before.length]).sort((a, b) => Math.abs(b[1] - b[2]) - Math.abs(a[1] - a[2]));
    for (const [c, now, mean] of lines.slice(0, 6)) console.log(`  ${c}\t${k(now)}\t(mean ${k(mean)})`);
  }
}
