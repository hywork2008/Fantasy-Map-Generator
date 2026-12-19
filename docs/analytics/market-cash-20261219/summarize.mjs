// Summarises cashFlowProbe.mts output: the markets' cash, claims and the largest channels of the market account.
// Usage: node <this> <cash.jsonl> [fromMonth] [toMonth]
import { readFileSync } from "node:fs";

const rows = readFileSync(process.argv[2], "utf8").trim().split("\n").map(line => JSON.parse(line)).slice(1);
const from = Number(process.argv[3] ?? 1);
const to = Number(process.argv[4] ?? rows.length);
const sum = (list, pick) => list.reduce((t, m) => t + (pick(m) ?? 0), 0);
const claimKinds = [...new Set(rows.flatMap(r => r.markets.flatMap(m => Object.keys(m.claims))))].sort();
console.log(`month calendar | cash | ${claimKinds.join(" ")} | houseCapital locked`);
for (const r of rows) {
  if (r.month < from || r.month > to) continue;
  const claims = claimKinds.map(k => Math.round(sum(r.markets, m => m.claims[k]))).join(" ");
  console.log(
    `m${r.month} ${r.calendar} | ${Math.round(sum(r.markets, m => m.cash))} | ${claims} | ${Math.round(sum(r.markets, m => m.capital))} ${Math.round(sum(r.markets, m => m.locked))}`
  );
}
// Market-account channels over the window, largest first, and by calendar month.
const window = rows.filter(r => r.month >= from && r.month <= to);
const totals = new Map();
for (const r of window)
  for (const [k, v] of Object.entries(r.flows)) if (k.startsWith("market|")) totals.set(k, (totals.get(k) ?? 0) + v);
const top = [...totals].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 18);
console.log(`-- market account channels, months ${from}-${to}, total`);
for (const [k, v] of top) console.log(`${k.slice(7)} ${v}`);
console.log("-- by calendar month (sum over the window's years)");
const months = [...new Set(window.map(r => r.calendar.split("-")[1]))];
const names = top.slice(0, 10).map(([k]) => k);
console.log(`month ${names.map(n => n.slice(7)).join(" | ")}`);
for (const mo of months) {
  const rs = window.filter(r => r.calendar.split("-")[1] === mo);
  console.log(`${mo} ${names.map(n => rs.reduce((t, r) => t + (r.flows[n] ?? 0), 0)).join(" | ")}`);
}
