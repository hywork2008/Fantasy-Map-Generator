// Summary of probe.mts by map (docs/plan/wages-rice-price-japan.md). Money in SP; "a head" = a town's inhabitant a year.
// Usage: node summary.mjs [--year N] <out.jsonl> ...
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const year = args[0] === "--year" ? Number(args.splice(0, 2)[1]) : 3;
const sum = values => values.reduce((a, b) => a + b, 0);
const r = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const columns = {};
for (const file of args) {
  const row = readFileSync(file, "utf8").trim().split("\n").slice(1).map(line => JSON.parse(line)).find(entry => entry.year === year);
  if (!row) continue;
  const { markets, towns, crafts, allCash } = row;
  const need = sum(markets.map(m => m.need));
  const byNeed = key => sum(markets.map(m => m[key] * m.need)) / need;
  const people = sum(towns.map(t => t.people));
  const flows = {};
  for (const town of towns) for (const [key, value] of Object.entries(town.cash)) flows[key] = (flows[key] ?? 0) + value;
  const work = sum(Object.values(crafts).map(c => c.atTownWage));
  const kyoto = towns.reduce((a, b) => (b.people > a.people ? b : a));
  const income = town => sum(Object.values(town.cash).filter(v => v > 0));
  const column = {
    "Grain price": r(byNeed("grain")),
    "Rice price": r(byNeed("rice")),
    "town wage, rice kg a day": r(byNeed("wageKg")),
    "craft wages / work at town wage": r(allCash.urbanHousehold["craft.wages"] / work),
    "town food unmet, no money %": r((100 * sum(markets.map(m => m.noMoney))) / need),
    "town food unmet, no stock %": r((100 * sum(markets.map(m => m.noStock))) / need),
    "worst market, no money %": r(100 * Math.max(...markets.map(m => m.noMoney / m.need))),
    "town income a head": r(sum(towns.map(income)) / people, 3),
    "  craft wages a head": r(flows["craft.wages"] / people, 3),
    "  building wages a head": r((flows["construction.wages"] ?? 0) / people, 3),
    "food paid a head": r(-(flows["food.urbanRetail"] ?? 0) / people, 3),
    "town purses a head": r(sum(towns.map(t => t.purse)) / people, 3),
    "town treasuries a head": r(sum(towns.map(t => t.treasury)) / people, 3),
    "market purses, 1000s": r(sum(markets.map(m => m.purse)) / 1000, 0),
    "country purses, 1000s": r(sum(markets.map(m => m.rural)) / 1000, 0),
    "craft work, points": r(sum(Object.values(crafts).map(c => c.work)), 0),
    "largest town, people": r(kyoto.people, 0),
    "  its area": kyoto.area,
    "  its income a head": r(income(kyoto) / kyoto.people, 3),
    "  its purse a head": r(kyoto.purse / kyoto.people, 3),
    "towns with under a month's food in the purse": towns.filter(t => t.purse / t.people < 0.03).length + "/" + towns.length
  };
  columns[file.split("/").at(-1).replace(".jsonl", "")] = column;
}
const names = Object.keys(columns);
console.log(["", ...names].join("\t"));
for (const label of Object.keys(columns[names[0]])) console.log([label, ...names.map(n => columns[n][label])].join("\t"));
