/**
 * Why towns go cold, from probe.mts outputs. Usage: node cold.mjs <out.jsonl>...
 * For the last 12 months: the cold deaths of towns whose income covers the needs of life; the budget of the towns that
 * went cold; the cold deaths by calendar month; and, where the market's fuel was recorded, whether any was left.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const NEEDS = ["-food.urbanFlour", "-food.urbanRetail", "-heating.fuel", "-heating.coal", "-textile.householdBuy"];
for (const file of process.argv.slice(2)) {
  const [head, ...all] = readFileSync(file, "utf8").trim().split("\n").map(row => JSON.parse(row));
  const at = Object.fromEntries(head.columns.map((name, i) => [name, i]));
  const towns = new Map();
  const season = {};
  const stock = { empty: 0, left: 0 };
  let deaths = 0;
  for (const month of all.slice(-12))
    for (const row of month.rows) {
      const town = towns.get(row[0]) ?? { needs: 0, fuel: 0, people: 0, cold: 0, money: {}, income: 0 };
      const cold = month.vital[row[0]]?.cold ?? 0;
      town.needs += row[at.foodBill] + row[at.fuelBill] + row[at.clothesBill] + row[at.blanketBill];
      town.fuel += row[at.fuelBill];
      town.people += row[at.people] / 12;
      town.cold += cold;
      for (const [key, value] of Object.entries(month.money[row[0]] ?? {})) {
        town.money[key] = (town.money[key] ?? 0) + value;
        if (key[0] === "+") town.income += value;
      }
      towns.set(row[0], town);
      deaths += cold;
      season[month.calendarMonth] = Math.round((season[month.calendarMonth] ?? 0) + cold);
      // Exposure is set by the month's settlement, together with the stock it leaves.
      if (at.fuelStock && row[at.coldExposure] > 0)
        stock[row[at.fuelStock] < 0.01 ? "empty" : "left"] += row[at.coldExposure] * row[at.people];
    }
  const list = [...towns.values()];
  const cold = list.filter(town => town.cold > 0);
  const sum = (rows, pick) => rows.reduce((total, row) => total + (pick(row) || 0), 0);
  const viable = sum(cold.filter(town => town.income >= town.needs), town => town.cold);
  console.log(`## ${basename(file)}: ${Math.round(deaths)} cold deaths in ${cold.length} towns`);
  if (!cold.length) continue;
  console.log(`in towns with income >= needs: ${((viable / deaths) * 100).toFixed(0)}%`);
  console.log(`by calendar month after the settlement: ${JSON.stringify(season)}`);
  if (at.fuelStock)
    console.log(`exposure x people with the market's fuel gone: ${((stock.empty / (stock.empty + stock.left)) * 100).toFixed(0)}%`);
  const people = sum(cold, town => town.people);
  const spent = {};
  for (const town of cold) for (const [key, value] of Object.entries(town.money)) if (key[0] === "-") spent[key] = (spent[key] ?? 0) + value / people;
  const per = value => (value / people).toFixed(3);
  console.log(`cold towns, SP a head: income ${per(sum(cold, t => t.income))}, needs ${per(sum(cold, t => t.needs))}, fuel need ${per(sum(cold, t => t.fuel))}`);
  console.log(`  other than food, fuel and cloth: ${Object.entries(spent).filter(([key]) => !NEEDS.includes(key)).reduce((total, [, value]) => total - value, 0).toFixed(3)}`);
  console.log(`  ${Object.entries(spent).sort((a, b) => a[1] - b[1]).slice(0, 9).map(([key, value]) => `${key} ${value.toFixed(3)}`).join(", ")}\n`);
}
