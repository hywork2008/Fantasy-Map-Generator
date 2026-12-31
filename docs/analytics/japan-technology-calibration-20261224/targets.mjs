// The standard's measures (docs/plan/economy-calibration-standard-japan.md §3.1) by map, from the staples and wages probes.
// Usage: node targets.mjs [--year N] <dir>/<tag> ...   reads <dir>/<tag>-staples-<seed>.jsonl and <dir>/<tag>-wages-<seed>.jsonl
// SEEDS=4103,4105 names other maps than the three of 2026-12-23. Hokkaido left out of the field and people rows; harvests net of seed, as brown rice (staple-crops-japan.md §4.3).
import { existsSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const year = args[0] === "--year" ? Number(args.splice(0, 2)[1]) : 3;
const LOT_KG = 200 / 0.43;
const BROWN = { Rice: 1, Barley: 0.5, Wheat: 0.6, Millet: 0.5, Soybeans: 0.8, Buckwheat: 0.5 };
const TARGETS = { "people, 10,000s": 1430, "field ha a head": 0.15, "brown-rice kg/ha": 1380, "brown-rice kg a head": 207, "towns over 10,000 %": 5, "wage, rice kg a day": 5.9, "rice price": 1, "GDP a head, rice kg": 343, "agriculture in GDP %": 77 };
const sum = values => values.reduce((a, b) => a + b, 0);
const mean = values => sum(values) / values.length;
const read = file => readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
const columns = {};
for (const prefix of args)
  for (const seed of (process.env.SEEDS ?? "4102,4103,4104").split(",")) {
    if (!existsSync(`${prefix}-staples-${seed}.jsonl`)) continue;
    const rows = read(`${prefix}-staples-${seed}.jsonl`);
    const m = rows.slice(year * 12 - 11, year * 12 + 1);
    if (m.length < 12) continue;
    const get = key => mean(m.map(x => x.main[key]));
    const heads = get("rural") + get("town");
    const brown = sum(m.map(x => sum(Object.entries(x.main.harvestKg).map(([k, v]) => v * BROWN[k]))));
    const food = key => sum(m.map(x => x.foodLots[key] ?? 0));
    const flow = key => sum(m.map(x => x.valueAdded[key] ?? 0));
    const farm = sum(m.map(x => x.stapleValue)) + flow("ruralHarvest") + flow("clearanceSupply") + flow("livestockFeed");
    const industry = sum(["burgCraft", "ruralCraft", "mineSupply", "smelterSupply", "forestGlass", "forestTar", "hearthAsh", "vesselSalvage", "smelting", "recipeInput"].map(flow));
    const gdp = farm + industry + sum(m.map(x => x.services));
    const rice = mean(m.map(x => mean(x.prices.Rice)));
    const wages = existsSync(`${prefix}-wages-${seed}.jsonl`) ? read(`${prefix}-wages-${seed}.jsonl`).slice(1).find(x => x.year === year) : undefined;
    const last = m.at(-1);
    columns[`${prefix.split("/").at(-1)} ${seed}`] = {
      "people, 10,000s": (last.main.rural + last.main.town) / 1e4,
      "field ha a head": get("fieldHa") / heads,
      "brown-rice kg/ha": brown / get("fieldHa"),
      "brown-rice kg a head": brown / heads,
      "towns over 10,000 %": (100 * last.main.townOver10k) / (last.main.rural + last.main.town),
      "wage, rice kg a day": wages ? sum(wages.markets.map(x => x.wageKg * x.need)) / sum(wages.markets.map(x => x.need)) : Number.NaN,
      "rice price": rice,
      "GDP a head, rice kg": (gdp / mean(m.map(x => x.all.rural + x.all.town)) / rice) * LOT_KG,
      "agriculture in GDP %": (100 * farm) / gdp,
      "country food met %": (100 * food("ruralSupplied")) / food("ruralNeed"),
      "town food met %": (100 * food("urbanSupplied")) / food("urbanNeed"),
      "worst month, towns %": 100 * Math.min(...m.map(x => x.foodLots.urbanSupplied / x.foodLots.urbanNeed)),
      "farm days an adult": sum(m.map(x => x.main.days)) / get("adults"),
      "busiest month, needed / offered %": 100 * Math.max(...m.map(x => x.main.days / x.main.daysOffered)),
      "days short %": (100 * sum(m.map(x => x.main.daysShort))) / sum(m.map(x => x.main.days)),
      "cattle, 10,000s": (last.herds.Cattle ?? 0) / 1e4,
      "horses, 10,000s": (last.herds.Horses ?? 0) / 1e4,
      "feed met %": (100 * sum(m.map(x => x.feedEaten))) / sum(m.map(x => x.feedNeeded))
    };
  }
const names = Object.keys(columns);
const show = v => (Number.isFinite(v) ? String(Number(v.toPrecision(4))) : "-");
console.log(["", "target", ...names].join("\t"));
for (const label of Object.keys(columns[names[0]]))
  console.log([label, TARGETS[label] ?? "", ...names.map(n => `${show(columns[n][label])}${TARGETS[label] ? ` (${(columns[n][label] / TARGETS[label]).toFixed(2)})` : ""}`)].join("\t"));
