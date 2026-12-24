// Each channel's net over an area's own purses, SP per 1,000 people a year, all areas side by side.
// Usage: node perhead.mjs <year> <out.jsonl> ...
import { readFileSync } from "node:fs";
const [year, ...files] = process.argv.slice(2);
const columns = {};
for (const file of files) {
  const x = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l)).find(r => r.year === Number(year));
  for (const m of x?.markets ?? []) {
    const out = {};
    const people = (m.people.rural + m.people.town) / 1000;
    for (const [key, v] of Object.entries(m.cash)) out[key.split("|")[1]] = (out[key.split("|")[1]] ?? 0) + v / people;
    out["= change of all purses"] = Object.values(out).reduce((a, b) => a + b, 0);
    columns[`${file.match(/(\d+)\.jsonl/)[1]}:${m.area}`] = out;
  }
}
const names = Object.keys(columns);
const keys = [...new Set(names.flatMap(n => Object.keys(columns[n])))].map(k => [k, names.map(n => columns[n][k] ?? 0)]);
keys.sort((a, b) => Math.max(...b[1].map(Math.abs)) - Math.max(...a[1].map(Math.abs)));
console.log(["", ...names].join("\t"));
for (const [k, v] of keys.slice(0, 26)) console.log([k, ...v.map(x => x.toFixed(1))].join("\t"));
