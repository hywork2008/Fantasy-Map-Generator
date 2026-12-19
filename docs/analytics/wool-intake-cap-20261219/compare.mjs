// Before/after of the wool intake cap (docs/plan/labor-per-good.md §10.35), from goodMoneyProbe.mts output.
// Month 36: the markets' cash, payables, household receivables, net, farm purses, town treasuries, people.
// Year 3 (months 25-36): wool bought from the farms (paid, lots, per lot), wool received, wool stock change,
// wool result, and the result of all goods (as goodMoneySummary.mjs: received − paid + stock worth change).
// Usage: node <this> <before.jsonl> <after.jsonl>
import { readFileSync } from "node:fs";

const PAYABLES = ["craft", "ruralGrain", "ruralGoods", "titheGrain", "salt", "trade", "ruralHay"];
const RECEIVABLES = ["ruralGoodsReceivable", "townGoods"];
const SINGLE = { "salt.finance": "Salt", "hay.consignmentProceeds": "Fodder", "extraction.mineHead": "(mines)" };
const read = file =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map(line => JSON.parse(line));
const sum = (obj, keys) => keys.reduce((t, k) => t + (obj?.[k] ?? 0), 0);

function measure(file) {
  const lines = read(file);
  const rows = lines.slice(1);
  const end = rows[35];
  const start = rows[23];
  const payables = sum(end.claims, PAYABLES);
  const receivables = sum(end.claims, RECEIVABLES);
  let woolPaid = 0;
  let woolLots = 0;
  let woolReceived = 0;
  let total = 0;
  for (const r of rows.filter(r => r.month >= 25 && r.month <= 36)) {
    for (const [key, [amount, units]] of Object.entries(r.goods)) {
      const [name, channel] = key.split("|");
      if (channel === "household.freeTake") continue;
      total += amount;
      if (name !== "Wool") continue;
      if (channel === "rural.goodsPurchase") {
        woolPaid -= amount;
        woolLots += units;
      } else if (amount > 0) woolReceived += amount;
    }
    for (const channel of Object.keys(SINGLE)) total += r.channels[channel] ?? 0;
  }
  const names = new Set([...Object.keys(start.stockWorth), ...Object.keys(end.stockWorth)]);
  for (const name of names) total += (end.stockWorth[name] ?? 0) - (start.stockWorth[name] ?? 0);
  const woolStock = (end.stockWorth.Wool ?? 0) - (start.stockWorth.Wool ?? 0);
  const woolOther = rows
    .filter(r => r.month >= 25 && r.month <= 36)
    .flatMap(r => Object.entries(r.goods))
    .filter(([key]) => key.startsWith("Wool|") && !key.endsWith("rural.goodsPurchase"))
    .reduce((t, [, [amount]]) => t + amount, 0);
  return {
    cash: end.cash,
    payables,
    receivables,
    net: end.cash + receivables - payables,
    ruralWealth: end.extras?.ruralWealth,
    townTreasury: end.extras?.townTreasury,
    ruralPeople: end.extras?.ruralPeople,
    townPeople: end.extras?.townPeople,
    silver: end.stockWorth["Silver Ingot"] ?? 0,
    woolPaid,
    woolLots,
    woolPerLot: woolPaid / woolLots,
    woolReceived,
    woolResult: woolOther - woolPaid + woolStock,
    total
  };
}

const before = measure(process.argv[2]);
const after = measure(process.argv[3]);
const fmt = v => (typeof v === "number" ? (Math.abs(v) >= 1000 ? Math.round(v).toString() : v.toFixed(2)) : String(v));
for (const key of Object.keys(before)) console.log(`${key}\t${fmt(before[key])}\t${fmt(after[key])}`);
