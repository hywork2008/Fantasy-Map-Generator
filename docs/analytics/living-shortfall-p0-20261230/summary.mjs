/**
 * Tables of probe.mts. Usage: node summary.mjs <out.jsonl>...
 *
 * Counted for each year of 12 months (the bands and the budget for the last one):
 * - deaths per 1,000 town people and year, by reason (townVitalObserver.ts).
 * - needs of life = food + fuel at the year's mean temperature + clothes + blankets, the full need at the month's price.
 * - income = every credit of the household purse; dues = what the state, the water rate and old debts take from it.
 * - a town is not viable when income / needs < 1.
 * - purse band = the year's mean purse / the year's mean month of food and fuel.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const DUES = ["-household.stateDraw", "-water.cleaningTax", "-household.townGoodsRepay"];
const REASONS = ["age", "childhood", "crowding", "hunger", "cold", "water", "birth", "birthForgone"];
const BANDS = [1, 2, 3, 6, Infinity];
const COVERS = [0.8, 1, 1.2, 1.5, 2, Infinity];
const fixed = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : "-");
const line = cells => console.log(`| ${cells.join(" | ")} |`);
const table = (head, rows) => {
  line(head);
  line(head.map((_, i) => (i ? "---:" : "---")));
  rows.forEach(line);
  console.log();
};
const total = (list, pick) => list.reduce((sum, item) => sum + (pick(item) || 0), 0);

function townYears(months, columns) {
  const byId = new Map();
  for (const month of months)
    for (const row of month.rows) {
      const cell = Object.fromEntries(columns.map((name, i) => [name, row[i]]));
      const town = byId.get(cell.id) ?? {
        id: cell.id,
        months: 0,
        sum: {},
        vital: {},
        money: {},
        coldMonths: 0,
        hungryMonths: 0,
        lowFood: 0,
        first: cell
      };
      for (const [key, value] of Object.entries(cell)) town.sum[key] = (town.sum[key] ?? 0) + value;
      town.months++;
      town.last = cell;
      if (cell.coldExposure > 0) town.coldMonths++;
      if (cell.foodNeed > 0 && cell.foodEaten < cell.foodNeed * 0.99) town.hungryMonths++;
      if (cell.foodSecurity < 0.85) town.lowFood++;
      for (const from of ["vital", "money"])
        for (const [key, value] of Object.entries(month[from][cell.id] ?? {}))
          town[from][key] = (town[from][key] ?? 0) + value;
      byId.set(cell.id, town);
    }
  return [...byId.values()].map(town => {
    const { sum, money } = town;
    const needs = sum.foodBill + sum.fuelBill + sum.clothesBill + sum.blanketBill;
    const income = total(Object.entries(money), ([key, value]) => (key[0] === "+" ? value : 0));
    const dues = -total(DUES, key => money[key]);
    return {
      ...town,
      people: sum.people / town.months,
      personYears: sum.people / 12,
      needs,
      income,
      dues,
      cover: income / needs,
      band: sum.purse / (sum.foodBill + sum.fuelBill)
    };
  });
}

for (const file of process.argv.slice(2)) {
  const [head, ...months] = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map(row => JSON.parse(row));
  console.log(`## ${basename(file)} (${head.map}, harvest ${head.harvest}%)\n`);
  const years = [];
  for (let at = 0; at === 0 || at + 12 <= months.length; at += 12)
    years.push(townYears(months.slice(at, at + 12), head.columns));

  table(
    [
      "year",
      "people",
      "purse",
      ...REASONS.map(reason => `${reason} /1000`),
      "cold deaths",
      "hunger deaths",
      "cold towns",
      "hungry towns",
      "towns < 0.85",
      "short food",
      "income/needs",
      "not viable",
      "their people"
    ],
    years.map((list, i) => {
      const people = total(list, t => t.personYears);
      const poor = list.filter(t => t.cover < 1);
      return [
        i + 1,
        Math.round(total(list, t => t.people)),
        Math.round(total(list, t => t.last.purse)),
        ...REASONS.map(reason => fixed((total(list, t => t.vital[reason]) / people) * 1000, 3)),
        Math.round(total(list, t => t.vital.cold)),
        Math.round(total(list, t => t.vital.hunger)),
        list.filter(t => t.coldMonths).length,
        list.filter(t => t.hungryMonths).length,
        list.filter(t => t.lowFood).length,
        `${fixed((1 - total(list, t => t.sum.foodEaten) / total(list, t => t.sum.foodNeed)) * 100)}%`,
        fixed(total(list, t => t.income) / total(list, t => t.needs)),
        `${poor.length}/${list.length}`,
        `${fixed((total(poor, t => t.people) / total(list, t => t.people)) * 100, 1)}%`
      ];
    })
  );

  const last = years.at(-1);
  const everyone = total(last, t => t.people);
  const HEAD = [
    "towns",
    "people",
    "income/head",
    "needs/head",
    "income/needs",
    "less dues",
    "not viable",
    "clothes",
    "blankets",
    "cold towns",
    "cold /1000",
    "hunger /1000",
    "water /1000",
    "purse change/head"
  ];
  const group = (label, test) => {
    const list = last.filter(test);
    if (!list.length) return [label, 0, ...new Array(HEAD.length - 1).fill("-")];
    const people = total(list, t => t.personYears);
    const needs = total(list, t => t.needs);
    const share = (got, need) => `${fixed((total(list, t => t.sum[got]) / total(list, t => t.sum[need])) * 100, 0)}%`;
    const deaths = reason => fixed((total(list, t => t.vital[reason]) / people) * 1000, 3);
    return [
      label,
      list.length,
      `${fixed((total(list, t => t.people) / everyone) * 100, 1)}%`,
      fixed(total(list, t => t.income) / people, 3),
      fixed(needs / people, 3),
      fixed(total(list, t => t.income) / needs),
      fixed(total(list, t => t.income - t.dues) / needs),
      list.filter(t => t.cover < 1).length,
      share("clothesGot", "clothesNeed"),
      share("blanketGot", "blanketNeed"),
      list.filter(t => t.coldMonths).length,
      deaths("cold"),
      deaths("hunger"),
      deaths("water"),
      fixed(total(list, t => t.last.purse - t.first.purse) / people, 3)
    ];
  };
  const banded = (title, edges, pick) => {
    console.log(`Last year, by ${title}:\n`);
    table(
      [title, ...HEAD],
      edges.map((top, i) => {
        const from = i ? edges[i - 1] : 0;
        return group(`${from}-${top}`, t => pick(t) >= from && pick(t) < top);
      })
    );
  };
  banded("purse (months of food and fuel)", BANDS, t => t.band);
  banded("income / needs of life", COVERS, t => t.cover);

  const channels = test => {
    const list = last.filter(test);
    const people = total(list, t => t.personYears);
    const sums = {};
    for (const town of list)
      for (const [key, value] of Object.entries(town.money)) sums[key] = (sums[key] ?? 0) + value / people;
    return sums;
  };
  const poor = channels(t => t.band < 3);
  const rich = channels(t => t.band >= 3);
  const size = key => Math.max(Math.abs(poor[key] ?? 0), Math.abs(rich[key] ?? 0));
  console.log("Last year, SP a head by channel, towns with a purse under 3 months and the others:\n");
  table(
    ["channel", "under 3", "3 and over"],
    [...new Set([...Object.keys(poor), ...Object.keys(rich)])]
      .filter(key => size(key) >= 0.003)
      .sort((a, b) => size(b) - size(a))
      .map(key => [key, fixed(poor[key] ?? 0, 3), fixed(rich[key] ?? 0, 3)])
  );
  const townless = {};
  for (const month of months.slice(-12))
    for (const [key, value] of Object.entries(month.townless)) townless[key] = Math.round((townless[key] ?? 0) + value);
  console.log(`Purse moves without a town, last year (SP): ${JSON.stringify(townless)}\n`);

  // The strength of cold, from the ages of the people: a year's deaths at exposure 1, and what 1 °C is worth.
  const age = key => total(last, t => t.sum[key]) / total(last, t => t.sum.people);
  // Outputs before P1 have no rate in the header: it was 0.3.
  const atOne = (head.coldRate ?? 0.3) * (age("elders") + 0.5 * age("children") + 0.1 * age("adults"));
  const usual =
    total(last, t => (t.vital.age ?? 0) + (t.vital.childhood ?? 0) + (t.vital.water ?? 0)) /
    total(last, t => t.personYears);
  const winter = (atOne * 4) / 12 / usual;
  console.log(
    `Ages: children ${fixed(age("children"))}, adults ${fixed(age("adults"))}, elders ${fixed(age("elders"))}. Usual deaths ${fixed(usual * 1000, 1)}/1000.`
  );
  console.log(
    `4 months at 0 °C without heating: +${fixed(winter * 100, 0)}% deaths in the year; 1 °C colder through 4 such months: +${fixed((winter / 18) * 100, 1)}%.\n`
  );
  const coldest = last
    .filter(t => t.vital.cold > 0)
    .sort((a, b) => b.vital.cold / b.people - a.vital.cold / a.people)
    .slice(0, 5);
  table(
    ["coldest towns", "people", "cold deaths /1000", "income/needs", "purse months", "cold months"],
    coldest.map(t => [
      t.id,
      Math.round(t.people),
      fixed((t.vital.cold / t.people) * 1000, 1),
      fixed(t.cover),
      fixed(t.band, 1),
      t.coldMonths
    ])
  );
}
