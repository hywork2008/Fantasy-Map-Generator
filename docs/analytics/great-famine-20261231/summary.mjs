/**
 * What a famine of three bad harvests cost town and countryside. Usage: node summary.mjs <dir> <seed> [case...]
 *
 * Reads <dir>/{normal,famine,mild}-<seed>.jsonl from probe.mts. Further deaths = deaths - (deaths a head in the same
 * month of the normal run) x people; "of the people" is against the people of month 12, before the first bad harvest.
 * Those who fled or crossed a border are counted apart and never as deaths.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, seed, ...wanted] = process.argv.slice(2);
const TOWN_REASONS = ["age", "childhood", "crowding", "hunger", "cold", "water", "childhoodWeak", "coldWeak", "waterWeak"];
const RURAL_REASONS = ["age", "childhood", "crowding", "hunger", "childhoodWeak"];
const fixed = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : "-");
const pct = (part, whole, digits = 1) => `${fixed((part / whole) * 100, digits)}%`;
const change = (value, base, digits = 1) => `${value >= base ? "+" : ""}${fixed((value / base - 1) * 100, digits)}%`;
const table = (head, rows) => {
  for (const row of [head, head.map((_, i) => (i ? "---:" : "---")), ...rows]) console.log(`| ${row.join(" | ")} |`);
  console.log();
};
const index = columns => Object.fromEntries(columns.map((column, i) => [column, i]));

/** One month's sums, so that the big files are read once. */
function digest(month, at) {
  const { town, cell, market } = at;
  const out = { month: month.month, harvest: month.harvest, queue: month.queue, reasons: {}, ruralReasons: {} };
  // A column an older run did not record counts as none.
  const sum = (rows, i) => (i === undefined ? 0 : rows.reduce((total, row) => total + row[i], 0));
  out.town = sum(month.rows, town.people);
  out.townNeed = sum(month.rows, town.foodNeed);
  out.townEaten = sum(month.rows, town.foodEaten);
  out.purse = sum(month.rows, town.purse);
  out.reserve = month.rows.reduce((total, row) => total + row[town.bodyReserve] * row[town.people], 0);
  for (const row of Object.values(month.vital))
    for (const [reason, people] of Object.entries(row)) out.reasons[reason] = (out.reasons[reason] ?? 0) + people;
  out.townDeaths = TOWN_REASONS.reduce((total, reason) => total + (out.reasons[reason] ?? 0), 0);
  out.rural = sum(month.cells, cell.people);
  out.ruralNeed = sum(month.cells, cell.needed);
  out.ruralFromMarket = sum(month.cells, cell.fromMarket);
  out.ruralEaten = sum(month.cells, cell.fromLarder) + out.ruralFromMarket;
  out.larder = sum(month.cells, cell.larder);
  for (const reason of [...RURAL_REASONS, "birth", "moved"]) out.ruralReasons[reason] = sum(month.cells, cell[reason]);
  out.ruralDeaths = RURAL_REASONS.reduce((total, reason) => total + out.ruralReasons[reason], 0);
  // The staple's price weighed by the country people of each market.
  const people = new Map();
  for (const row of month.cells) people.set(row[cell.market], (people.get(row[cell.market]) ?? 0) + row[cell.people]);
  let weighed = 0;
  let weight = 0;
  for (const row of month.markets) {
    const w = people.get(row[market.id]) ?? 0;
    weighed += row[market.price] * w;
    weight += w;
  }
  out.price = weighed / weight;
  out.granary = sum(month.markets, market.granary);
  out.ruralBill = month.markets.reduce((total, row) => total + row[market.ruralFromMarket] * row[market.price], 0);
  for (const key of ["ruralPaid", "ruralPurse", "urbanBudgetGap", "urbanStockGap", "urbanNeed", "churchAlms"])
    out[key] = sum(month.markets, market[key]);
  out.states = month.states;
  return out;
}

function read(name) {
  const [head, ...lines] = readFileSync(join(dir, `${name}-${seed}.jsonl`), "utf8").trim().split("\n");
  const { columns, cellColumns, marketColumns, harvests } = JSON.parse(head);
  const at = { town: index(columns), cell: index(cellColumns), market: index(marketColumns) };
  const short = new Map();
  const months = lines.map(line => {
    const month = JSON.parse(line);
    const year = Math.ceil(month.month / 12);
    for (const row of month.cells) {
      const key = `${year}:${row[at.cell.id]}`;
      const cell = short.get(key) ?? { year, need: 0, short: 0, people: 0 };
      cell.need += row[at.cell.needed];
      cell.short += row[at.cell.needed] - row[at.cell.fromLarder] - row[at.cell.fromMarket];
      cell.people += row[at.cell.people] / 12;
      short.set(key, cell);
    }
    return digest(month, at);
  });
  return { harvests, months, short: [...short.values()] };
}

const normal = read("normal");
const names = (wanted.length ? wanted : ["famine", "mild"]).filter(name => existsSync(join(dir, `${name}-${seed}.jsonl`)));
const runs = Object.fromEntries(names.map(name => [name, read(name)]));
const years = Array.from({ length: Math.floor(normal.months.length / 12) }, (_, i) => i + 1);
const of = (run, year) => run.months.slice(12 * year - 12, 12 * year);
const total = (months, key) => months.reduce((sum, month) => sum + month[key], 0);
const start = normal.months[Math.min(12, normal.months.length) - 1];

