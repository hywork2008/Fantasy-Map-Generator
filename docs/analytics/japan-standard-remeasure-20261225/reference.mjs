// The standard's reference measures (docs/plan/economy-calibration-standard-japan.md §3.2) from the flows and staples probes.
// Usage: node reference.mjs [--year N] <dir>/<tag> ...   Rice price: the staples probe's year mean; other prices: the year's end.
import { existsSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
const year = args[0] === "--year" ? Number(args.splice(0, 2)[1]) : 3;
const WAIN_KG = 200 / 0.43;
/** A sho of the Kyoto rice prices, 0.585 of today's (the standard §2.3). */
const SHO_L = 0.585 * 1.80386;
const WOOD_M3 = Number(process.env.WOOD_M3);
const TARGETS = { "barley / rice, by weight": "0.4-0.6", "salt / rice, by weight": "0.2-0.6", "iron made, g a head": "165", "iron used, g a head": "165", "iron / rice, by weight": "3.3", "firewood 1 m3, rice kg": "19", "sake a period sho, rice kg": "2-3", "household salt, kg a head": "10", "gold 1 kg, SP": "32", "silver 1 kg, SP": "4.3" };
const rowsOf = file => readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
const columns = {};
for (const prefix of args)
  for (const seed of [4102, 4103, 4104]) {
    if (!existsSync(`${prefix}-flows-${seed}.jsonl`)) continue;
    const g = rowsOf(`${prefix}-flows-${seed}.jsonl`).find(x => x.year === year)?.goods;
    const months = rowsOf(`${prefix}-staples-${seed}.jsonl`).slice(year * 12 - 11, year * 12 + 1);
    if (!g) continue;
    const people = months.reduce((a, x) => a + x.all.rural + x.all.town, 0) / months.length;
    const rice = g.Rice.price / WAIN_KG; // SP a kg, at the same month as the others
    const iron = g["Iron Ingot"];
    columns[`${prefix.split("/").at(-1)} ${seed}`] = {
      "barley / rice, by weight": g.Barley.price / g.Rice.price,
      "salt / rice, by weight": g.Salt.price / 60 / rice,
      "iron made, g a head": (iron["source:smelterSupply"] * 1e6) / people,
      "iron used, g a head": (iron["sink:recipeInput"] * 1e6) / people,
      "iron / rice, by weight": iron.price / 1000 / rice,
      "firewood 1 m3, rice kg": g.Wood.price / WOOD_M3 / rice,
      "sake a period sho, rice kg": (g.Sake.price * SHO_L) / 1000 / rice,
      "household salt, kg a head": (g.Salt["sink:householdFood"] * 60) / people,
      "gold 1 kg, SP": g["Gold Ingot"]?.price,
      "silver 1 kg, SP": g["Silver Ingot"]?.price
    };
  }
const names = Object.keys(columns);
console.log(["", "source", ...names].join("\t"));
for (const [label, target] of Object.entries(TARGETS)) console.log([label, target, ...names.map(n => (Number.isFinite(columns[n][label]) ? Number(columns[n][label].toPrecision(3)) : "-"))].join("\t"));
