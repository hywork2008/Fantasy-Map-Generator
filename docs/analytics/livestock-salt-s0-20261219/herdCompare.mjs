// Heads by species at a month, from saltBalanceProbe.mts output (before: no salt effects) and s2Probe.mts output
// (after), world and by market; and the heads keepers sold for want of salt (saltCullHeads, after only).
// Usage: node <this> <balance.jsonl> <s2probe.jsonl> [month]
import { readFileSync } from "node:fs";

const read = f =>
  readFileSync(f, "utf8")
    .trim()
    .split("\n")
    .map(l => JSON.parse(l))
    .slice(1);
const [beforeFile, afterFile] = process.argv.slice(2);
const month = Number(process.argv[4] ?? 36);
const before = read(beforeFile).find(r => r.month === month);
const afterRows = read(afterFile);
const after = afterRows.find(r => r.month === month);
const world = {};
for (const [sp, v] of Object.entries(before.bySpecies)) (world[sp] ??= [0, 0])[0] = v.heads;
for (const m of Object.values(after.heads)) for (const [sp, h] of Object.entries(m)) (world[sp] ??= [0, 0])[1] += h;
console.log(`month ${month} world heads (before → after):`);
for (const [sp, [b, a]] of Object.entries(world)) console.log(`  ${sp}: ${b} → ${a} (${((100 * (a - b)) / b).toFixed(1)}%)`);
const culls = {};
for (const r of afterRows.filter(r => r.month > month - 12 && r.month <= month))
  for (const [sp, h] of Object.entries(r.saltCullHeads ?? {})) culls[sp] = (culls[sp] ?? 0) + h;
console.log("heads sold for want of salt, last 12 months:", JSON.stringify(culls));
// Markets: before heads by market come from the S0 byMarket (all species).
const rows = [];
for (const [m, v] of Object.entries(before.byMarket)) {
  const a = Object.values(after.heads[m] ?? {}).reduce((t, h) => t + h, 0);
  const spent = after.markets[m]?.spentShare ?? 0;
  rows.push({ m, b: v.heads, a, spent });
}
rows.sort((x, y) => (x.a - x.b) / x.b - (y.a - y.b) / y.b);
console.log("markets with the largest change (all species):");
for (const r of rows.slice(0, 6))
  console.log(`  market ${r.m}: ${r.b} → ${Math.round(r.a)} (${((100 * (r.a - r.b)) / r.b).toFixed(1)}%), salt reserve spent ${(100 * r.spent).toFixed(1)}%`);
