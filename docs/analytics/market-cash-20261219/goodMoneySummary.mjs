// Per-good profit and loss of the markets over a window of months, from goodMoneyProbe.mts output.
// result = received − paid or owed + change of stock worth; free takes are shown at the market's price.
// Channels of one good on the market account (salt, hay, mines) are counted on the cash basis.
// Usage: node <this> <goodmoney.jsonl> <fromMonth> <toMonth>
import { readFileSync } from "node:fs";

const lines = readFileSync(process.argv[2], "utf8").trim().split("\n").map(line => JSON.parse(line));
const from = Number(process.argv[3] ?? 13);
const to = Number(process.argv[4] ?? 24);
const rows = lines.slice(1);
const start = from === 1 ? lines[0] : rows[from - 2];
const end = rows[to - 1];
const window = rows.filter(r => r.month >= from && r.month <= to);
// Channels of the market account that belong to one good and are not instrumented per good.
const SINGLE = {
  "salt.finance": "Salt",
  "hay.consignmentProceeds": "Fodder",
  "extraction.mineHead": "(mines)"
};
// Repayments of claims (`rural.grainPayable`, `rural.goodsPayable`, `craft.consignmentSettle`) are not counted: the
// per-good events count a purchase on credit in full when the good moves.
const per = new Map();
const row = name => {
  if (!per.has(name)) per.set(name, { received: 0, paid: 0, freeUnits: 0, freeWorth: 0, channels: {} });
  return per.get(name);
};
for (const r of window) {
  for (const [key, [amount, units]] of Object.entries(r.goods)) {
    const [name, channel] = key.split("|");
    const g = row(name);
    if (channel === "household.freeTake") g.freeUnits += units;
    else if (amount >= 0) g.received += amount;
    else g.paid += amount;
    g.channels[channel] = (g.channels[channel] ?? 0) + amount;
  }
  for (const [name, worth] of Object.entries(r.freeWorth)) row(name).freeWorth += worth;
  for (const [channel, name] of Object.entries(SINGLE)) {
    const v = r.channels[channel] ?? 0;
    if (!v) continue;
    const g = row(name);
    if (v >= 0) g.received += v;
    else g.paid += v;
    g.channels[channel] = (g.channels[channel] ?? 0) + v;
  }
}
const names = new Set([...per.keys(), ...Object.keys(start.stockWorth), ...Object.keys(end.stockWorth)]);
const out = [];
for (const name of names) {
  const g = per.get(name) ?? { received: 0, paid: 0, freeUnits: 0, freeWorth: 0, channels: {} };
  const dStock = (end.stockWorth[name] ?? 0) - (start.stockWorth[name] ?? 0);
  out.push({ name, ...g, dStock, result: g.received + g.paid + dStock });
}
out.sort((a, b) => a.result - b.result);
const fmt = v => Math.round(v).toString();
console.log(`months ${from}-${to}: cash ${start.cash} -> ${end.cash}`);
const kinds = new Set([...Object.keys(start.claims), ...Object.keys(end.claims)]);
console.log(`claims change: ${[...kinds].map(k => `${k} ${fmt((end.claims[k] ?? 0) - (start.claims[k] ?? 0))}`).join(", ")}`);
console.log("good | received | paid/owed | stock change | result | free take worth (units)");
for (const g of [...out.slice(0, 25), ...out.filter(g => g.name === "Grain" || g.name === "Silver Ingot")])
  console.log(`${g.name} | ${fmt(g.received)} | ${fmt(g.paid)} | ${fmt(g.dStock)} | ${fmt(g.result)} | ${fmt(g.freeWorth)} (${fmt(g.freeUnits)})`);
console.log("... best:");
for (const g of out.slice(-8)) console.log(`${g.name} | ${fmt(g.received)} | ${fmt(g.paid)} | ${fmt(g.dStock)} | ${fmt(g.result)} | ${fmt(g.freeWorth)}`);
const sum = out.reduce((t, g) => t + g.result, 0);
const free = out.reduce((t, g) => t + g.freeWorth, 0);
console.log(`total result ${fmt(sum)}; free takes worth ${fmt(free)}`);
// Market account channels not attributed to goods (transfers).
const att = new Set(["rural.grainPayable", "rural.goodsPayable", "craft.consignmentSettle", "market.burgPurchase", "market.burgSale", "household.textiles", "slaughter.farmgate", "slaughter.sale", "fodder.sale", "salt.livestockSale", "minting.coin", "foodProcessing.ruralPurchase", "household.freeGoodsTown", "food.farmgate", "food.stapleSale", "rural.goodsPurchase", "rural.liveAnimalPurchase", ...Object.keys(SINGLE)]);
const other = {};
for (const r of window) for (const [k, v] of Object.entries(r.channels)) if (!att.has(k)) other[k] = (other[k] ?? 0) + v;
console.log("other market channels:", Object.entries(other).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 14).map(([k, v]) => `${k} ${fmt(v)}`).join("; "));