function further(run, side) {
  let sum = 0;
  for (let i = 12; i < run.months.length; i++) {
    const [a, b] = [normal.months[i], run.months[i]];
    sum += b[`${side}Deaths`] - (a[`${side}Deaths`] / a[side]) * b[side];
  }
  return sum;
}
/** The State's record restarts each year and only grows within it: its highest value is the year's sum. */
function gone(run) {
  const byYear = new Map();
  for (const month of run.months.slice(12))
    for (const state of month.states) {
      if (state.year === undefined) continue;
      const key = `${state.id}:${state.year}`;
      const last = byYear.get(key) ?? { fled: 0, out: 0 };
      byYear.set(key, { fled: Math.max(last.fled, state.fled), out: Math.max(last.out, state.out) });
    }
  const all = [...byYear.values()];
  return { fled: all.reduce((sum, each) => sum + each.fled, 0), out: all.reduce((sum, each) => sum + each.out, 0) };
}

console.log(`## world-${seed}\n`);
console.log(`Month 12: ${Math.round(start.town)} townspeople, ${Math.round(start.rural)} in the countryside.\n`);
for (const name of names) {
  const run = runs[name];
  console.log(`### ${name}: harvests of years 2-4 ${run.harvests.join(", ")}%\n`);
  table(
    ["year", "harvest", "town food short", "country food short", "country from market", "of it unpaid", "price x normal", "town deaths /1000 normal", "famine", "country normal", "famine"],
    years.map(year => {
      const [a, b] = [of(normal, year), of(run, year)];
      const rate = (months, side) => fixed((total(months, `${side}Deaths`) / (total(months, side) / 12)) * 1000, 2);
      return [
        year,
        fixed(total(b, "harvest") / 12, 2),
        pct(total(b, "townNeed") - total(b, "townEaten"), total(b, "townNeed")),
        pct(total(b, "ruralNeed") - total(b, "ruralEaten"), total(b, "ruralNeed")),
        pct(total(b, "ruralFromMarket"), total(b, "ruralNeed")),
        pct(total(b, "ruralBill") - total(b, "ruralPaid"), total(b, "ruralBill")),
        fixed(total(b, "price") / total(a, "price"), 2),
        rate(a, "town"),
        rate(b, "town"),
        rate(a, "rural"),
        rate(b, "rural")
      ];
    })
  );
  const left = gone(run);
  const usual = gone(normal);
  const [town, rural] = [further(run, "town"), further(run, "rural")];
  table(
    ["from month 13", "people", "of the people at month 12"],
    [
      ["further deaths, towns", Math.round(town), pct(town, start.town, 2)],
      ["further deaths, countryside", Math.round(rural), pct(rural, start.rural, 2)],
      ["further deaths, both", Math.round(town + rural), pct(town + rural, start.town + start.rural, 2)],
      ["fled the countryside (normal run)", `${Math.round(left.fled)} (${Math.round(usual.fled)})`, pct(left.fled, start.rural, 2)],
      ["crossed a border (normal run)", `${Math.round(left.out)} (${Math.round(usual.out)})`, pct(left.out, start.town + start.rural, 2)]
    ]
  );
  console.log("Town deaths from month 13 above the normal run, by reason:\n");
  table(
    ["reason", "people", "of the townspeople at month 12"],
    TOWN_REASONS.map(reason => {
      let sum = 0;
      for (let i = 12; i < run.months.length; i++) {
        const [a, b] = [normal.months[i], run.months[i]];
        sum += (b.reasons[reason] ?? 0) - ((a.reasons[reason] ?? 0) / a.town) * b.town;
      }
      return [reason, Math.round(sum), pct(sum, start.town, 3)];
    })
  );
  console.log("Country people by how short of the staple their cell was over the year:\n");
  table(
    ["year", "under 1%", "1-10%", "10-25%", "25-50%", "over 50%"],
    years.map(year => {
      const cells = run.short.filter(cell => cell.year === year && cell.need > 0);
      const people = cells.reduce((sum, cell) => sum + cell.people, 0);
      const band = (from, to) =>
        pct(
          cells
            .filter(cell => cell.short / cell.need >= from && cell.short / cell.need < to)
            .reduce((sum, cell) => sum + cell.people, 0),
          people
        );
      return [year, band(-1, 0.01), band(0.01, 0.1), band(0.1, 0.25), band(0.25, 0.5), band(0.5, 2)];
    })
  );
  console.log("Every third month (deaths, births and people against the normal run, a head):\n");
  table(
    ["month", "town short", "for money", "for stock", "country short", "larder, months", "granary x normal", "price x normal", "country purse", "body reserve", "town deaths", "country deaths", "country births", "town people", "country people"],
    run.months
      .filter(month => month.month >= 12 && month.month % 3 === 0)
      .map(b => {
        const a = normal.months[b.month - 1];
        return [
          b.month,
          pct(b.townNeed - b.townEaten, b.townNeed),
          pct(b.urbanBudgetGap, b.urbanNeed),
          pct(b.urbanStockGap, b.urbanNeed),
          pct(b.ruralNeed - b.ruralEaten, b.ruralNeed),
          fixed(b.larder / b.ruralNeed),
          fixed(b.granary / a.granary, 2),
          fixed(b.price / a.price, 2),
          change(b.ruralPurse, a.ruralPurse, 0),
          fixed(b.reserve / b.town, 2),
          change(b.townDeaths / b.town, a.townDeaths / a.town, 0),
          change(b.ruralDeaths / b.rural, a.ruralDeaths / a.rural, 0),
          change(b.ruralReasons.birth / b.rural, a.ruralReasons.birth / a.rural, 0),
          change(b.town, a.town, 2),
          change(b.rural, a.rural, 2)
        ];
      })
  );
}
