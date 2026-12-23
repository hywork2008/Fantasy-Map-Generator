// Summary of probe.mts by year and map (docs/analytics/japan-staples-20261223.md).
// Usage: node summary.mjs <out.jsonl> ...
// Harvests are net of seed. Brown-rice kg = kg x RICE_EQUIVALENT (staple-crops-japan.md §4.3). A head = country + town people.
// GDP as in wool-export-20261120/sectors.py: agriculture = staple eaten + other rural harvests + clearance - feed; industry =
// crafts, mines and smelters less inputs (negative here: slaughtered sheep cost more than the goods counted from them); services = service income + farm houses' rent. In kg of rice at the Rice price.
import { readFileSync } from "node:fs";

const LOT_KG = 200 / 0.43;
const RICE_EQUIVALENT = { Rice: 1, Barley: 0.5, Wheat: 0.6, Millet: 0.5, Soybeans: 0.8, Buckwheat: 0.5 };
const sum = values => values.reduce((a, b) => a + b, 0);
const mean = values => sum(values) / values.length;
const round = (value, digits = 0) => Math.round(value * 10 ** digits) / 10 ** digits;
const pct = value => `${round(value * 100, 1)}%`;

for (const file of process.argv.slice(2)) {
  const rows = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
  const out = {};
  for (let year = 1; year * 12 < rows.length; year++) {
    const months = rows.slice(year * 12 - 11, year * 12 + 1);
    const last = months.at(-1);
    const column = {};
    for (const part of ["main", "all"]) {
      const get = key => mean(months.map(m => m[part][key]));
      const crops = {};
      for (const m of months) for (const [crop, kg] of Object.entries(m[part].harvestKg)) crops[crop] = (crops[crop] ?? 0) + kg;
      const kg = sum(Object.values(crops));
      const brown = sum(Object.entries(crops).map(([crop, value]) => value * RICE_EQUIVALENT[crop]));
      const people = get("rural") + get("town");
      column[`${part}: country people, end`] = round(last[part].rural);
      column[`${part}: town people, end`] = round(last[part].town);
      column[`${part}: field ha`] = round(get("fieldHa"));
      column[`${part}: field ha a head`] = round(get("fieldHa") / people, 3);
      column[`${part}: kg/ha`] = round(kg / get("fieldHa"));
      column[`${part}: brown-rice kg/ha`] = round(brown / get("fieldHa"));
      column[`${part}: kg a head`] = round(kg / people);
      column[`${part}: brown-rice kg a head`] = round(brown / people);
      column[`${part}: rice share, kg`] = pct((crops.Rice ?? 0) / kg);
      column[`${part}: field without rice`] = pct(get("noRiceHa") / get("fieldHa"));
      column[`${part}: farm days/ha`] = round(sum(months.map(m => m[part].days)) / get("fieldHa"));
      column[`${part}: farm days an adult`] = round(sum(months.map(m => m[part].days)) / get("adults"));
      column[`${part}: days short`] = pct(sum(months.map(m => m[part].daysShort)) / sum(months.map(m => m[part].days)));
      column[`${part}: larder, months of eating`] = round(last[part].larderKg / ((last.foodLots.ruralNeed * LOT_KG * last[part].rural) / last.all.rural), 1);
      column[`${part}: people in towns`] = pct(last[part].town / (last[part].town + last[part].rural));
      column[`${part}: in towns over 10,000`] = pct(last[part].townOver10k / (last[part].town + last[part].rural));
    }
    const food = key => sum(months.map(m => m.foodLots[key] ?? 0));
    const own = sum(months.map(m => sum(Object.values(m.all.harvestKg))));
    column["ledger harvest / this count"] = round((sum(Object.values(ledgerYear(months))) * LOT_KG) / own, 3);
    column["country food met"] = pct(food("ruralSupplied") / food("ruralNeed"));
    column["town food met"] = pct(food("urbanSupplied") / food("urbanNeed"));
    column["town gap, no money"] = pct(food("urbanBudgetGap") / food("urbanNeed"));
    column["town gap, no stock"] = pct(food("urbanStockGap") / food("urbanNeed"));
    column["worst month, town food met"] = pct(Math.min(...months.map(m => m.foodLots.urbanSupplied / m.foodLots.urbanNeed)));
    column["granaries, lots, end"] = round(sum(Object.entries(last.foodLots).filter(([k]) => k.startsWith("granary")).map(e => e[1])));
    column["sake rice kg a townsman"] = round(sum(months.map(m => m.sakeRiceKg)) / mean(months.map(m => m.all.town)), 1);
    const price = name => mean(months.map(m => mean(m.prices[name])));
    for (const name of ["Rice", "Barley", "Wheat", "Millet", "Soybeans", "Beer"]) column[`price ${name}`] = round(price(name), 2);
    column["price Rice, low-high month"] = [Math.min, Math.max].map(f => round(f(...months.map(m => mean(m.prices.Rice))), 2)).join("-");
    const flow = key => sum(months.map(m => m.valueAdded[key] ?? 0));
    const farm = sum(months.map(m => m.stapleValue)) + flow("ruralHarvest") + flow("clearanceSupply") + flow("livestockFeed");
    const industry = sum(["burgCraft", "ruralCraft", "mineSupply", "smelterSupply", "forestGlass", "forestTar", "hearthAsh", "vesselSalvage", "smelting", "recipeInput"].map(flow));
    const services = sum(months.map(m => m.services));
    const people = mean(months.map(m => m.all.rural + m.all.town));
    column["GDP a head, rice kg"] = round(((farm + industry + services) / people / price("Rice")) * LOT_KG);
    column["staple / agriculture"] = pct(sum(months.map(m => m.stapleValue)) / farm);
    column["agriculture in GDP"] = pct(farm / (farm + industry + services));
    column["industry in GDP"] = pct(industry / (farm + industry + services));
    column["feed eaten / needed"] = pct(sum(months.map(m => m.feedEaten)) / sum(months.map(m => m.feedNeeded)));
    for (const herd of ["Cattle", "Horses", "Sheep", "Pig"]) column[`${herd}, end`] = round(last.herds[herd] ?? 0);
    out[`year ${year}`] = column;
  }
  const labels = Object.keys(out["year 1"]);
  console.log(`\n${file}`);
  console.log(["", ...Object.keys(out)].join("\t"));
  for (const label of labels) console.log([label, ...Object.values(out).map(c => c[label])].join("\t"));
  const y3 = rows.slice(-12);
  console.log("month\tdays needed\toffered\tshort (an adult, main)\tharvest kt (main)\trice price");
  for (const m of [...y3].sort((a, b) => a.at - b.at))
    console.log([m.at, ...["days", "daysOffered", "daysShort"].map(k => round(m.main[k] / m.main.adults, 2)), round(sum(Object.values(m.main.harvestKg)) / 1e6, 1), round(mean(m.prices.Rice), 2)].join("\t"));
}

/** Each calendar month's ledger entry in the row where it was written. */
function ledgerYear(months) {
  return Object.fromEntries(months.map(m => [m.at, m.foodLots.ledgerFieldHarvest ?? 0]));
}
