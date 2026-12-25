// The iron probe's rows as tables. Usage: node summary.mjs [--year N] <probe.jsonl> ...   (default: the last year)
import { readFileSync } from "node:fs";
const args = process.argv.slice(2);
const year = args[0] === "--year" ? Number(args.splice(0, 2)[1]) : undefined;
const n = (value, digits = 1) => (value === undefined ? "-" : Number(value).toFixed(digits));
for (const file of args) {
  const rows = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
  console.log(`\n## ${file.split("/").at(-1)}`);
  for (const row of rows) console.log(`year ${row.year}: made ${row.madeG} g, used ${row.usedG} g a head; iron / rice ${row.iron_rice_byUse} by use, ${row.iron_rice_mean} mean of markets`);
  const row = rows.find(r => r.year === year) ?? rows.at(-1);
  console.log("uses (t)", JSON.stringify(row.uses));
  console.log("market\tat\tused\tmade\tin\tout\tstock\tdemand/mo\tingot SP\tore SP\tcharcoal\tiron/rice");
  for (const m of row.markets) console.log([m.name, m.at, n(m["sink:recipeInput"], 0), n(m["source:smelterSupply"] ?? 0, 0), n((m["source:importArrival"] ?? 0) + (m["source:stapleImport"] ?? 0), 0), n(m["sink:exportDeparture"] ?? 0, 0), n(m.stock, 0), n(m.demand, 0), n(m.price, 2), n(m.orePrice, 2), n(m.charcoalPrice, 3), n(m.iron_rice, 2)].join("\t"));
  console.log("deposit\ttype\tat\tcap\taccess\tmarket\tactive\tore\tingots\tmineHired\tmineFactor\tpithead\tsmelterFactor\tcharcoalBound");
  for (const w of row.works) console.log([w.i, w.type, w.at, w.capacity, w.access, w.market ?? "-", w.active ?? "-", n(w.ore, 0), n(w.ingots, 0), n(w.mineHired, 2), n(w.mineFactor, 2), n(w.pitheadPrice, 2), n(w.smelterFactor, 2), w.charcoalBoundMonths ?? "-"].join("\t"));
}
