// Before and after of probe.mts by map (docs/plan/money-nengu-japan.md §4). SP; "a head" = everyone, a year.
// Usage: node summary.mjs [--year N] <out.jsonl> ...
import { readFileSync } from "node:fs";
const args = process.argv.slice(2);
const year = args[0] === "--year" ? Number(args.splice(0, 2)[1]) : 3;
const KG = 200 / 0.43;
const r = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const columns = {};
for (const file of args) {
  const rows = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
  const [first, row, last] = [rows[0], rows.find(x => x.year === year), rows.at(-1)];
  const { flows: f, holders: h, cash } = row;
  const all = row.people.rural + row.people.town;
  const money = x => Object.entries(x).reduce((a, [k, v]) => (k === "stocks" ? a : a + v), 0);
  const kg = v => r((v / row.people.rural / f.rice) * KG, 1);
  const get = (kind, label) => cash[kind]?.[label] ?? 0;
  columns[file.split("/").at(-1).replace(".jsonl", "")] = {
    "land tax sold, rice kg a country head": kg(f.landTaxDue ?? 0),
    "tithe sold, rice kg a country head": kg(f.titheDue),
    "cash rent, rice kg a country head": kg(f.rent),
    "all dues, rice kg a country head": kg((f.landTax ?? 0) + f.tithe + f.rent),
    "families' grain sales, 1000s": r((get("ruralHousehold", "food.farmgate") + get("ruralHousehold", "rural.grainRepay")) / 1000, 0),
    "country spending in towns, 1000s": r(-get("ruralHousehold", "household.ruralInTowns") / 1000, 0),
    "lords' spending, 1000s": r(f.lordSpent / 1000, 0),
    "town food unmet, no money %": r((100 * f.noMoney) / f.need),
    "town food unmet, no stock %": r((100 * f.noStock) / f.need),
    "struck a year, 1000s": r(f.minted / 1000, 1),
    "money a head, start": r(money(first.holders) / (first.people.rural + first.people.town), 3),
    "money a head": r(money(h) / all, 3),
    "money a head, kan of coin": r((money(h) / all) * 2.8),
    [`all money, year ${last.year} / start`]: r(money(last.holders) / money(first.holders), 3),
    ...Object.fromEntries(Object.entries(h).map(([k, v]) => [`  ${k}, 1000s`, r(v / 1000, 0)])),
    "poorest market's balance + houses, a townsman": r(Math.min(...row.markets.map(m => (m.balance + m.houses) / m.townPeople)), 3),
    markets: row.markets.map(m => `${m.area}:${r(m.balance / 1000, 0)}/${r(m.houses / m.townPeople, 2)}`).join(" ")
  };
}
const names = Object.keys(columns);
console.log(["", ...names].join("\t"));
const labels = [...new Set(names.flatMap(n => Object.keys(columns[n])))];
for (const label of labels) console.log([label, ...names.map(n => columns[n][label] ?? "-")].join("\t"));
