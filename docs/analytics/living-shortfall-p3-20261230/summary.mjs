/**
 * The bad year against the normal one, from the P3 probe. Usage: node summary.mjs <normal.jsonl> <bad.jsonl>
 *
 * Yearly town deaths per 1,000 by reason in both runs, and how much more died in the bad run (all reasons). `strain` is
 * how far the income of the towns fell against the cost of the needs of life, the stand-in for a fall in real wages.
 * Then the months of the bad run around the shortage.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const REASONS = ["age", "childhood", "crowding", "hunger", "cold", "water", "childhoodWeak", "coldWeak", "waterWeak"];
const fixed = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : "-");
const table = (head, rows) => {
  for (const row of [head, head.map((_, i) => (i ? "---:" : "---")), ...rows]) console.log(`| ${row.join(" | ")} |`);
  console.log();
};

function read(file) {
  const [head, ...months] = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map(row => JSON.parse(row));
  const at = Object.fromEntries(head.columns.map((name, i) => [name, i]));
  return months.map(month => {
    const sum = pick => month.rows.reduce((total, row) => total + pick(row), 0);
    const of = key => sum(row => row[at[key]]);
    const people = of("people");
    const vital = {};
    for (const reasons of Object.values(month.vital))
      for (const [key, value] of Object.entries(reasons)) vital[key] = (vital[key] ?? 0) + value;
    let income = 0;
    for (const flows of Object.values(month.money))
      for (const [key, value] of Object.entries(flows)) if (key[0] === "+") income += value;
    return {
      month: month.month,
      people,
      vital,
      income,
      needs: of("foodBill") + of("fuelBill") + of("clothesBill") + of("blanketBill"),
      foodBill: of("foodBill"),
      short: 1 - of("foodEaten") / of("foodNeed"),
      security: sum(row => row[at.foodSecurity] * row[at.people]) / people,
      reserve: sum(row => row[at.bodyReserve] * row[at.people]) / people,
      weak: sum(row => (row[at.bodyReserve] < 0.7 ? row[at.people] : 0)) / people
    };
  });
}

const [normal, bad] = process.argv.slice(2, 4).map(read);
console.log(`## ${process.argv.slice(2, 4).map(file => basename(file)).join(" and ")}\n`);
const year = (months, n) => {
  const list = months.slice(12 * (n - 1), 12 * n);
  const total = pick => list.reduce((sum, month) => sum + pick(month), 0);
  const people = total(month => month.people) / 12;
  const rates = Object.fromEntries(REASONS.map(key => [key, (total(month => month.vital[key] ?? 0) / people) * 1000]));
  return {
    rates,
    all: Object.values(rates).reduce((sum, value) => sum + value, 0),
    forgone: (total(month => month.vital.birthForgone ?? 0) / people) * 1000,
    cover: total(month => month.income) / total(month => month.needs)
  };
};
table(
  ["year", "run", ...REASONS, "all deaths /1000", "births forgone", "income/needs"],
  [1, 2, 3].flatMap(n =>
    [["normal", normal], ["bad", bad]].map(([label, months]) => {
      const y = year(months, n);
      return [n, label, ...REASONS.map(key => fixed(y.rates[key], 3)), fixed(y.all, 2), fixed(y.forgone, 3), fixed(y.cover)];
    })
  )
);
table(
  ["year", "deaths against normal", "strain (income/needs)"],
  [2, 3].map(n => {
    const [a, b] = [year(normal, n), year(bad, n)];
    return [n, `${fixed((b.all / a.all - 1) * 100, 1)}%`, `${fixed((b.cover / a.cover - 1) * 100, 0)}%`];
  })
);
const deaths = month => REASONS.reduce((sum, key) => sum + (month.vital[key] ?? 0), 0) / month.people;
const extra = (from, to) => {
  const sum = months => months.slice(from - 1, to).reduce((total, month) => total + deaths(month), 0);
  return (sum(bad) / sum(normal) - 1) * 100;
};
let worst = [0, 0];
for (let from = 13; from + 11 <= Math.min(bad.length, normal.length); from++)
  if (extra(from, from + 11) > worst[1]) worst = [from, extra(from, from + 11)];
console.log(`Worst 12 months: from month ${worst[0]}, +${fixed(worst[1], 1)}% deaths.\n`);
table(
  ["month", "short food", "food security", "body reserve", "people under 0.7", "food bill against normal", "deaths against normal"],
  bad
    .filter(month => month.month >= 20)
    .map(month => {
      const same = normal[month.month - 1];
      return [
        month.month,
        `${fixed(month.short * 100, 1)}%`,
        fixed(month.security, 3),
        fixed(month.reserve, 3),
        `${fixed(month.weak * 100, 0)}%`,
        `x${fixed(month.foodBill / month.people / (same.foodBill / same.people))}`,
        `${fixed((deaths(month) / deaths(same) - 1) * 100, 1)}%`
      ];
    })
);
