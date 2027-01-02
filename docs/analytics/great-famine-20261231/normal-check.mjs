/**
 * Normal years before and after a change, a year a row. Usage: node normal-check.mjs <before normal.jsonl> <after normal.jsonl>
 * docs/plan/great-famine-mortality.md §5: year 3 within 2% a head for deaths, town people and purses; food short under 1%.
 */
import { readFileSync } from "node:fs";

const [before, after] = process.argv.slice(2).map(path => {
  const [head, ...lines] = readFileSync(path, "utf8").trim().split("\n");
  const h = JSON.parse(head);
  const at = columns => Object.fromEntries(columns.map((c, i) => [c, i]));
  const [t, c, m] = [at(h.columns), at(h.cellColumns), at(h.marketColumns)];
  // A column an older run did not record counts as none.
  const sum = (rows, i) => (i === undefined ? 0 : rows.reduce((total, row) => total + row[i], 0));
  return lines.map(line => {
    const month = JSON.parse(line);
    const deaths = Object.values(month.vital).reduce((total, row) => {
      for (const [reason, people] of Object.entries(row)) if (!reason.startsWith("birth")) total += people;
      return total;
    }, 0);
    const need = sum(month.cells, c.needed);
    const town = sum(month.rows, t.people);
    const rural = sum(month.cells, c.people);
    return {
      town, rural, deaths, need,
      ruralDeaths: sum(month.cells, c.age) + sum(month.cells, c.childhood) + sum(month.cells, c.crowding) + sum(month.cells, c.hunger) + sum(month.cells, c.childhoodWeak),
      purse: sum(month.rows, t.purse), treasury: sum(month.rows, t.treasury),
      townNeed: sum(month.rows, t.foodNeed), townEaten: sum(month.rows, t.foodEaten),
      eaten: sum(month.cells, c.fromLarder) + sum(month.cells, c.fromMarket), fromMarket: sum(month.cells, c.fromMarket),
      larder: sum(month.cells, c.larder), ruralPurse: sum(month.markets, m.ruralPurse), granary: sum(month.markets, m.granary),
      price: month.markets.reduce((total, row) => total + row[m.price], 0) / month.markets.length,
      bill: month.markets.reduce((total, row) => total + row[m.ruralFromMarket] * row[m.price], 0), paid: sum(month.markets, m.ruralPaid)
    };
  });
});
const total = (months, key) => months.reduce((sum, month) => sum + month[key], 0);
const VALUES = {
  "town people": m => total(m, "town") / 12,
  "country people": m => total(m, "rural") / 12,
  "town deaths /1000": m => (12000 * total(m, "deaths")) / total(m, "town"),
  "country deaths /1000": m => (12000 * total(m, "ruralDeaths")) / total(m, "rural"),
  "town purse a head": m => total(m, "purse") / total(m, "town"),
  "town treasury a head": m => total(m, "treasury") / total(m, "town"),
  "country purse a head": m => total(m, "ruralPurse") / total(m, "rural"),
  "staple price": m => total(m, "price") / 12,
  "granary, months of town need": m => total(m, "granary") / total(m, "townNeed"),
  "least larder, months": m => Math.min(...m.map(month => month.larder / month.need)),
  "town food short %": m => 100 * (1 - total(m, "townEaten") / total(m, "townNeed")),
  "country food short %": m => 100 * (1 - total(m, "eaten") / total(m, "need")),
  "country from market %": m => (100 * total(m, "fromMarket")) / total(m, "need"),
  "of it unpaid %": m => 100 * (1 - total(m, "paid") / Math.max(1e-9, total(m, "bill")))
};
for (const [name, of] of Object.entries(VALUES))
  console.log(
    name.padEnd(30),
    [1, 2, 3, 4, 5].map(year => {
      const [a, b] = [before, after].map(run => of(run.slice(12 * year - 12, 12 * year)));
      return `${a.toPrecision(4)} -> ${b.toPrecision(4)}${name.includes("%") || name.includes("least") ? "" : ` (${((b / a - 1) * 100).toFixed(1)}%)`}`;
    }).join(" | ")
  );
