/**
 * Tables of the P2 probe. Usage: node summary.mjs <after.jsonl> [<before.jsonl>]
 *
 * For each year: what the towns hold of their bedding and clothes (weighted by people, at the year's end), the share of
 * the steady need bought, and the deaths of cold by cause. With a `before` output, the same year's side effects. Then the
 * last year by purse band, with where the holdings settle if the year's buying goes on:
 * settled share = bought / steady need, at most 1; its cold is the winter's coldness times the loss it gives.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const BANDS = [1, 2, 3, 6, Infinity];
/** The defaults of heldTextileHarmShare, blanketColdWeight, clothesColdWeight and coldElderDeathRate. */
const HARM = 0.75;
const WEIGHT = { blankets: 0.5, clothes: 0.4 };
const ELDER_RATE = 0.1;

const total = (list, pick) => list.reduce((sum, item) => sum + (pick(item) || 0), 0);
const fixed = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : "-");
const percent = (value, digits = 0) => (Number.isFinite(value) ? `${fixed(value * 100, digits)}%` : "-");
const table = (head, rows) => {
  for (const row of [head, head.map((_, i) => (i ? "---:" : "---")), ...rows]) console.log(`| ${row.join(" | ")} |`);
  console.log();
};

function read(file) {
  const [head, ...months] = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map(row => JSON.parse(row));
  const years = [];
  for (let at = 0; at + 12 <= months.length; at += 12) {
    const towns = new Map();
    for (const month of months.slice(at, at + 12))
      for (const row of month.rows) {
        const cell = Object.fromEntries(head.columns.map((name, i) => [name, row[i]]));
        const town = towns.get(cell.id) ?? { sum: {}, vital: {}, cells: [] };
        for (const [key, value] of Object.entries(cell)) town.sum[key] = (town.sum[key] ?? 0) + value;
        for (const [key, value] of Object.entries(month.vital[cell.id] ?? {}))
          town.vital[key] = (town.vital[key] ?? 0) + value;
        town.cells.push(cell);
        town.last = cell;
        towns.set(cell.id, town);
      }
    years.push([...towns.values()]);
  }
  return years;
}

const years = read(process.argv[2]);
const before = process.argv[3] ? read(process.argv[3]) : [];
const personYears = list => total(list, t => t.sum.people) / 12;
const share = (list, got, need) => total(list, t => t.sum[got]) / total(list, t => t.sum[need]);
const held = (list, key) => total(list, t => t.last[key] * t.last.people) / total(list, t => t.last.people);
const rate = (list, reason) => fixed((total(list, t => t.vital[reason]) / personYears(list)) * 1000, 3);
const thin = (list, key) =>
  total(
    list.filter(t => t.last[key] < HARM),
    t => t.last.people
  ) / total(list, t => t.last.people);

console.log(`## ${basename(process.argv[2])}\n`);
table(
  ["year", "blankets held", "clothes held", "people under 0.75: blankets", "clothes", "blankets bought", "clothes bought", "cold /1000", "of fuel", "of textiles"],
  years.map((list, i) => [
    i + 1,
    percent(held(list, "heldBlankets")),
    percent(held(list, "heldClothes")),
    percent(thin(list, "heldBlankets"), 1),
    percent(thin(list, "heldClothes"), 1),
    percent(share(list, "blanketGot", "blanketNeed")),
    percent(share(list, "clothesGot", "clothesNeed")),
    rate(list, "cold"),
    rate(list, "coldFuel"),
    rate(list, "coldTextiles")
  ])
);

/** Yearly deaths per 1,000 of cold if the town went on buying as in the year: fuel as measured, textiles settled. */
function settledDeaths(town) {
  const loss = (kind, got, need) => {
    if (!(town.sum[need] > 0)) return 0;
    return WEIGHT[kind] * Math.max(0, (HARM - Math.min(1, town.sum[got] / town.sum[need])) / HARM);
  };
  const textiles =
    1 - (1 - loss("blankets", "blanketGot", "blanketNeed")) * (1 - loss("clothes", "clothesGot", "clothesNeed"));
  const weight = town.sum.elders + 0.5 * town.sum.children + 0.1 * town.sum.adults;
  const heldLoss = (kind, value) => WEIGHT[kind] * Math.max(0, (HARM - value) / HARM);
  let exposure = 0;
  for (const cell of town.cells) {
    if (!(cell.coldness > 0)) continue;
    const now = 1 - (1 - heldLoss("blankets", cell.heldBlankets)) * (1 - heldLoss("clothes", cell.heldClothes));
    const fuel = Math.max(0, 1 - (1 - Math.min(1, cell.coldExposure / cell.coldness)) / (1 - now));
    exposure += cell.coldness * (1 - fuel) * textiles;
  }
  return ((exposure / 12) * ELDER_RATE * weight) / 12;
}

const last = years.at(-1);
console.log("Last year by purse (months of food and fuel). Settled: if the year's buying went on.\n");
table(
  ["purse", "towns", "people", "blankets held", "bought", "clothes held", "bought", "cold /1000: fuel", "textiles", "textiles, settled"],
  [...BANDS.map((top, i) => [`${i ? BANDS[i - 1] : 0}-${top}`, i ? BANDS[i - 1] : 0, top]), ["all", 0, Infinity]].map(
    ([label, from, top]) => {
      const list = last.filter(t => {
        const band = t.sum.purse / (t.sum.foodBill + t.sum.fuelBill);
        return band >= from && (band < top || top === Infinity);
      });
      if (!list.length) return [label, 0, ...new Array(8).fill("-")];
      return [
        label,
        list.length,
        percent(personYears(list) / personYears(last), 1),
        percent(held(list, "heldBlankets")),
        percent(share(list, "blanketGot", "blanketNeed")),
        percent(held(list, "heldClothes")),
        percent(share(list, "clothesGot", "clothesNeed")),
        rate(list, "coldFuel"),
        rate(list, "coldTextiles"),
        fixed((total(list, settledDeaths) / personYears(list)) * 1000, 3)
      ];
    }
  )
);

if (before.length) {
  const at = Math.min(before.length, years.length) - 1;
  const change = key => {
    const [a, b] = [before[at], years[at]].map(list => total(list, t => t.sum[key]));
    return `${fixed((b / a - 1) * 100, 2)}%`;
  };
  const keys = ["people", "purse", "treasury", "foodBill", "fuelBill", "clothesBill", "blanketBill", "clothesGot", "blanketGot"];
  console.log(`Year ${at + 1} against ${process.argv[3]}:\n`);
  table(keys, [keys.map(change)]);
}
